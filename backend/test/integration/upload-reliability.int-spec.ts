import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { WorkerModule } from '../../src/worker.module';
import { MaintenanceWorker } from '../../src/workers/scheduler.service';
import { auth, createPet, createTestApp, registerUser, TestUser } from '../utils';

/** Interrupted, retried and abandoned uploads: no duplicates, no blank entries, integrity enforced. */
describe('Upload reliability', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const init = async (bytes: Buffer, title = 'Blood panel') => (await http().post(`/api/v1/pets/${petId}/documents`).set(auth(owner)).send({ title, category: 'LAB_REPORT', fileName: 'panel.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, checksumSha256: sha(bytes) }).expect(201)).body.data;
  const put = (url: string, bytes: Buffer) => http().put(new URL(url).pathname).set('Content-Type', 'application/pdf').send(bytes);
  const complete = (docId: string) => http().post(`/api/v1/documents/${docId}/versions/1/complete`).set(auth(owner)).send({});
  const listed = async () => ((await http().get(`/api/v1/pets/${petId}/documents`).set(auth(owner)).expect(200)).body.data as { id: string }[]).map((d) => d.id);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Uploads')).id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('a transfer retried on the same signed URL completes once, and repeated "complete" calls are harmless', async () => {
    const i = await init(PDF);
    // First attempt interrupted: the client sends a truncated body, then retries the whole file.
    await put(i.upload.url, PDF.subarray(0, 10));
    await put(i.upload.url, PDF).expect(200);
    const done = await complete(i.document.id).expect(200);
    expect(done.body.data.uploadStatus).toBe('AVAILABLE');
    const again = await complete(i.document.id).expect(200); // e.g. the client did not see the first response
    expect(again.body.data.uploadStatus).toBe('AVAILABLE');
    expect(await prisma.documentVersion.count({ where: { documentId: i.document.id } })).toBe(1);
    const v = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: i.document.id } });
    expect(v.checksumSha256).toBe(sha(PDF));
  });

  it('bytes that do not match the declared checksum are rejected, never stored as a valid record', async () => {
    const i = await init(PDF, 'Tampered');
    // A larger body than declared is refused by the signed URL itself (size is bound at init).
    await put(i.upload.url, Buffer.concat([PDF, Buffer.from('% extra')])).expect(413);
    // Same size, different bytes: only the checksum can catch it.
    const altered = Buffer.from(PDF); altered[altered.length - 3] ^= 0x01;
    await put(i.upload.url, altered).expect(200);
    const r = (await complete(i.document.id).expect(200)).body.data;
    expect(r.uploadStatus).toBe('REJECTED');
    expect(await listed()).not.toContain(i.document.id);
  });

  it('an upload completed before any bytes arrived is rejected instead of showing a blank document', async () => {
    const i = await init(PDF, 'Never sent');
    const r = (await complete(i.document.id).expect(200)).body.data;
    expect(r.uploadStatus).toBe('REJECTED');
    expect(await listed()).not.toContain(i.document.id);
  });

  it('an abandoned upload is listed only while it can still finish, then expires with a reason', async () => {
    const i = await init(PDF, 'Abandoned');
    expect(await listed()).toContain(i.document.id); // in progress
    const old = new Date(Date.now() - 2 * 3_600_000);
    await prisma.medicalDocument.update({ where: { id: i.document.id }, data: { createdAt: old } });
    await prisma.documentVersion.updateMany({ where: { documentId: i.document.id }, data: { createdAt: old } });
    expect(await listed()).not.toContain(i.document.id); // no blank "Processing…" entry
    const worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    try {
      const res = await worker.get(MaintenanceWorker).expireAbandonedUploads(3_600_000);
      expect(res.documents).toBeGreaterThanOrEqual(1);
    } finally {
      await worker.close();
    }
    const doc = await prisma.medicalDocument.findUniqueOrThrow({ where: { id: i.document.id }, include: { versions: true } });
    expect(doc.status).toBe('REJECTED');
    expect(doc.versions[0].rejectReason).toBe('Upload was not completed');
    // A completed document is never touched by the expiry.
    const ok = await init(PDF, 'Kept');
    await put(ok.upload.url, PDF).expect(200);
    await complete(ok.document.id).expect(200);
    await prisma.medicalDocument.update({ where: { id: ok.document.id }, data: { createdAt: old } });
    const worker2 = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    try { await worker2.get(MaintenanceWorker).expireAbandonedUploads(3_600_000); } finally { await worker2.close(); }
    expect((await prisma.medicalDocument.findUniqueOrThrow({ where: { id: ok.document.id } })).status).toBe('AVAILABLE');
  });

  it('a downloaded document is byte-identical to the upload', async () => {
    const i = await init(PDF, 'Round trip');
    await put(i.upload.url, PDF).expect(200);
    await complete(i.document.id).expect(200);
    const link = (await http().get(`/api/v1/documents/${i.document.id}/download`).set(auth(owner)).expect(200)).body.data;
    const file = await http().get(new URL(link.url).pathname).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }).expect(200);
    expect(sha(file.body as Buffer)).toBe(sha(PDF));
  });
});

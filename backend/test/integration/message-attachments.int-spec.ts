import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { MessageAttachmentsService } from '../../src/modules/messaging/message-attachments.service';
import { WorkerModule } from '../../src/worker.module';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, registerUser, TestClinic, TestUser } from '../utils';

/** Photos and documents in owner ↔ clinic messages: integrity, authorization, idempotent send, expiry. */
describe('Message attachments', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let other: TestClinic;
  let owner: TestUser;
  let convId: string;
  const http = () => request(app.getHttpServer());
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
  const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const ownerBase = () => `/api/v1/conversations/${convId}`;
  const clinicBase = () => `/api/v1/clinic/conversations/${convId}`;

  /** init → signed PUT → complete; returns the attachment view. */
  async function attach(side: 'owner' | 'clinic', bytes: Buffer, mimeType = 'application/pdf', name = 'scan.pdf', headers?: Record<string, string>, put: Buffer = bytes) {
    const h = headers ?? (side === 'owner' ? auth(owner) : clinicHeaders(clinic));
    const meta = { fileName: name, mimeType, sizeBytes: bytes.length, checksumSha256: sha(bytes) };
    const init = (side === 'owner'
      ? await http().post(`/api/v1/conversations/${convId}/attachments`).set(h).send(meta).expect(201)
      : await http().post(`/api/v1/clinic/conversations/${convId}/attachments`).set(h).send(meta).expect(201)).body.data;
    await http().put(new URL(init.upload.url).pathname).set('Content-Type', mimeType).send(put).expect(200);
    const id = init.attachment.id as string;
    const done = side === 'owner'
      ? await http().post(`/api/v1/conversations/${convId}/attachments/${id}/complete`).set(h).send({}).expect(200)
      : await http().post(`/api/v1/clinic/conversations/${convId}/attachments/${id}/complete`).set(h).send({}).expect(200);
    return done.body.data as { id: string; status: string; scanStatus: string; rejectReason: string | null };
  }

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app);
    other = await createClinic(app);
    owner = await registerUser(app);
    const pet = await createPet(app, owner, 'Attach');
    await prisma.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: clinic.clinicId, scope: 'BASIC', grantedById: owner.id } });
    convId = (await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, petId: pet.id, subject: 'Photo of the rash', body: 'See attached' }).expect(201)).body.data.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('owner sends a verified photo; the clinic sees it and downloads the identical file; downloads are audited', async () => {
    const a = await attach('owner', PNG, 'image/png', 'rash.png');
    expect(a).toMatchObject({ status: 'AVAILABLE', scanStatus: 'SKIPPED' });
    const sent = (await http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: '', attachmentIds: [a.id], clientMessageId: crypto.randomUUID() }).expect(201)).body.data;
    const msg = sent.messages[sent.messages.length - 1];
    expect(msg.attachments).toEqual([expect.objectContaining({ id: a.id, fileName: 'rash.png', mimeType: 'image/png' })]);
    const thread = (await http().get(clinicBase()).set(clinicHeaders(clinic)).expect(200)).body.data;
    expect(thread.messages.at(-1).attachments[0].id).toBe(a.id);
    const link = (await http().get(`${clinicBase()}/attachments/${a.id}/download`).set(clinicHeaders(clinic)).expect(200)).body.data;
    const file = await http().get(new URL(link.url).pathname).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(sha(file.body as Buffer)).toBe(sha(PNG));
    expect(await prisma.auditLog.count({ where: { action: 'message.attachment_download', entityId: a.id } })).toBe(1);
  });

  it('the clinic replies with a document the owner can open', async () => {
    const a = await attach('clinic', PDF, 'application/pdf', 'discharge.pdf');
    await http().post(`${clinicBase()}/messages`).set(clinicHeaders(clinic)).send({ body: 'Discharge notes attached', attachmentIds: [a.id] }).expect(201);
    await http().get(`${ownerBase()}/attachments/${a.id}/download`).set(auth(owner)).expect(200);
  });

  it('refuses other users, other clinics, and attaching files you did not upload', async () => {
    const a = await attach('owner', PDF);
    const stranger = await registerUser(app);
    await http().get(`/api/v1/conversations/${convId}/attachments/${a.id}/download`).set(auth(stranger)).expect(404);
    await http().get(`/api/v1/clinic/conversations/${convId}/attachments/${a.id}/download`).set(clinicHeaders(other)).expect(404);
    await http().post(`/api/v1/clinic/conversations/${convId}/attachments`).set(clinicHeaders(other)).send({ fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: sha(PDF) }).expect(404);
    // Unsent attachments are private to their uploader, even inside the conversation.
    await http().get(`${clinicBase()}/attachments/${a.id}/download`).set(clinicHeaders(clinic)).expect(404);
    // The clinic cannot send the owner's upload as its own.
    expect((await http().post(`${clinicBase()}/messages`).set(clinicHeaders(clinic)).send({ body: 'x', attachmentIds: [a.id] }).expect(422)).body.error.code).toBe('INVALID_ATTACHMENTS');
    // Nothing half-sent: the failed send created no message.
    expect(await prisma.message.count({ where: { conversationId: convId, body: 'x' } })).toBe(0);
  });

  it('rejects corrupted, mislabelled and disallowed files', async () => {
    const tampered = Buffer.from(PDF); tampered[tampered.length - 3] ^= 1;
    expect((await attach('owner', PDF, 'application/pdf', 'a.pdf', undefined, tampered)).rejectReason).toMatch(/Checksum mismatch/);
    expect((await attach('owner', PNG, 'application/pdf', 'b.pdf')).rejectReason).toMatch(/does not match declared type/);
    await http().post(`${ownerBase()}/attachments`).set(auth(owner)).send({ fileName: 'run.exe', mimeType: 'application/x-msdownload', sizeBytes: 10, checksumSha256: 'a'.repeat(64) }).expect(422);
    await http().post(`${ownerBase()}/attachments`).set(auth(owner)).send({ fileName: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 17 * 1024 * 1024, checksumSha256: 'a'.repeat(64) }).expect(422);
    const rejected = (await attach('owner', PNG, 'application/pdf', 'c.pdf')).id;
    await http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: 'y', attachmentIds: [rejected] }).expect(422);
  });

  it('a retried send with attachments stores one message; an attachment cannot be sent twice', async () => {
    const a = await attach('owner', PDF);
    const id = crypto.randomUUID();
    const sends = await Promise.all([0, 1].map(() => http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: 'Report', attachmentIds: [a.id], clientMessageId: id })));
    expect(sends.map((r) => r.status)).toEqual([201, 201]);
    expect(await prisma.message.count({ where: { conversationId: convId, clientMessageId: id } })).toBe(1);
    expect((await http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: 'Again', attachmentIds: [a.id] }).expect(422)).body.error.code).toBe('INVALID_ATTACHMENTS');
  });

  it('a completed upload is idempotent and an unsent one expires after 24 hours', async () => {
    const a = await attach('owner', PDF);
    expect((await http().post(`${ownerBase()}/attachments/${a.id}/complete`).set(auth(owner)).send({}).expect(200)).body.data.status).toBe('AVAILABLE');
    await prisma.messageAttachment.update({ where: { id: a.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    const worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    try { expect(await worker.get(MessageAttachmentsService).expireUnsent()).toBeGreaterThanOrEqual(1); } finally { await worker.close(); }
    const row = await prisma.messageAttachment.findUniqueOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ status: 'REJECTED', rejectReason: 'Not sent within 24 hours' });
    await http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: 'late', attachmentIds: [a.id] }).expect(422);
  });

  it('an empty message without attachments is refused', async () => {
    expect((await http().post(`${ownerBase()}/messages`).set(auth(owner)).send({ body: '   ' }).expect(422)).body.error.code).toBe('EMPTY_MESSAGE');
  });
});

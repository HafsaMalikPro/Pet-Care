import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, makePlatformAdmin, registerUser, TestUser } from '../utils';

/**
 * Success paths for endpoints that the execution trace (docs/API_TEST_REPORT.md) showed were only ever exercised
 * through refusals: catalogs, profile, password change, consultation list, invoice edit, document delete,
 * in-app transfer acceptance and support replies.
 */
describe('Success paths for previously refusal-only endpoints', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  afterAll(async () => {
    await app?.close();
  });

  it('GET /admin/catalogs/:kind lists and searches each catalog', async () => {
    const admin = await registerUser(app, { prefix: 'catadmin' });
    await makePlatformAdmin(prisma, admin.id);
    for (const kind of ['species', 'breeds', 'vaccines', 'medications', 'foods']) {
      const r = await http().get(`/api/v1/admin/catalogs/${kind}`).set(auth(admin)).expect(200);
      expect(Array.isArray(r.body.data)).toBe(true);
      expect(r.body.meta).toEqual(expect.objectContaining({ page: 1 }));
    }
    const dogs = await http().get('/api/v1/admin/catalogs/species').query({ q: 'dog' }).set(auth(admin)).expect(200);
    expect(dogs.body.data.some((s: { code: string }) => s.code === 'DOG')).toBe(true);
    await http().get('/api/v1/admin/catalogs/planets').set(auth(admin)).expect(404);
  });

  it('PATCH /auth/me updates the profile and rejects unknown fields', async () => {
    const u = await registerUser(app);
    const r = await http().patch('/api/v1/auth/me').set(auth(u)).send({ firstName: 'Zoë', lastName: "O'Brien", phone: '+44 7700 900456', timezone: 'Europe/Paris' }).expect(200);
    const me = (await http().get('/api/v1/auth/me').set(auth(u)).expect(200)).body.data;
    expect(me.profile ?? me).toMatchObject({ firstName: 'Zoë', lastName: "O'Brien", timezone: 'Europe/Paris' });
    expect(r.status).toBe(200);
    await http().patch('/api/v1/auth/me').set(auth(u)).send({ email: 'hijack@test.petcare.local' }).expect(422);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).email).toBe(u.email);
  });

  it('POST /auth/change-password changes it, revokes other sessions, and the new password works', async () => {
    const u = await registerUser(app);
    const other = (await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200)).body.data.accessToken as string;
    const r = await http().post('/api/v1/auth/change-password').set(auth(u)).send({ currentPassword: u.password, newPassword: 'Brand-New-Lantern-91' }).expect(200);
    expect(r.body.data.otherSessionsRevoked).toBeGreaterThanOrEqual(1);
    await http().get('/api/v1/auth/me').set(auth({ token: other })).expect(401);
    await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(401);
    await http().post('/api/v1/auth/login').send({ email: u.email, password: 'Brand-New-Lantern-91' }).expect(200);
  });

  describe('clinic records', () => {
    it('GET /clinic/consultations lists the clinic’s consultations with filters; PATCH /clinic/invoices edits a draft', async () => {
      const clinic = await createClinic(app);
      await grantPlan(prisma, { clinicId: clinic.clinicId }, 'CLINIC_PROFESSIONAL');
      const H = clinicHeaders(clinic);
      const owner = await registerUser(app);
      const pet = await createPet(app, owner, 'Listed');
      await http().post(`/api/v1/pets/${pet.id}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'FULL' }).expect(201);
      const c = (await http().post('/api/v1/clinic/consultations').set(H).send({ petId: pet.id }).expect(201)).body.data;
      const list = await http().get('/api/v1/clinic/consultations').set(H).expect(200);
      expect(list.body.data.some((x: { id: string }) => x.id === c.id)).toBe(true);
      const filtered = await http().get('/api/v1/clinic/consultations').query({ status: 'SIGNED' }).set(H).expect(200);
      expect(filtered.body.data.some((x: { id: string }) => x.id === c.id)).toBe(false);
      const other = await createClinic(app);
      expect((await http().get('/api/v1/clinic/consultations').set(clinicHeaders(other)).expect(200)).body.data.some((x: { id: string }) => x.id === c.id)).toBe(false);

      const inv = (await http().post('/api/v1/clinic/invoices').set(H).send({ petId: pet.id, items: [{ type: 'OTHER', description: 'Exam', quantity: 1, unitPrice: 40 }] }).expect(201)).body.data;
      const upd = await http().patch(`/api/v1/clinic/invoices/${inv.id}`).set(H).send({ notes: 'Paid at the desk', items: [{ type: 'OTHER', description: 'Exam', quantity: 2, unitPrice: 40, taxRatePercent: 20 }] }).expect(200);
      expect(upd.body.data.notes).toBe('Paid at the desk');
      expect(Number(upd.body.data.total)).toBeCloseTo(96);
    });
  });

  it('DELETE /documents/:id removes the owner’s own upload', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner, 'Docs');
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const init = await http().post(`/api/v1/pets/${pet.id}/documents`).set(auth(owner)).send({ title: 'Old scan', category: 'OTHER', fileName: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') }).expect(201);
    await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
    const id = init.body.data.document.id;
    await http().post(`/api/v1/documents/${id}/versions/1/complete`).set(auth(owner)).send({}).expect(200);
    await http().delete(`/api/v1/documents/${id}`).set(auth(owner)).expect(200);
    expect((await http().get(`/api/v1/pets/${pet.id}/documents`).set(auth(owner)).expect(200)).body.data.some((d: { id: string }) => d.id === id)).toBe(false);
    await http().get(`/api/v1/documents/${id}`).set(auth(owner)).expect(404);
  });

  it('POST /pet-transfers/:id/accept moves the pet to the signed-in recipient', async () => {
    const from = await registerUser(app);
    const to = await registerUser(app);
    const pet = await createPet(app, from, 'Moving');
    const t = (await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(from)).send({ email: to.email }).expect(201)).body.data;
    const incoming = await http().get('/api/v1/pet-transfers/incoming').set(auth(to)).expect(200);
    expect(incoming.body.data.some((x: { id: string }) => x.id === t.id)).toBe(true);
    await http().post(`/api/v1/pet-transfers/${t.id}/accept`).set(auth(to)).expect(200);
    expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).primaryOwnerId).toBe(to.id);
    await http().get(`/api/v1/pets/${pet.id}`).set(auth(from)).expect(404);
  });

  it('offset page 1 of notifications returns a cursor that continues exactly where page 2 starts', async () => {
    const u = await registerUser(app);
    const at = Date.now();
    // identical timestamps for some rows: the (createdAt, id) order must still be total
    await prisma.notification.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ userId: u.id, category: 'SYSTEM' as const, title: `N${i}`, body: 'b', dedupeKey: `pp:${u.id}:${i}`, createdAt: new Date(at - Math.floor(i / 3) * 1000) })) });
    const p1 = (await http().get('/api/v1/notifications').query({ pageSize: 10 }).set(auth(u)).expect(200)).body;
    expect(p1.meta.nextCursor).toBeTruthy();
    const viaCursor = (await http().get('/api/v1/notifications').query({ pageSize: 10, cursor: p1.meta.nextCursor }).set(auth(u)).expect(200)).body;
    const p2 = (await http().get('/api/v1/notifications').query({ pageSize: 10, page: 2 }).set(auth(u)).expect(200)).body;
    expect(viaCursor.data.map((n: { id: string }) => n.id)).toEqual(p2.data.map((n: { id: string }) => n.id));
    const last = (await http().get('/api/v1/notifications').query({ pageSize: 10, page: 3 }).set(auth(u)).expect(200)).body;
    expect(last.data).toHaveLength(5);
    expect(last.meta.nextCursor).toBeNull();
  });

  it('POST /support/tickets/:id/messages adds the owner’s reply to their own ticket', async () => {
    const u: TestUser = await registerUser(app);
    const t = (await http().post('/api/v1/support/tickets').set(auth(u)).send({ subject: 'Reminder timing', category: 'OTHER', body: 'Reminders arrive late' }).expect(201)).body.data;
    await http().post(`/api/v1/support/tickets/${t.id}/messages`).set(auth(u)).send({ body: 'It happened again today.' }).expect(201);
    const thread = await http().get(`/api/v1/support/tickets/${t.id}`).set(auth(u)).expect(200);
    expect(JSON.stringify(thread.body.data)).toContain('It happened again today.');
  });
});

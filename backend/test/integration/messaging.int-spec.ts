import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, registerUser, TestClinic, TestUser } from '../utils';

describe('Owner ↔ clinic messaging', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let owner: TestUser;
  let petId: string;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app);
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Chat')).id;
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  it('only allows messaging clinics with a care relationship', async () => {
    await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, petId, subject: 'Question', body: 'Hello' }).expect(403);
    expect((await http().get('/api/v1/conversations/clinics').set(auth(owner)).expect(200)).body.data).toHaveLength(0);
    await prisma.medicalRecordAccess.create({ data: { petId, clinicId: clinic.clinicId, scope: 'BASIC', grantedById: owner.id } });
    expect((await http().get('/api/v1/conversations/clinics').set(auth(owner)).expect(200)).body.data[0].id).toBe(clinic.clinicId);
  });

  it('exchanges messages, tracks unread, notifies the owner and isolates tenants', async () => {
    const conv = (await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, petId, subject: 'Itchy ears', body: 'Should I book a visit?' }).expect(201)).body.data;
    expect(conv.messages).toHaveLength(1);
    const inbox = (await http().get('/api/v1/clinic/conversations').set(clinicHeaders(clinic)).expect(200)).body.data;
    expect(inbox[0]).toMatchObject({ id: conv.id, unread: true });
    await http().post(`/api/v1/clinic/conversations/${conv.id}/messages`).set(clinicHeaders(clinic)).send({ body: 'Yes, please book a consultation.' }).expect(201);
    expect((await http().get('/api/v1/conversations/unread').set(auth(owner)).expect(200)).body.data.unread).toBe(1);
    expect(await prisma.notification.count({ where: { userId: owner.id, link: `/messages?c=${conv.id}` } })).toBe(1);
    const thread = (await http().get(`/api/v1/conversations/${conv.id}`).set(auth(owner)).expect(200)).body.data;
    expect(thread.messages.map((m: { fromClinic: boolean }) => m.fromClinic)).toEqual([false, true]);
    expect((await http().get('/api/v1/conversations/unread').set(auth(owner)).expect(200)).body.data.unread).toBe(0);
    // other users and other clinics cannot read it
    const stranger = await registerUser(app);
    await http().get(`/api/v1/conversations/${conv.id}`).set(auth(stranger)).expect(404);
    const other = await createClinic(app);
    await http().get(`/api/v1/clinic/conversations/${conv.id}`).set(clinicHeaders(other)).expect(404);
    // closing blocks owner replies; a clinic reply reopens
    await http().post(`/api/v1/clinic/conversations/${conv.id}/status`).set(clinicHeaders(clinic)).send({ status: 'CLOSED' }).expect(200);
    await http().post(`/api/v1/conversations/${conv.id}/messages`).set(auth(owner)).send({ body: 'One more thing' }).expect(409);
    await http().post(`/api/v1/clinic/conversations/${conv.id}/messages`).set(clinicHeaders(clinic)).send({ body: 'Reopening to follow up.' }).expect(201);
    await http().post(`/api/v1/conversations/${conv.id}/messages`).set(auth(owner)).send({ body: 'Thanks!' }).expect(201);
    await http().post(`/api/v1/conversations/${conv.id}/messages`).set(auth(owner)).send({ body: '   ' }).expect(422);
  });

  describe('reliable delivery', () => {
    let convId: string;
    const statuses = async (side: 'owner' | 'clinic') =>
      ((await (side === 'owner' ? http().get(`/api/v1/conversations/${convId}`).set(auth(owner)) : http().get(`/api/v1/clinic/conversations/${convId}`).set(clinicHeaders(clinic))).expect(200)).body.data.messages as { body: string; status: string | null }[]);
    beforeAll(async () => {
      convId = (await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, petId, subject: 'Delivery test', body: 'First' }).expect(201)).body.data.id;
    });

    it('a retried send with the same client id is stored once, even when the retries race', async () => {
      const id = crypto.randomUUID();
      const sends = await Promise.all([0, 1, 2].map(() => http().post(`/api/v1/conversations/${convId}/messages`).set(auth(owner)).send({ body: 'Is the result back?', clientMessageId: id })));
      expect(sends.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(await prisma.message.count({ where: { conversationId: convId, clientMessageId: id } })).toBe(1);
      expect(sends[0].body.data.messages.filter((m: { clientMessageId: string }) => m.clientMessageId === id)).toHaveLength(1);
      // The same id for different text is refused rather than silently ignored.
      expect((await http().post(`/api/v1/conversations/${convId}/messages`).set(auth(owner)).send({ body: 'Something else', clientMessageId: id }).expect(409)).body.error.code).toBe('CLIENT_MESSAGE_ID_REUSED');
      // Sends without an id still work (older clients).
      await http().post(`/api/v1/conversations/${convId}/messages`).set(auth(owner)).send({ body: 'No id' }).expect(201);
    });

    it('a retried clinic reply creates one message and one notification', async () => {
      const id = crypto.randomUUID();
      for (let i = 0; i < 2; i++) await http().post(`/api/v1/clinic/conversations/${convId}/messages`).set(clinicHeaders(clinic)).send({ body: 'Results are normal.', clientMessageId: id }).expect(201);
      const msg = await prisma.message.findFirstOrThrow({ where: { conversationId: convId, clientMessageId: id } });
      expect(await prisma.notification.count({ where: { userId: owner.id, dedupeKey: `message:${msg.id}:${owner.id}` } })).toBe(1);
      expect(await prisma.message.count({ where: { conversationId: convId, clientMessageId: id } })).toBe(1);
    });

    it('shows Sent → Delivered → Read for the owner’s messages, and the same for clinic replies', async () => {
      const body = `Status probe ${Date.now()}`;
      await http().post(`/api/v1/conversations/${convId}/messages`).set(auth(owner)).send({ body, clientMessageId: crypto.randomUUID() }).expect(201);
      const ownerView = async () => (await statuses('owner')).find((m) => m.body === body)!.status;
      expect(await ownerView()).toBe('SENT');
      await http().get('/api/v1/clinic/conversations').set(clinicHeaders(clinic)).expect(200); // the clinic's inbox received it
      expect(await ownerView()).toBe('DELIVERED');
      await http().get(`/api/v1/clinic/conversations/${convId}`).set(clinicHeaders(clinic)).expect(200); // a staff member opened it
      expect(await ownerView()).toBe('READ');

      const reply = `Reply probe ${Date.now()}`;
      await http().post(`/api/v1/clinic/conversations/${convId}/messages`).set(clinicHeaders(clinic)).send({ body: reply }).expect(201);
      const clinicView = async () => (await statuses('clinic')).find((m) => m.body === reply)!.status;
      expect(await clinicView()).toBe('SENT');
      await http().get('/api/v1/conversations/unread').set(auth(owner)).expect(200); // the owner's app polled its badge
      expect(await clinicView()).toBe('DELIVERED');
      await http().get(`/api/v1/conversations/${convId}`).set(auth(owner)).expect(200);
      expect(await clinicView()).toBe('READ');
      // Status is shown only on your own side's messages.
      expect((await statuses('owner')).find((m) => m.body === reply)!.status).toBeNull();
    });

    it('keeps the full history in order', async () => {
      const msgs = await statuses('owner');
      expect(msgs[0].body).toBe('First');
      expect(msgs.length).toBeGreaterThanOrEqual(6);
    });
  });
});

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
});

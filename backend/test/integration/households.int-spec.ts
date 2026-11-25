import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, grantPlan, lastEmailTo, registerUser, TestUser } from '../utils';

const tokenFrom = (text: string) => decodeURIComponent(/token=([^\s&]+)/.exec(text)![1]);

describe('Households, caregivers & medical passport', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let sitter: TestUser;
  let householdId: string;
  let pet: { id: string };
  let other: { id: string };
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    sitter = await registerUser(app, { prefix: 'sitter' });
    pet = await createPet(app, owner, 'Biscuit');
    other = await createPet(app, owner, 'Pepper', 'CAT');
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  it('invites a caregiver to one pet with scoped, time-limited access', async () => {
    const hh = await http().get('/api/v1/households').set(auth(owner)).expect(200);
    householdId = hh.body.data[0].id;
    expect(hh.body.data[0].pets.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([pet.id, other.id]));
    await http().post(`/api/v1/households/${householdId}/invitations`).set(auth(owner)).send({ email: sitter.email, role: 'PET_SITTER', petIds: [], accessExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }).expect(422);
    await http().post(`/api/v1/households/${householdId}/invitations`).set(auth(owner)).send({ email: sitter.email, role: 'PET_SITTER', petIds: [pet.id], accessExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }).expect(201);
    const mail = await lastEmailTo(sitter.email);
    const token = tokenFrom(mail!.text);
    const preview = await http().get('/api/v1/invitations/preview').query({ token }).expect(200);
    expect(preview.body.data.pets).toEqual(['Biscuit']);
    // a different account cannot accept
    const stranger = await registerUser(app);
    await http().post('/api/v1/invitations/accept').set(auth(stranger)).send({ token }).expect(403);
    await http().post('/api/v1/invitations/accept').set(auth(sitter)).send({ token }).expect(200);
    await http().post('/api/v1/invitations/accept').set(auth(sitter)).send({ token }).expect(400);
  });

  it('enforces per-pet permissions on the backend', async () => {
    await http().get(`/api/v1/pets/${pet.id}`).set(auth(sitter)).expect(200);
    await http().get(`/api/v1/pets/${other.id}`).set(auth(sitter)).expect(404);
    // sitter preset has no VIEW_MEDICAL_RECORDS
    await http().get(`/api/v1/pets/${pet.id}/medical-passport`).set(auth(sitter)).expect(403);
    // sitter cannot manage access
    await http().put(`/api/v1/pets/${pet.id}/access/${sitter.id}`).set(auth(sitter)).send({ permissions: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS'] }).expect(403);
    await http().put(`/api/v1/pets/${pet.id}/access/${sitter.id}`).set(auth(owner)).send({ permissions: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS'] }).expect(200);
    await http().get(`/api/v1/pets/${pet.id}/medical-passport`).set(auth(sitter)).expect(200);
  });

  it('assigns care tasks, shows the shared calendar, and revokes access immediately', async () => {
    const a = await http().post(`/api/v1/pets/${pet.id}/care-assignments`).set(auth(owner)).send({ userId: sitter.id, taskType: 'FEEDING', schedule: 'Morning and evening' }).expect(201);
    expect(a.body.data.active).toBe(true);
    const stranger = await registerUser(app);
    await http().post(`/api/v1/pets/${pet.id}/care-assignments`).set(auth(owner)).send({ userId: stranger.id, taskType: 'WALKING' }).expect(422);
    const cal = await http().get(`/api/v1/households/${householdId}/care-calendar`).set(auth(sitter)).expect(200);
    expect(cal.body.data).toHaveProperty('events');
    await http().delete(`/api/v1/households/${householdId}/members/${sitter.id}`).set(auth(owner)).expect(200);
    await http().get(`/api/v1/pets/${pet.id}`).set(auth(sitter)).expect(404);
    await http().get(`/api/v1/households/${householdId}/care-calendar`).set(auth(sitter)).expect(404);
    const notes = await prisma.notification.findMany({ where: { userId: sitter.id, category: 'CAREGIVER' } });
    expect(notes.some((n) => /access ended/i.test(n.title))).toBe(true);
  });

  it('expired grants stop working', async () => {
    const u = await registerUser(app);
    await prisma.householdMember.create({ data: { householdId, userId: u.id, role: 'CAREGIVER' } });
    await prisma.petAccessPermission.create({ data: { petId: pet.id, userId: u.id, permissions: ['VIEW_PET_PROFILE'], grantedById: owner.id, expiresAt: new Date(Date.now() - 60_000) } });
    await http().get(`/api/v1/pets/${pet.id}`).set(auth(u)).expect(404);
  });

  it('respects the FREE tier household-member limit', async () => {
    const free = await registerUser(app);
    await grantPlan(prisma, { userId: free.id }, 'FREE');
    const fp = await createPet(app, free, 'Solo');
    const hh = (await http().get('/api/v1/households').set(auth(free)).expect(200)).body.data[0].id;
    await http().post(`/api/v1/households/${hh}/invitations`).set(auth(free)).send({ email: 'a.one@test.petcare.local', role: 'CAREGIVER', petIds: [fp.id] }).expect(201);
    const res = await http().post(`/api/v1/households/${hh}/invitations`).set(auth(free)).send({ email: 'a.two@test.petcare.local', role: 'CAREGIVER', petIds: [fp.id] }).expect(402);
    expect(res.body.error.code).toBe('PLAN_LIMIT_MEMBERS');
  });

  it('exports the medical passport as JSON and PDF, and the account data', async () => {
    await http().post(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Rabies', administeredAt: '2026-01-10', nextDueAt: '2027-01-10' }).expect(201);
    const p = await http().get(`/api/v1/pets/${pet.id}/medical-passport`).set(auth(owner)).expect(200);
    expect(p.body.data.schema).toBe('petcare.medical-passport/v1');
    expect(p.body.data.vaccinations[0]).toMatchObject({ vaccine: 'Rabies', verification: expect.any(String) });
    for (const format of ['JSON', 'PDF']) {
      const e = await http().post(`/api/v1/pets/${pet.id}/medical-passport/export`).set(auth(owner)).send({ format }).expect(201);
      expect(e.body.data.status).toBe('READY');
      const d = await http().get(`/api/v1/exports/${e.body.data.id}/download`).set(auth(owner)).expect(200);
      const file = await http().get(new URL(d.body.data.url).pathname + new URL(d.body.data.url).search).expect(200);
      if (format === 'PDF') expect(Buffer.from(file.body).subarray(0, 4).toString()).toBe('%PDF');
    }
    const acc = await http().post('/api/v1/account/export').set(auth(owner)).expect(201);
    expect(acc.body.data.status).toBe('READY');
    const list = await http().get('/api/v1/exports').set(auth(owner)).expect(200);
    expect(list.body.data.length).toBeGreaterThanOrEqual(3);
    // other users cannot download
    const stranger = await registerUser(app);
    await http().get(`/api/v1/exports/${acc.body.data.id}/download`).set(auth(stranger)).expect(404);
  });
});

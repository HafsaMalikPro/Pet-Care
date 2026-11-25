import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, registerUser, TestClinic, TestUser } from '../utils';

/** Owner-side pet health profile: sub-records, archive/restore, records, vaccinations, lab results, medications, dashboard. */
describe('Owner pet records', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let clinic: TestClinic;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const today = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    petId = (await createPet(app, owner, 'Records')).id;
    clinic = await createClinic(app);
    await grantPlan(prisma, { clinicId: clinic.clinicId }, 'CLINIC_PROFESSIONAL');
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('health profile sub-records', () => {
    it('creates, edits and deletes allergies', async () => {
      const a = (await http().post(`/api/v1/pets/${petId}/allergies`).set(auth(owner)).send({ allergen: 'Chicken', severity: 'MODERATE' }).expect(201)).body.data;
      expect(a).toMatchObject({ allergen: 'Chicken', severity: 'MODERATE', source: 'OWNER' });
      const upd = await http().patch(`/api/v1/pets/${petId}/allergies/${a.id}`).set(auth(owner)).send({ allergen: 'Chicken protein', reaction: 'Itching', severity: 'SEVERE' }).expect(200);
      expect(upd.body.data).toMatchObject({ allergen: 'Chicken protein', reaction: 'Itching', severity: 'SEVERE' });
      await http().post(`/api/v1/pets/${petId}/allergies`).set(auth(owner)).send({ allergen: '' }).expect(422);
      await http().delete(`/api/v1/pets/${petId}/allergies/${a.id}`).set(auth(owner)).expect(200);
      expect(await prisma.petAllergy.count({ where: { id: a.id } })).toBe(0);
      await http().delete(`/api/v1/pets/${petId}/allergies/${a.id}`).set(auth(owner)).expect(404);
    });

    it('does not let an owner change clinic-verified allergies or conditions', async () => {
      await http().post(`/api/v1/pets/${petId}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'FULL' }).expect(201);
      const H = clinicHeaders(clinic);
      const a = (await http().post(`/api/v1/clinic/patients/${petId}/allergies`).set(H).send({ allergen: 'Penicillin', severity: 'SEVERE' }).expect(201)).body.data;
      const c = (await http().post(`/api/v1/clinic/patients/${petId}/conditions`).set(H).send({ name: 'Chronic kidney disease' }).expect(201)).body.data;
      expect(a.source).toBe('CLINIC');
      expect(c.source).toBe('CLINIC');
      await http().patch(`/api/v1/pets/${petId}/allergies/${a.id}`).set(auth(owner)).send({ allergen: 'None' }).expect(403);
      await http().delete(`/api/v1/pets/${petId}/allergies/${a.id}`).set(auth(owner)).expect(403);
      await http().patch(`/api/v1/pets/${petId}/conditions/${c.id}`).set(auth(owner)).send({ name: 'Healthy' }).expect(403);
      await http().delete(`/api/v1/pets/${petId}/conditions/${c.id}`).set(auth(owner)).expect(403);
      const pet = (await http().get(`/api/v1/pets/${petId}`).set(auth(owner)).expect(200)).body.data;
      expect(pet.allergies.some((x: { allergen: string }) => x.allergen === 'Penicillin')).toBe(true);
      const access = await http().get(`/api/v1/pets/${petId}/clinic-access`).set(auth(owner)).expect(200);
      expect(access.body.data.grants.some((g: { clinic: { id: string }; scope: string; active: boolean }) => g.clinic.id === clinic.clinicId && g.scope === 'FULL' && g.active)).toBe(true);
    });

    it('creates, edits and deletes conditions', async () => {
      const c = (await http().post(`/api/v1/pets/${petId}/conditions`).set(auth(owner)).send({ name: 'Otitis', status: 'ACTIVE', diagnosedAt: today() }).expect(201)).body.data;
      const upd = await http().patch(`/api/v1/pets/${petId}/conditions/${c.id}`).set(auth(owner)).send({ name: 'Otitis externa', status: 'RESOLVED' }).expect(200);
      expect(upd.body.data).toMatchObject({ name: 'Otitis externa', status: 'RESOLVED' });
      await http().delete(`/api/v1/pets/${petId}/conditions/${c.id}`).set(auth(owner)).expect(200);
      expect(await prisma.petCondition.count({ where: { id: c.id } })).toBe(0);
    });

    it('adds and removes identifiers, insurance and emergency contacts', async () => {
      const id = (await http().post(`/api/v1/pets/${petId}/identifiers`).set(auth(owner)).send({ type: 'TATTOO', value: `TAT-${Date.now()}` }).expect(201)).body.data;
      await http().post(`/api/v1/pets/${petId}/identifiers`).set(auth(owner)).send({ type: 'BARCODE', value: 'x' }).expect(422);
      const ins = (await http().post(`/api/v1/pets/${petId}/insurance`).set(auth(owner)).send({ provider: 'PetSure', policyNumber: 'PS-1', validFrom: today() }).expect(201)).body.data;
      const insUpd = await http().patch(`/api/v1/pets/${petId}/insurance/${ins.id}`).set(auth(owner)).send({ provider: 'PetSure', policyNumber: 'PS-2', coverage: 'Accident and illness' }).expect(200);
      expect(insUpd.body.data).toMatchObject({ policyNumber: 'PS-2', coverage: 'Accident and illness', validFrom: null });
      const contact = (await http().post(`/api/v1/pets/${petId}/emergency-contacts`).set(auth(owner)).send({ name: 'Neighbour', phone: '+44 20 0000 0000', relationship: 'Friend' }).expect(201)).body.data;
      const pet = (await http().get(`/api/v1/pets/${petId}`).set(auth(owner)).expect(200)).body.data;
      expect(pet.identifiers.some((x: { id: string }) => x.id === id.id)).toBe(true);
      expect(pet.insurance.some((x: { id: string }) => x.id === ins.id)).toBe(true);
      expect(pet.emergencyContacts.some((x: { id: string }) => x.id === contact.id)).toBe(true);
      await http().delete(`/api/v1/pets/${petId}/identifiers/${id.id}`).set(auth(owner)).expect(200);
      await http().delete(`/api/v1/pets/${petId}/insurance/${ins.id}`).set(auth(owner)).expect(200);
      await http().delete(`/api/v1/pets/${petId}/emergency-contacts/${contact.id}`).set(auth(owner)).expect(200);
      await http().delete(`/api/v1/pets/${petId}/emergency-contacts/${contact.id}`).set(auth(owner)).expect(404);
      expect(await prisma.petIdentifier.count({ where: { id: id.id } })).toBe(0);
      expect(await prisma.petInsurance.count({ where: { id: ins.id } })).toBe(0);
    });

    it('rejects a sub-record id that belongs to another pet of the same owner', async () => {
      const other = await createPet(app, owner, 'Other');
      const ins = (await http().post(`/api/v1/pets/${other.id}/insurance`).set(auth(owner)).send({ provider: 'X', policyNumber: 'Y' }).expect(201)).body.data;
      await http().patch(`/api/v1/pets/${petId}/insurance/${ins.id}`).set(auth(owner)).send({ provider: 'Z', policyNumber: 'Z' }).expect(404);
      await http().delete(`/api/v1/pets/${petId}/insurance/${ins.id}`).set(auth(owner)).expect(404);
      expect(await prisma.petInsurance.count({ where: { id: ins.id } })).toBe(1);
    });
  });

  it('restores an archived pet', async () => {
    const pet = await createPet(app, owner, 'Comeback');
    await http().delete(`/api/v1/pets/${pet.id}`).set(auth(owner)).expect(200);
    expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).status).not.toBe('ACTIVE');
    const restored = await http().post(`/api/v1/pets/${pet.id}/restore`).set(auth(owner)).expect(200);
    expect(restored.body.data.status).toBe('ACTIVE');
    // idempotent on an active pet
    expect((await http().post(`/api/v1/pets/${pet.id}/restore`).set(auth(owner)).expect(200)).body.data.status).toBe('ACTIVE');
  });

  it('reads and deletes owner medical records, but never clinic records', async () => {
    const rec = (await http().post(`/api/v1/pets/${petId}/medical-records`).set(auth(owner)).send({ recordType: 'NOTE', title: 'Ate grass', occurredAt: new Date().toISOString() }).expect(201)).body.data;
    const got = await http().get(`/api/v1/medical-records/${rec.id}`).set(auth(owner)).expect(200);
    expect(got.body.data).toMatchObject({ id: rec.id, title: 'Ate grass', source: 'OWNER' });
    await http().delete(`/api/v1/medical-records/${rec.id}`).set(auth(owner)).expect(200);
    expect((await prisma.medicalRecord.findUniqueOrThrow({ where: { id: rec.id } })).deletedAt).not.toBeNull();
    await http().get(`/api/v1/medical-records/${rec.id}`).set(auth(owner)).expect(404);
    await http().delete(`/api/v1/medical-records/${rec.id}`).set(auth(owner)).expect(404);
    const clinicRec = await prisma.medicalRecord.create({ data: { petId, recordType: 'NOTE', title: 'Clinic note', content: {}, occurredAt: new Date(), source: 'CLINIC', clinicId: clinic.clinicId, authorId: clinic.admin.id, verificationStatus: 'VERIFIED' } });
    const locked = await http().delete(`/api/v1/medical-records/${clinicRec.id}`).set(auth(owner)).expect(409);
    expect(locked.body.error.code).toBe('RECORD_LOCKED');
  });

  it('lists upcoming and overdue vaccinations and deletes an owner entry', async () => {
    const due = (await http().post(`/api/v1/pets/${petId}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Rabies', administeredAt: today(), nextDueAt: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10) }).expect(201)).body.data;
    const late = (await http().post(`/api/v1/pets/${petId}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Leptospirosis', administeredAt: '2024-01-10', nextDueAt: '2025-01-10' }).expect(201)).body.data;
    const up = await http().get('/api/v1/vaccinations/upcoming').set(auth(owner)).expect(200);
    expect(up.body.data.dueSoon.some((v: { id: string }) => v.id === due.id)).toBe(true);
    expect(up.body.data.overdue.some((v: { id: string }) => v.id === late.id)).toBe(true);
    await http().delete(`/api/v1/vaccinations/${late.id}`).set(auth(owner)).expect(200);
    const after = await http().get('/api/v1/vaccinations/upcoming').set(auth(owner)).expect(200);
    expect(after.body.data.overdue.some((v: { id: string }) => v.id === late.id)).toBe(false);
  });

  it('stores owner-entered lab results, flags out-of-range values, and reads them back', async () => {
    const created = await http().post(`/api/v1/pets/${petId}/lab-results`).set(auth(owner)).send({ resultDate: new Date().toISOString(), laboratory: 'Home lab', values: [{ analyte: 'Glucose', value: '9.9', unit: 'mmol/L', referenceLow: 3.5, referenceHigh: 7 }] }).expect(201);
    expect(created.body.data.source).toBe('OWNER');
    const id = created.body.data.id;
    const got = await http().get(`/api/v1/lab-results/${id}`).set(auth(owner)).expect(200);
    expect(got.body.data.values[0]).toMatchObject({ analyte: 'Glucose', value: '9.9' });
    expect(got.body.data.values[0].flag).toBe('HIGH');
    const list = await http().get(`/api/v1/pets/${petId}/lab-results`).set(auth(owner)).expect(200);
    expect(list.body.data.results.some((r: { id: string }) => r.id === id)).toBe(true);
    await http().post(`/api/v1/pets/${petId}/lab-results`).set(auth(owner)).send({ resultDate: 'yesterday', values: [] }).expect(422);
  });

  it('lists prescriptions, reads one, and records dose logs', async () => {
    const rx = (await http().post(`/api/v1/pets/${petId}/medications`).set(auth(owner)).send({ items: [{ medicationName: 'Fish oil', dosage: '1 capsule', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: today(), durationDays: 10 }] }).expect(201)).body.data;
    const list = await http().get(`/api/v1/pets/${petId}/prescriptions`).set(auth(owner)).expect(200);
    expect(list.body.data.some((p: { id: string }) => p.id === rx.id)).toBe(true);
    const one = await http().get(`/api/v1/prescriptions/${rx.id}`).set(auth(owner)).expect(200);
    expect(one.body.data.items[0].medicationName).toBe('Fish oil');
    const schedule = await prisma.medicationSchedule.findFirstOrThrow({ where: { petId, prescriptionItemId: one.body.data.items[0].id } });
    await http().post(`/api/v1/medication-schedules/${schedule.id}/logs`).set(auth(owner)).send({ scheduledFor: new Date(`${today()}T08:00:00.000Z`).toISOString(), status: 'GIVEN' }).expect(201);
    const logs = await http().get(`/api/v1/pets/${petId}/medication-logs`).set(auth(owner)).expect(200);
    expect(logs.body.data.some((l: { status: string }) => l.status === 'GIVEN')).toBe(true);
  });

  it('builds the owner dashboard from live data', async () => {
    const d = (await http().get('/api/v1/dashboard/owner').set(auth(owner)).expect(200)).body.data;
    expect(d.petCount).toBe(await prisma.pet.count({ where: { primaryOwnerId: owner.id, status: 'ACTIVE' } }));
    expect(d.activeMedicationCount).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(d.upcomingAppointments)).toBe(true);
    expect(Array.isArray(d.vaccinesDue)).toBe(true);
    const stranger = await registerUser(app);
    expect((await http().get('/api/v1/dashboard/owner').set(auth(stranger)).expect(200)).body.data.petCount).toBe(0);
  });
});

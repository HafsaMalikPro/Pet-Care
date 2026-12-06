import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { addDaysIso } from '../../src/common/utils/time';
import { auth, clinicHeaders, createClinic, createTestApp, grantPlan, makePlatformAdmin, registerUser, stepUp, TestClinic, TestUser } from '../utils';

/** Clinic configuration: profile, branches, opening hours, holidays, departments, services, doctors, leave, credentials. */
describe('Clinic setup', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let H: Record<string, string>;
  const http = () => request(app.getHttpServer());
  const avail = (day: string, days = 1, c: TestClinic = clinic) => http().get(`/api/v1/clinics/${c.clinicId}/availability`).query({ branchId: c.branchId, serviceId: c.serviceId, from: day, days }).expect(200);
  const slotsOn = async (day: string) => (await avail(day)).body.data.days[0].slots as { startAt: string; doctorId?: string }[];
  const inDays = (n: number) => addDaysIso(new Date().toISOString().slice(0, 10), n);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app, { name: `Setup Vets ${Date.now()}` });
    await grantPlan(prisma, { clinicId: clinic.clinicId }, 'CLINIC_PROFESSIONAL');
    H = clinicHeaders(clinic);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('updates the clinic profile, and sends a verified clinic back to review when its legal identity changes', async () => {
    const p = await http().patch('/api/v1/clinic/profile').set(H).send({ description: 'Friendly practice', facilities: ['X-ray', 'Parking'] }).expect(200);
    expect(p.body.data).toMatchObject({ description: 'Friendly practice', facilities: ['X-ray', 'Parking'], verificationStatus: 'VERIFIED' });
    const same = await http().patch(`/api/v1/clinics/${clinic.clinicId}`).set(H).send({ phone: '+44 20 1111 2222' }).expect(200);
    expect(same.body.data.verificationStatus).toBe('VERIFIED');
    const changed = await http().patch(`/api/v1/clinics/${clinic.clinicId}`).set(H).send({ legalName: 'Completely Different Ltd' }).expect(200);
    expect(changed.body.data.verificationStatus).toBe('UNDER_REVIEW');
    await prisma.clinic.update({ where: { id: clinic.clinicId }, data: { verificationStatus: 'VERIFIED' } });
    await http().patch('/api/v1/clinic/profile').set(H).send({ website: 'not a url' }).expect(422);
  });

  it('records an audit entry for a profile update, with real dates and the rating (regression: Decimal/Date snapshots)', async () => {
    const started = new Date();
    await http().patch('/api/v1/clinic/profile').set(H).send({ description: `Audited ${Date.now()}` }).expect(200);
    const entry = await prisma.auditLog.findFirst({ where: { entityId: clinic.clinicId, entityType: 'clinic', createdAt: { gte: started } }, orderBy: { createdAt: 'desc' } });
    expect(entry).not.toBeNull();
    const before = entry!.before as Record<string, unknown>;
    expect(typeof before.createdAt).toBe('string');
    expect(new Date(before.createdAt as string).getTime()).not.toBeNaN();
    expect(before.ratingAverage).toBeDefined();
    expect(Number(before.ratingAverage)).not.toBeNaN();
  });

  it('adds and edits a branch, keeps the main branch active, and sets opening hours', async () => {
    const b = (await http().post('/api/v1/clinic/branches').set(H).send({ name: 'Second site', addressLine1: '2 Low St', city: 'Testville', country: 'gb', timezone: 'Europe/London' }).expect(201)).body.data;
    expect(b).toMatchObject({ name: 'Second site', country: 'GB', isMain: false });
    const upd = await http().patch(`/api/v1/clinic/branches/${b.id}`).set(H).send({ name: 'Riverside', emergencyAvailable: true }).expect(200);
    expect(upd.body.data).toMatchObject({ name: 'Riverside', emergencyAvailable: true });
    const main = await http().patch(`/api/v1/clinic/branches/${clinic.branchId}`).set(H).send({ isActive: false }).expect(409);
    expect(main.body.error.code).toBe('MAIN_BRANCH');
    const week = Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, isClosed: d === 0, opensAt: '09:00', closesAt: '17:00' }));
    await http().put(`/api/v1/clinic/branches/${b.id}/opening-hours`).set(H).send({ days: week }).expect(200);
    const rows = await prisma.clinicOpeningHours.findMany({ where: { branchId: b.id }, orderBy: { dayOfWeek: 'asc' } });
    expect(rows).toHaveLength(7);
    expect(rows[0].isClosed).toBe(true);
    await http().put(`/api/v1/clinic/branches/${b.id}/opening-hours`).set(H).send({ days: week.slice(0, 6) }).expect(422);
    const profile = await http().get('/api/v1/clinic/profile').set(H).expect(200);
    expect(profile.body.data.branches.some((x: { id: string }) => x.id === b.id)).toBe(true);
  });

  it('closes a day with a holiday and reopens it when the holiday is removed', async () => {
    const day = inDays(5);
    expect((await slotsOn(day)).length).toBeGreaterThan(0);
    const h = (await http().post('/api/v1/clinic/holidays').set(H).send({ date: day, name: 'Founders day', branchId: clinic.branchId }).expect(201)).body.data;
    expect(await slotsOn(day)).toHaveLength(0);
    await http().delete(`/api/v1/clinic/holidays/${h.id}`).set(H).expect(200);
    expect((await slotsOn(day)).length).toBeGreaterThan(0);
    await http().delete(`/api/v1/clinic/holidays/${h.id}`).set(H).expect(404);
  });

  it('adds and removes departments', async () => {
    const d = (await http().post('/api/v1/clinic/departments').set(H).send({ name: 'Surgery' }).expect(201)).body.data;
    expect(d.name).toBe('Surgery');
    await http().delete(`/api/v1/clinic/departments/${d.id}`).set(H).expect(200);
    expect(await prisma.clinicDepartment.count({ where: { id: d.id } })).toBe(0);
    await http().delete(`/api/v1/clinic/departments/${d.id}`).set(H).expect(404);
  });

  it('creates, lists, publishes and deactivates services', async () => {
    const s = (await http().post('/api/v1/clinic/services').set(H).send({ name: 'Dental scale', category: 'Dental', durationMinutes: 60, price: 180, supportedSpecies: ['DOG'] }).expect(201)).body.data;
    expect((await http().get('/api/v1/clinic/services').set(H).expect(200)).body.data.some((x: { id: string }) => x.id === s.id)).toBe(true);
    const pub = await http().get(`/api/v1/clinics/${clinic.clinicId}/services`).expect(200);
    expect(pub.body.data.some((x: { id: string }) => x.id === s.id)).toBe(true);
    await http().patch(`/api/v1/clinic/services/${s.id}`).set(H).send({ isActive: false }).expect(200);
    const after = await http().get(`/api/v1/clinics/${clinic.clinicId}/services`).expect(200);
    expect(after.body.data.some((x: { id: string }) => x.id === s.id)).toBe(false);
    await http().post('/api/v1/clinic/services').set(H).send({ name: 'Too short', category: 'Consultation', durationMinutes: 1, price: 1, supportedSpecies: ['DOG'] }).expect(422);
  });

  it('adds a doctor, edits the profile, lists doctors publicly, and blocks booking during leave', async () => {
    const d = (await http().post('/api/v1/clinic/doctors').set(H).send({ displayName: 'Dr Second', bio: 'Exotics', experienceYears: 4 }).expect(201)).body.data;
    const upd = await http().patch(`/api/v1/clinic/doctors/${d.id}`).set(H).send({ bio: 'Exotics and birds', acceptsOnlineBooking: true }).expect(200);
    expect(upd.body.data.bio).toBe('Exotics and birds');
    const list = await http().get('/api/v1/clinic/doctors').set(H).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([clinic.doctorId, d.id]));
    const pub = await http().get(`/api/v1/clinics/${clinic.clinicId}/doctors`).expect(200);
    expect(pub.body.data.some((x: { id: string }) => x.id === clinic.doctorId)).toBe(true);
    const all = await http().get('/api/v1/doctors').query({ q: 'Dr Test', pageSize: 100 }).expect(200);
    expect(Array.isArray(all.body.data)).toBe(true);

    const day = inDays(6);
    expect((await slotsOn(day)).length).toBeGreaterThan(0);
    const leave = await http().post(`/api/v1/clinic/doctors/${clinic.doctorId}/leave`).set(H).send({ startAt: `${day}T00:00:00.000Z`, endAt: `${addDaysIso(day, 1)}T00:00:00.000Z`, reason: 'Conference' }).expect(201);
    const leaveId = leave.body.data.leave.id;
    expect((await slotsOn(day)).filter((s) => !s.doctorId || s.doctorId === clinic.doctorId)).toHaveLength(0);
    await http().delete(`/api/v1/clinic/doctors/${clinic.doctorId}/leave/${leaveId}`).set(H).expect(200);
    expect((await slotsOn(day)).length).toBeGreaterThan(0);
    await http().delete(`/api/v1/clinic/doctors/${clinic.doctorId}/leave/${leaveId}`).set(H).expect(404);
  });

  it('enforces the tier doctor limit and reports usage on the clinic tier view', async () => {
    const tier = await http().get('/api/v1/clinic/subscription').set(H).expect(200);
    expect(tier.body.data.usage.branches).toBeGreaterThanOrEqual(1);
    expect(tier.body.data.entitlements.maxDoctors).toBeGreaterThan(0);
    const small = await createClinic(app);
    const SH = clinicHeaders(small);
    const max = (await http().get('/api/v1/clinic/subscription').set(SH).expect(200)).body.data.entitlements.maxDoctors as number;
    for (let i = (await prisma.doctor.count({ where: { clinicId: small.clinicId, isActive: true } })); i < max; i++) await http().post('/api/v1/clinic/doctors').set(SH).send({ displayName: `Dr Extra ${i}` }).expect(201);
    const over = await http().post('/api/v1/clinic/doctors').set(SH).send({ displayName: 'Dr One Too Many' }).expect(402);
    expect(over.body.error.code).toBe('PLAN_LIMIT_DOCTORS');
  });

  it('uploads a verification document that only the clinic and platform admins can download', async () => {
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const init = await http().post('/api/v1/clinic/verification/documents').set(H).send({ title: 'Practice licence', fileName: 'licence.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') }).expect(201);
    await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
    const id = init.body.data.document.id;
    await http().post(`/api/v1/clinic/verification/documents/${id}/versions/1/complete`).set(H).send({}).expect(200);
    const dl = await http().get(`/api/v1/clinic/verification/documents/${id}/download`).set(H).expect(200);
    const file = await http().get(new URL(dl.body.data.url).pathname).expect(200);
    expect(Buffer.from(file.body).equals(PDF)).toBe(true);
    const other = await createClinic(app);
    await http().get(`/api/v1/clinic/verification/documents/${id}/download`).set(clinicHeaders(other)).expect(404);
    await http().post('/api/v1/clinic/verification/documents').set(H).send({ title: 'Bad', fileName: 'x.gif', mimeType: 'image/gif', sizeBytes: 10, checksumSha256: 'a'.repeat(64) }).expect(422);
  });

  it('reviews doctor credentials as a platform admin (step-up required)', async () => {
    const cred = (await http().post(`/api/v1/clinic/doctors/${clinic.doctorId}/credentials`).set(H).send({ type: 'LICENSE', title: 'RCVS registration', licenseNumber: 'RCVS-123' }).expect(201)).body.data;
    const admin: TestUser = await registerUser(app, { prefix: 'admin' });
    await makePlatformAdmin(prisma, admin.id);
    const pending = await http().get('/api/v1/admin/doctor-credentials').query({ status: 'PENDING' }).set(auth(admin)).expect(200);
    expect(pending.body.data.some((c: { id: string }) => c.id === cred.id)).toBe(true);
    const noStep = await http().post(`/api/v1/admin/doctor-credentials/${cred.id}`).set(auth(admin)).send({ status: 'VERIFIED' }).expect(403);
    expect(noStep.body.error.code).toBe('STEP_UP_REQUIRED');
    await stepUp(app, admin);
    await http().post(`/api/v1/admin/doctor-credentials/${cred.id}`).set(auth(admin)).send({ status: 'VERIFIED', notes: 'Checked register' }).expect(200);
    expect((await prisma.doctorCredential.findUniqueOrThrow({ where: { id: cred.id } })).status).toBe('VERIFIED');
    const clinics = await http().get('/api/v1/admin/clinics').query({ q: 'Setup Vets' }).set(auth(admin)).expect(200);
    expect(clinics.body.data.some((c: { id: string }) => c.id === clinic.clinicId)).toBe(true);
  });
});

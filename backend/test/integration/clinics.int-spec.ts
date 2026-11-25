import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import request from 'supertest';
import { addDaysIso } from '../../src/common/utils/time';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createTestApp, makePlatformAdmin, registerUser, stepUp, TestClinic } from '../utils';

const tomorrow = () => addDaysIso(new Date().toISOString().slice(0, 10), 1);

describe('Clinic discovery, management & verification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  // Unique per run: the test database keeps clinics from earlier runs, so a shared name would page this one out.
  const NAME = `Discovery Vets ${Date.now()}`;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app, { name: NAME });
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  describe('availability engine', () => {
    const slotsFor = async (date: string, extra: Record<string, string> = {}) => {
      const r = await http().get(`/api/v1/clinics/${clinic.clinicId}/availability`).query({ branchId: clinic.branchId, serviceId: clinic.serviceId, from: date, days: 1, ...extra }).expect(200);
      return r.body.data.days[0] as { closed: boolean; reason?: string; slots: { startAt: string; endAt: string; doctorIds: string[] }[] };
    };

    it('offers 30-minute slots inside the schedule and outside the lunch break', async () => {
      const day = await slotsFor(tomorrow());
      const times = day.slots.map((s) => s.startAt.slice(11, 16));
      expect(times[0]).toBe('09:00');
      expect(times).toContain('11:30');
      expect(times).not.toContain('12:00');
      expect(times).not.toContain('12:30');
      expect(times.at(-1)).toBe('16:30');
      expect(day.slots[0].doctorIds).toEqual([clinic.doctorId]);
    });

    it('removes slots for holidays, closed days and doctor leave', async () => {
      const H = clinicHeaders(clinic);
      const d2 = addDaysIso(tomorrow(), 1);
      await http().post('/api/v1/clinic/holidays').set(H).send({ date: d2, name: 'Bank holiday' }).expect(201);
      expect(await slotsFor(d2)).toMatchObject({ closed: true, reason: 'Bank holiday', slots: [] });
      const d3 = addDaysIso(tomorrow(), 2);
      await http().post(`/api/v1/clinic/doctors/${clinic.doctorId}/leave`).set(H).send({ startAt: `${d3}T09:00:00Z`, endAt: `${d3}T11:00:00Z`, reason: 'Training' }).expect(201);
      const t3 = (await slotsFor(d3)).slots.map((s) => s.startAt.slice(11, 16));
      expect(t3[0]).toBe('11:00');
    });

    it('rejects invalid schedules', async () => {
      const H = clinicHeaders(clinic);
      await http().put(`/api/v1/clinic/doctors/${clinic.doctorId}/schedule`).set(H).send({ rows: [{ branchId: clinic.branchId, dayOfWeek: 1, startTime: '17:00', endTime: '09:00' }] }).expect(422);
      await http().put(`/api/v1/clinic/doctors/${clinic.doctorId}/schedule`).set(H).send({ rows: [{ branchId: clinic.branchId, dayOfWeek: 1, startTime: '09:00', endTime: '13:00' }, { branchId: clinic.branchId, dayOfWeek: 1, startTime: '12:00', endTime: '15:00' }] }).expect(422);
    });

    it('computes local times in the branch timezone (Asia/Tokyo)', async () => {
      const tokyo = await createClinic(app, { timezone: 'Asia/Tokyo' });
      const r = await http().get(`/api/v1/clinics/${tokyo.clinicId}/availability`).query({ branchId: tokyo.branchId, serviceId: tokyo.serviceId, from: addDaysIso(tomorrow(), 3), days: 1 }).expect(200);
      expect(r.body.data.timezone).toBe('Asia/Tokyo');
      expect(r.body.data.days[0].slots[0].startAt.slice(11, 16)).toBe('00:00'); // 09:00 JST = 00:00 UTC
    });
  });

  describe('directory & profiles', () => {
    it('lists verified clinics publicly with filters, and hides unverified ones by default', async () => {
      const pendingName = `Pending Clinic ${Date.now()}`;
      const pending = await createClinic(app, { verify: false, name: pendingName });
      const res = await http().get('/api/v1/clinics').query({ q: NAME, species: 'DOG' }).expect(200);
      expect(res.body.data.some((c: { id: string; verified: boolean }) => c.id === clinic.clinicId && c.verified)).toBe(true);
      const all = await http().get('/api/v1/clinics').query({ pageSize: 100 }).expect(200);
      expect(all.body.data.some((c: { id: string }) => c.id === pending.clinicId)).toBe(false);
      const withPending = await http().get('/api/v1/clinics').query({ includeUnverified: true, q: pendingName }).expect(200);
      expect(withPending.body.data.find((c: { id: string }) => c.id === pending.clinicId).verified).toBe(false);
      const none = await http().get('/api/v1/clinics').query({ q: NAME, species: 'FISH' }).expect(200);
      expect(none.body.data).toHaveLength(0);
    });

    it('supports distance search and shows the next available slot', async () => {
      const near = await http().get('/api/v1/clinics').query({ lat: 51.5, lng: -0.1, radiusKm: 5, q: NAME }).expect(200);
      expect(near.body.data[0].distanceKm).toBeLessThan(1);
      expect(near.body.data[0].nextAvailable).toBeTruthy();
      const far = await http().get('/api/v1/clinics').query({ lat: 40.7, lng: -74, radiusKm: 50, q: NAME }).expect(200);
      expect(far.body.data).toHaveLength(0);
    });

    it('serves clinic and doctor profiles; doctors are not shown as licensed until verified', async () => {
      const p = await http().get(`/api/v1/clinics/${clinic.clinicId}`).expect(200);
      expect(p.body.data.services[0]).toMatchObject({ name: 'Consultation', price: 50 });
      const d = await http().get(`/api/v1/doctors/${clinic.doctorId}`).expect(200);
      expect(d.body.data.licenseVerified).toBe(false);
      await http().post(`/api/v1/clinic/doctors/${clinic.doctorId}/credentials`).set(clinicHeaders(clinic)).send({ type: 'LICENSE', title: 'Registered veterinary surgeon', licenseNumber: 'X1', country: 'GB' }).expect(201);
      const d2 = await http().get(`/api/v1/doctors/${clinic.doctorId}`).expect(200);
      expect(d2.body.data.licenseVerified).toBe(false);
    });
  });

  describe('tenant isolation & roles', () => {
    it('blocks other clinics and non-members, and enforces role permissions', async () => {
      const other = await createClinic(app);
      await http().get('/api/v1/clinic/profile').set({ ...auth(other.admin), 'X-Clinic-Id': clinic.clinicId }).expect(403);
      await http().patch(`/api/v1/clinic/services/${clinic.serviceId}`).set(clinicHeaders(other)).send({ price: 1 }).expect(404);
      await http().get('/api/v1/clinic/profile').set(auth(clinic.admin)).expect(400);

      const receptionist = await registerUser(app, { prefix: 'reception' });
      await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinic)).send({ email: receptionist.email, roles: ['RECEPTIONIST'] }).expect(201);
      const R = clinicHeaders(clinic, receptionist);
      await http().get('/api/v1/clinic/profile').set(R).expect(200);
      await http().put('/api/v1/clinic/settings').set(R).send({ minLeadTimeMinutes: 10 }).expect(403);
      await http().post('/api/v1/clinic/staff').set(R).send({ email: 'x@example.com', roles: ['CLINIC_ADMIN'] }).expect(403);

      const unknown = await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinic)).send({ email: `nobody.${Date.now()}@example.com`, roles: ['VETERINARIAN'] }).expect(404);
      expect(unknown.body.error.code).toBe('USER_NOT_REGISTERED');
    });

    it('keeps at least one clinic administrator', async () => {
      const staff = await http().get('/api/v1/clinic/staff').set(clinicHeaders(clinic)).expect(200);
      const me = staff.body.data.find((s: { userId: string }) => s.userId === clinic.admin.id);
      const r = await http().patch(`/api/v1/clinic/staff/${me.id}`).set(clinicHeaders(clinic)).send({ roles: ['VETERINARIAN'] }).expect(409);
      expect(r.body.error.code).toBe('LAST_CLINIC_ADMIN');
    });
  });

  describe('verification workflow', () => {
    it('requires documents, then PENDING → UNDER_REVIEW → VERIFIED only by authorized admins', async () => {
      const c = await createClinic(app, { verify: false });
      const H = clinicHeaders(c);
      const incomplete = await http().post('/api/v1/clinic/verification/submit').set(H).expect(422);
      expect(incomplete.body.error.message).toMatch(/document/);
      const pdf = Buffer.from('%PDF-1.4\n%%EOF\n registration certificate');
      const init = await http().post('/api/v1/clinic/verification/documents').set(H).send({ title: 'Registration certificate', fileName: 'reg.pdf', mimeType: 'application/pdf', sizeBytes: pdf.length, checksumSha256: createHash('sha256').update(pdf).digest('hex') }).expect(201);
      await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(pdf).expect(200);
      const done = await http().post(`/api/v1/clinic/verification/documents/${init.body.data.document.id}/versions/1/complete`).set(H).send({}).expect(200);
      expect(done.body.data.uploadStatus).toBe('AVAILABLE');
      await http().post('/api/v1/clinic/verification/submit').set(H).expect(200);

      const nonAdmin = await registerUser(app);
      await http().post(`/api/v1/admin/clinics/${c.clinicId}/verification`).set(auth(nonAdmin)).send({ action: 'APPROVE' }).expect(403);
      const admin = await registerUser(app, { prefix: 'admin' });
      await makePlatformAdmin(prisma, admin.id);
      const noStepUp = await http().post(`/api/v1/admin/clinics/${c.clinicId}/verification`).set(auth(admin)).send({ action: 'APPROVE' }).expect(403);
      expect(noStepUp.body.error.code).toBe('STEP_UP_REQUIRED');
      await stepUp(app, admin);
      await http().post(`/api/v1/admin/clinics/${c.clinicId}/verification`).set(auth(admin)).send({ action: 'SUSPEND', notes: 'x' }).expect(409);
      await http().post(`/api/v1/admin/clinics/${c.clinicId}/verification`).set(auth(admin)).send({ action: 'APPROVE' }).expect(200);
      const detail = await http().get(`/api/v1/admin/clinics/${c.clinicId}`).set(auth(admin)).expect(200);
      expect(detail.body.data.verificationStatus).toBe('VERIFIED');
      expect(detail.body.data.verificationReviews.map((r: { toStatus: string }) => r.toStatus)).toEqual(expect.arrayContaining(['VERIFIED', 'UNDER_REVIEW', 'PENDING']));
      expect(await prisma.auditLog.count({ where: { entityId: c.clinicId, action: 'admin.clinic_approve' } })).toBe(1);
      await http().post(`/api/v1/admin/clinics/${c.clinicId}/verification`).set(auth(admin)).send({ action: 'SUSPEND' }).expect(422);
    });
  });
});

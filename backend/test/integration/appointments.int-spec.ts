import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { addDaysIso } from '../../src/common/utils/time';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, registerUser, TestClinic, TestUser } from '../utils';

describe('Appointment booking & lifecycle', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let clinic: TestClinic;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    clinic = await createClinic(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  let dayOffset = 1;

  async function slots(day: string) {
    const r = await http().get(`/api/v1/clinics/${clinic.clinicId}/availability`).query({ branchId: clinic.branchId, serviceId: clinic.serviceId, from: day, days: 1 }).expect(200);
    return r.body.data.days[0].slots as { startAt: string }[];
  }
  async function freshSlot() {
    const day = addDaysIso(new Date().toISOString().slice(0, 10), dayOffset++);
    return (await slots(day))[0].startAt;
  }
  const bookBody = (petId: string, startAt: string, extra: Record<string, unknown> = {}) => ({ petId, clinicId: clinic.clinicId, branchId: clinic.branchId, serviceId: clinic.serviceId, startAt, reason: 'Check-up', ...extra });
  const book = (u: TestUser, body: object, key = randomUUID()) => http().post('/api/v1/appointments').set(auth(u)).set('Idempotency-Key', key).send(body);

  it('books a PENDING appointment, removes the slot, and records status history', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const startAt = await freshSlot();
    const res = await book(owner, bookBody(pet.id, startAt)).expect(201);
    expect(res.body.data).toMatchObject({ status: 'PENDING', doctor: { id: clinic.doctorId } });
    expect(res.body.data.reference).toMatch(/^PC-/);
    expect(res.body.data.statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual(['PENDING']);
    expect((await slots(startAt.slice(0, 10))).map((s) => s.startAt)).not.toContain(startAt);
    // pending appointments get no "upcoming" reminders until confirmed
    expect(await prisma.reminder.count({ where: { sourceId: res.body.data.id, status: 'SCHEDULED' } })).toBe(0);
  });

  it('requires a verified email and an idempotency key', async () => {
    const unverified = await registerUser(app, { verified: false });
    const pet = await createPet(app, unverified);
    const r = await book(unverified, bookBody(pet.id, await freshSlot())).expect(403);
    expect(r.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    const owner = await registerUser(app);
    const pet2 = await createPet(app, owner);
    const noKey = await http().post('/api/v1/appointments').set(auth(owner)).send(bookBody(pet2.id, await freshSlot())).expect(400);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('replays the same response for a retried request (no duplicate booking)', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const body = bookBody(pet.id, await freshSlot());
    const key = randomUUID();
    const a = await book(owner, body, key).expect(201);
    const b = await book(owner, body, key).expect(201);
    expect(b.body.data.id).toBe(a.body.data.id);
    expect(await prisma.appointment.count({ where: { petId: pet.id } })).toBe(1);
    await book(owner, { ...body, reason: 'different' }, key).expect(422);
  });

  it('answers every contender under heavy contention with 201 or 409, never a server error', async () => {
    // Regression: concurrent inserts into the no-overlap exclusion constraint deadlocked (40P01) and timed out (P2028).
    const startAt = await freshSlot();
    const owners = await Promise.all(Array.from({ length: 12 }, () => registerUser(app)));
    const pets = await Promise.all(owners.map((o) => createPet(app, o)));
    const results = await Promise.all(owners.map((o, i) => book(o, bookBody(pets[i].id, startAt))));
    expect(results.map((r) => r.status).filter((s) => s !== 201 && s !== 409)).toEqual([]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'SLOT_UNAVAILABLE')).toBe(true);
  });

  it('lets exactly one of many simultaneous bookings for the same slot succeed', async () => {
    const startAt = await freshSlot();
    const owners = await Promise.all(Array.from({ length: 6 }, () => registerUser(app)));
    const pets = await Promise.all(owners.map((o) => createPet(app, o)));
    const results = await Promise.all(owners.map((o, i) => book(o, bookBody(pets[i].id, startAt))));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'SLOT_UNAVAILABLE')).toBe(true);
    expect(await prisma.appointment.count({ where: { doctorId: clinic.doctorId, startAt: new Date(startAt), status: { not: 'DRAFT' } } })).toBe(1);
  });

  it('holds a slot for one user and blocks others until it expires', async () => {
    const [a, b] = [await registerUser(app), await registerUser(app)];
    const [pa, pb] = [await createPet(app, a), await createPet(app, b)];
    const startAt = await freshSlot();
    const hold = await http().post('/api/v1/appointments/hold').set(auth(a)).send(bookBody(pa.id, startAt)).expect(201);
    await book(b, bookBody(pb.id, startAt)).expect(409);
    await prisma.appointment.update({ where: { id: hold.body.data.holdId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const late = await book(a, bookBody(pa.id, startAt, { holdId: hold.body.data.holdId })).expect(409);
    expect(late.body.error.code).toBe('HOLD_EXPIRED');
  });

  it('confirm → reminders; reschedule → old reminders cancelled, new ones scheduled; cancel → all cancelled', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const first = await freshSlot();
    const appt = (await book(owner, bookBody(pet.id, first)).expect(201)).body.data;
    const H = clinicHeaders(clinic);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(H).expect(200);
    const r1 = await prisma.reminder.findMany({ where: { sourceId: appt.id, status: 'SCHEDULED' } });
    expect(r1.length).toBeGreaterThan(0);

    const second = await freshSlot();
    const moved = await http().post(`/api/v1/appointments/${appt.id}/reschedule`).set(auth(owner)).send({ startAt: second }).expect(200);
    expect(moved.body.data.status).toBe('PENDING');
    expect(await prisma.reminder.count({ where: { id: { in: r1.map((r) => r.id) }, status: 'CANCELLED' } })).toBe(r1.length);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(H).expect(200);
    const r2 = await prisma.reminder.findMany({ where: { sourceId: appt.id, status: 'SCHEDULED' } });
    expect(r2.every((r) => r.scheduledFor < new Date(second))).toBe(true);
    expect((await slots(first.slice(0, 10))).map((s) => s.startAt)).toContain(first); // old slot freed

    await http().post(`/api/v1/appointments/${appt.id}/cancel`).set(auth(owner)).send({ reason: 'Feeling better' }).expect(200);
    expect(await prisma.reminder.count({ where: { sourceId: appt.id, status: 'SCHEDULED' } })).toBe(0);
    const history = await prisma.appointmentStatusHistory.findMany({ where: { appointmentId: appt.id }, orderBy: { createdAt: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(['PENDING', 'CONFIRMED', 'PENDING', 'CONFIRMED', 'CANCELLED_BY_OWNER']);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: appt.id } })).toBe(5);
  });

  it('a completed visit leaves no reminders behind, and a stale reminder is refused at send time (regression class: reminders for completed care)', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const appt = (await book(owner, bookBody(pet.id, await freshSlot())).expect(201)).body.data;
    const H = clinicHeaders(clinic);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(H).expect(200);
    const before = await prisma.reminder.findMany({ where: { sourceId: appt.id, status: 'SCHEDULED' } });
    expect(before.length).toBeGreaterThan(0);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/start`).set(H).expect(200);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/complete`).set(H).expect(200);
    expect(await prisma.reminder.count({ where: { sourceId: appt.id, status: 'SCHEDULED' } })).toBe(0);
    // Even a reminder that escaped cancellation would not be sent: the worker re-checks the appointment first.
    const { buildReminderMessage } = await import('../../src/workers/reminder-content');
    expect((await buildReminderMessage(prisma, before[0])).valid).toBe(false);
  });

  it('enforces the state machine and clinic-only actions', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const appt = (await book(owner, bookBody(pet.id, await freshSlot())).expect(201)).body.data;
    const H = clinicHeaders(clinic);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/complete`).set(H).expect(409);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/no-show`).set(H).expect(422);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/cancel`).set(H).send({}).expect(422);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(auth(owner)).expect(400);
    const other = await createClinic(app);
    await http().post(`/api/v1/clinic/appointments/${appt.id}/confirm`).set(clinicHeaders(other)).expect(404);
    await http().get(`/api/v1/appointments/${appt.id}`).set(auth(await registerUser(app))).expect(404);
    const proposed = await freshSlot();
    await http().post(`/api/v1/clinic/appointments/${appt.id}/request-reschedule`).set(H).send({ reason: 'Doctor unavailable', proposedStartAt: proposed }).expect(200);
    const acc = await http().post(`/api/v1/appointments/${appt.id}/accept-proposal`).set(auth(owner)).expect(200);
    expect(acc.body.data).toMatchObject({ status: 'CONFIRMED', startAt: proposed });
    await http().post(`/api/v1/clinic/appointments/${appt.id}/cancel`).set(H).send({ reason: 'Clinic closed' }).expect(200);
    await http().post(`/api/v1/appointments/${appt.id}/cancel`).set(auth(owner)).expect(409);
  });

  it('shows appointments in the clinic calendar and lets the clinic share consent at booking', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner);
    const startAt = await freshSlot();
    await book(owner, bookBody(pet.id, startAt, { shareFullHistory: true })).expect(201);
    const day = startAt.slice(0, 10);
    const cal = await http().get('/api/v1/clinic/calendar').set(clinicHeaders(clinic)).query({ from: `${day}T00:00:00Z`, to: `${addDaysIso(day, 1)}T00:00:00Z` }).expect(200);
    expect(cal.body.data.some((e: { startAt: string }) => e.startAt === startAt)).toBe(true);
    const grant = await prisma.medicalRecordAccess.findUnique({ where: { petId_clinicId: { petId: pet.id, clinicId: clinic.clinicId } } });
    expect(grant?.scope).toBe('FULL');
  });
});

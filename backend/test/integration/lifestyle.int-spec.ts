import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, grantPlan, lastEmailTo, registerUser, TestUser } from '../utils';

/** Weight, activity, grooming, dental, feeding and nutrition logs (owner and caregiver permissions). */
describe('Lifestyle and care logs', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    petId = (await createPet(app, owner, 'Lifestyle')).id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('logs weight, keeps the pet weight on the latest measurement, reports the trend, and deletes', async () => {
    const older = (await http().post(`/api/v1/pets/${petId}/weight`).set(auth(owner)).send({ weightKg: 20, measuredAt: ago(72) }).expect(201)).body.data;
    const newer = (await http().post(`/api/v1/pets/${petId}/weight`).set(auth(owner)).send({ weightKg: 22, measuredAt: ago(1) }).expect(201)).body.data;
    await http().post(`/api/v1/pets/${petId}/weight`).set(auth(owner)).send({ weightKg: 21, measuredAt: ago(48) }).expect(201); // backfilled, not latest
    expect((await prisma.pet.findUniqueOrThrow({ where: { id: petId } })).weightKg?.toNumber()).toBe(22);
    const res = await http().get(`/api/v1/pets/${petId}/weight`).set(auth(owner)).expect(200);
    expect(res.body.data.logs[0].id).toBe(newer.id);
    expect(res.body.data.trend).toMatchObject({ points: 3, changeKg: 2 });
    expect(res.body.data.trend.changePercent).toBeCloseTo(10);
    const future = await http().post(`/api/v1/pets/${petId}/weight`).set(auth(owner)).send({ weightKg: 22, measuredAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(422);
    expect(future.body.error.code).toBe('DATE_IN_FUTURE');
    await http().post(`/api/v1/pets/${petId}/weight`).set(auth(owner)).send({ weightKg: -1, measuredAt: ago(1) }).expect(422);
    await http().delete(`/api/v1/weight-logs/${older.id}`).set(auth(owner)).expect(200);
    expect(await prisma.weightLog.count({ where: { id: older.id } })).toBe(0);
    await http().delete(`/api/v1/weight-logs/${older.id}`).set(auth(owner)).expect(404);
  });

  it('does not let an owner delete a clinic measurement', async () => {
    const clinicRow = await prisma.weightLog.create({ data: { petId, weightKg: 23, measuredAt: new Date(Date.now() - 7_200_000), source: 'CLINIC', recordedById: owner.id } });
    await http().delete(`/api/v1/weight-logs/${clinicRow.id}`).set(auth(owner)).expect(403);
    expect(await prisma.weightLog.count({ where: { id: clinicRow.id } })).toBe(1);
  });

  it('logs activity and summarizes minutes per day against the goal', async () => {
    await http().patch(`/api/v1/pets/${petId}`).set(auth(owner)).send({ dailyActivityGoalMin: 30 }).expect(200);
    const walk = (await http().post(`/api/v1/pets/${petId}/activity`).set(auth(owner)).send({ type: 'WALK', startedAt: ago(1), durationMinutes: 25, distanceKm: 2.5 }).expect(201)).body.data;
    await http().post(`/api/v1/pets/${petId}/activity`).set(auth(owner)).send({ type: 'PLAY', startedAt: ago(0.5), durationMinutes: 10 }).expect(201);
    const list = await http().get(`/api/v1/pets/${petId}/activity`).set(auth(owner)).expect(200);
    expect(list.body.data).toHaveLength(2);
    const summary = await http().get(`/api/v1/pets/${petId}/activity/summary`).query({ days: 7, timezone: 'UTC' }).set(auth(owner)).expect(200);
    expect(summary.body.data.goalMinutes).toBe(30);
    expect(summary.body.data.days).toHaveLength(7);
    const total = summary.body.data.days.reduce((s: number, d: { minutes: number }) => s + d.minutes, 0);
    expect(total).toBe(35);
    await http().delete(`/api/v1/activity-logs/${walk.id}`).set(auth(owner)).expect(200);
    expect((await http().get(`/api/v1/pets/${petId}/activity`).set(auth(owner)).expect(200)).body.data).toHaveLength(1);
  });

  it('logs grooming and dental care, schedules the next-due reminder, and cancels it when deleted', async () => {
    const nextDue = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const bath = (await http().post(`/api/v1/pets/${petId}/grooming`).set(auth(owner)).send({ type: 'BATH', performedAt: ago(2), performedBy: 'Me', nextDueAt: nextDue }).expect(201)).body.data;
    expect(await prisma.reminder.count({ where: { sourceType: 'GROOMING', sourceId: bath.id, status: 'SCHEDULED' } })).toBeGreaterThan(0);
    const bad = await http().post(`/api/v1/pets/${petId}/grooming`).set(auth(owner)).send({ type: 'BATH', performedAt: ago(2), nextDueAt: ago(3) }).expect(422);
    expect(bad.body.error.code).toBe('INVALID_DUE_DATE');
    expect((await http().get(`/api/v1/pets/${petId}/grooming`).set(auth(owner)).expect(200)).body.data[0].id).toBe(bath.id);
    await http().delete(`/api/v1/grooming-logs/${bath.id}`).set(auth(owner)).expect(200);
    expect(await prisma.reminder.count({ where: { sourceType: 'GROOMING', sourceId: bath.id, status: 'SCHEDULED' } })).toBe(0);

    const brush = (await http().post(`/api/v1/pets/${petId}/dental`).set(auth(owner)).send({ type: 'BRUSHING', performedAt: ago(1), nextDueAt: nextDue }).expect(201)).body.data;
    const second = (await http().post(`/api/v1/pets/${petId}/dental`).set(auth(owner)).send({ type: 'BRUSHING', performedAt: ago(0.5), nextDueAt: nextDue }).expect(201)).body.data;
    // the newer session of the same type supersedes the earlier reminder
    expect(await prisma.reminder.count({ where: { sourceType: 'DENTAL', sourceId: brush.id, status: 'SCHEDULED' } })).toBe(0);
    expect(await prisma.reminder.count({ where: { sourceType: 'DENTAL', sourceId: second.id, status: 'SCHEDULED' } })).toBeGreaterThan(0);
    expect((await http().get(`/api/v1/pets/${petId}/dental`).set(auth(owner)).expect(200)).body.data).toHaveLength(2);
    await http().delete(`/api/v1/dental-logs/${second.id}`).set(auth(owner)).expect(200);
    expect(await prisma.reminder.count({ where: { sourceType: 'DENTAL', sourceId: second.id, status: 'SCHEDULED' } })).toBe(0);
  });

  it('manages feeding plans with reminders, logs meals against a plan, and records nutrition notes', async () => {
    const plan = (await http().post(`/api/v1/pets/${petId}/feeding-plans`).set(auth(owner)).send({ foodName: 'Kibble', foodType: 'DRY', portionAmount: 120, portionUnit: 'g', timesOfDay: ['18:00', '07:30'], remindersEnabled: true }).expect(201)).body.data;
    expect(plan.timesOfDay).toEqual(['07:30', '18:00']);
    expect(await prisma.reminder.count({ where: { sourceType: 'FEEDING', sourceId: plan.id, status: 'SCHEDULED' } })).toBeGreaterThan(0);
    const off = await http().patch(`/api/v1/feeding-plans/${plan.id}`).set(auth(owner)).send({ remindersEnabled: false, portionAmount: 100 }).expect(200);
    expect(off.body.data).toMatchObject({ remindersEnabled: false });
    expect(await prisma.reminder.count({ where: { sourceType: 'FEEDING', sourceId: plan.id, status: 'SCHEDULED' } })).toBe(0);
    await http().patch(`/api/v1/feeding-plans/${plan.id}`).set(auth(owner)).send({ timesOfDay: ['25:00'] }).expect(422);
    expect((await http().get(`/api/v1/pets/${petId}/feeding-plans`).set(auth(owner)).expect(200)).body.data[0].id).toBe(plan.id);

    const log = await http().post(`/api/v1/pets/${petId}/feeding-logs`).set(auth(owner)).send({ planId: plan.id, fedAt: ago(1), foodName: 'Kibble', amount: 100, unit: 'g' }).expect(201);
    expect(log.body.data.consumed).toBe('ALL');
    const otherPet = await createPet(app, owner, 'Other');
    await http().post(`/api/v1/pets/${otherPet.id}/feeding-logs`).set(auth(owner)).send({ planId: plan.id, fedAt: ago(1), foodName: 'Kibble' }).expect(404);
    expect((await http().get(`/api/v1/pets/${petId}/feeding-logs`).set(auth(owner)).expect(200)).body.data).toHaveLength(1);

    await http().post(`/api/v1/pets/${petId}/nutrition-logs`).set(auth(owner)).send({ date: new Date().toISOString().slice(0, 10), kind: 'DIET_CHANGE', description: 'Switched to senior food' }).expect(201);
    const notes = await http().get(`/api/v1/pets/${petId}/nutrition-logs`).set(auth(owner)).expect(200);
    expect(notes.body.data[0]).toMatchObject({ kind: 'DIET_CHANGE', description: 'Switched to senior food' });

    // "delete" keeps the history: the plan is deactivated
    const del = await http().delete(`/api/v1/feeding-plans/${plan.id}`).set(auth(owner)).expect(200);
    expect(del.body.data).toEqual({ deactivated: true });
    expect(await prisma.feedingPlan.findUniqueOrThrow({ where: { id: plan.id } })).toMatchObject({ active: false, remindersEnabled: false });
  });

  it('lets a caregiver log care only with the EDIT_CARE_LOGS permission', async () => {
    const [hh] = (await http().get('/api/v1/households').set(auth(owner)).expect(200)).body.data as { id: string }[];
    const join = async (permissions: string[]) => {
      const u = await registerUser(app, { prefix: 'carer' });
      await http().post(`/api/v1/households/${hh.id}/invitations`).set(auth(owner)).send({ email: u.email, role: 'CAREGIVER', petIds: [petId], permissions }).expect(201);
      const token = decodeURIComponent(/token=([^\s&]+)/.exec((await lastEmailTo(u.email))!.text)![1]);
      await http().post('/api/v1/invitations/accept').set(auth(u)).send({ token }).expect(200);
      return u;
    };
    const viewer = await join(['VIEW_PET_PROFILE']);
    const carer = await join(['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS']);
    const walk = { type: 'WALK', startedAt: ago(1), durationMinutes: 15 };
    expect([403, 404]).toContain((await http().post(`/api/v1/pets/${petId}/activity`).set(auth(viewer)).send(walk)).status);
    const ok = await http().post(`/api/v1/pets/${petId}/activity`).set(auth(carer)).send(walk).expect(201);
    expect(ok.body.data.loggedById).toBe(carer.id);
    expect([403, 404]).toContain((await http().delete(`/api/v1/activity-logs/${ok.body.data.id}`).set(auth(viewer))).status);
  });
});

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { buildReminderMessage } from '../../src/workers/reminder-content';
import { auth, createPet, createTestApp, registerUser, TestUser } from '../utils';

const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

describe('Preventive care (deworming, flea & tick, heartworm)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const scheduled = (planId: string) => prisma.reminder.findMany({ where: { sourceType: 'PREVENTIVE', sourceId: planId, status: 'SCHEDULED' }, orderBy: { scheduledFor: 'asc' } });
  const add = (u: TestUser, body: Record<string, unknown>, pet = petId) => http().post(`/api/v1/pets/${pet}/preventive-care`).set(auth(u)).send(body);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Juno')).id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('derives the next due date from the last dose and schedules an early and a due-day reminder', async () => {
    const last = iso(20 * DAY);
    const plan = (await add(owner, { kind: 'DEWORMING', productName: 'Milbemax', intervalDays: 90, lastGivenAt: last }).expect(201)).body.data;
    expect(new Date(plan.nextDueAt).getTime()).toBe(new Date(last).getTime() + 90 * DAY);
    expect(plan.status).toBe('UP_TO_DATE');
    expect(plan.lastGivenAt).toBe(last);
    const r = await scheduled(plan.id);
    expect(r.map((x) => x.kind)).toEqual(['preventive.soon', 'preventive.due']);
    expect(r.every((x) => x.sourceVersion === plan.version)).toBe(true);
  });

  it('recording a dose clears overdue, moves the reminders, and makes the old reminders invalid at send time', async () => {
    const plan = (await add(owner, { kind: 'FLEA_TICK', productName: 'Bravecto', intervalDays: 30, lastGivenAt: iso(45 * DAY) }).expect(201)).body.data;
    expect(plan.status).toBe('OVERDUE');
    expect(await scheduled(plan.id)).toHaveLength(0); // both reminder times are already in the past
    const old = await prisma.reminder.create({ data: { sourceType: 'PREVENTIVE', sourceId: plan.id, sourceVersion: plan.version, kind: 'preventive.due', scheduledFor: new Date(), petId, dedupeKey: `test:${plan.id}` } });
    const after = (await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(owner)).send({ givenAt: iso(60_000) }).expect(201)).body.data;
    expect(after.status).toBe('UP_TO_DATE');
    expect(new Date(after.nextDueAt).getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect((await scheduled(plan.id)).map((x) => x.sourceVersion)).toEqual([after.version, after.version]);
    // A reminder created for the previous version is rejected by the worker instead of being sent.
    expect((await buildReminderMessage(prisma, { ...old, status: 'SCHEDULED' })).valid).toBe(false);
  });

  it('refuses a likely double dose unless confirmed, also when two submissions race', async () => {
    const plan = (await add(owner, { kind: 'HEARTWORM', productName: 'NexGard Spectra', intervalDays: 30 }).expect(201)).body.data;
    const given = iso(3_600_000);
    const results = await Promise.all([0, 1, 2].map(() => http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(owner)).send({ givenAt: given })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('RECENT_DOSE');
    await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(owner)).send({ givenAt: iso(1_800_000), confirmDuplicate: true }).expect(201);
    expect(await prisma.preventiveDose.count({ where: { planId: plan.id } })).toBe(2);
  });

  it('an older dose recorded late never moves the due date backwards; removing a dose recalculates it', async () => {
    const plan = (await add(owner, { kind: 'OTHER', productName: 'Ear drops course', intervalDays: 30, lastGivenAt: iso(2 * DAY) }).expect(201)).body.data;
    const due = plan.nextDueAt;
    const older = iso(40 * DAY);
    const later = (await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(owner)).send({ givenAt: older }).expect(201)).body.data;
    expect(later.nextDueAt).toBe(due);
    const newest = await prisma.preventiveDose.findFirstOrThrow({ where: { planId: plan.id }, orderBy: { givenAt: 'desc' } });
    const removed = (await http().delete(`/api/v1/preventive-doses/${newest.id}`).set(auth(owner)).expect(200)).body.data;
    expect(new Date(removed.nextDueAt).getTime()).toBe(new Date(older).getTime() + 30 * DAY);
    expect(await prisma.auditLog.count({ where: { action: 'preventive.dose_remove', entityId: plan.id } })).toBe(1);
  });

  it('a course with an end date completes, and a stopped plan sends nothing and takes no doses', async () => {
    const endsOn = new Date(Date.now() + 10 * DAY).toISOString().slice(0, 10);
    const plan = (await add(owner, { kind: 'DEWORMING', productName: 'Panacur 5-day', intervalDays: 30, lastGivenAt: iso(DAY), endsOn }).expect(201)).body.data;
    expect(plan.status).toBe('COMPLETED');
    expect(await scheduled(plan.id)).toHaveLength(0);

    const p2 = (await add(owner, { kind: 'FLEA_TICK', productName: 'Frontline', intervalDays: 30, lastGivenAt: iso(5 * DAY) }).expect(201)).body.data;
    expect(await scheduled(p2.id)).toHaveLength(2);
    const stopped = (await http().patch(`/api/v1/preventive-care/${p2.id}`).set(auth(owner)).send({ active: false }).expect(200)).body.data;
    expect(stopped.status).toBe('STOPPED');
    expect(await scheduled(p2.id)).toHaveLength(0);
    expect((await http().post(`/api/v1/preventive-care/${p2.id}/doses`).set(auth(owner)).send({ givenAt: iso(60_000) }).expect(409)).body.error.code).toBe('PLAN_STOPPED');
    // History is kept when a plan is stopped.
    expect(await prisma.preventiveDose.count({ where: { planId: p2.id } })).toBe(1);
  });

  it('changing the interval re-derives the due date from the latest dose and reschedules', async () => {
    const last = iso(10 * DAY);
    const plan = (await add(owner, { kind: 'DEWORMING', productName: 'Drontal', intervalDays: 90, lastGivenAt: last }).expect(201)).body.data;
    const upd = (await http().patch(`/api/v1/preventive-care/${plan.id}`).set(auth(owner)).send({ intervalDays: 30 }).expect(200)).body.data;
    expect(new Date(upd.nextDueAt).getTime()).toBe(new Date(last).getTime() + 30 * DAY);
    expect((await scheduled(plan.id)).every((r) => r.sourceVersion === upd.version)).toBe(true);
  });

  it('validates input: future doses, interval range, end before last dose', async () => {
    await add(owner, { kind: 'DEWORMING', productName: 'X', intervalDays: 0 }).expect(422);
    await add(owner, { kind: 'DEWORMING', productName: 'X', intervalDays: 400 }).expect(422);
    await add(owner, { kind: 'NOT_A_KIND', productName: 'X', intervalDays: 30 }).expect(422);
    await add(owner, { kind: 'DEWORMING', productName: 'X', intervalDays: 30, lastGivenAt: new Date(Date.now() + 2 * DAY).toISOString() }).expect(422);
    await add(owner, { kind: 'DEWORMING', productName: 'X', intervalDays: 30, lastGivenAt: iso(DAY), endsOn: iso(5 * DAY).slice(0, 10) }).expect(422);
  });

  it('caregivers with medication rights record doses but cannot change the plan; others get nothing', async () => {
    const plan = (await add(owner, { kind: 'DEWORMING', productName: 'Milbemax', intervalDays: 90 }).expect(201)).body.data;
    const sitter = await registerUser(app);
    await prisma.petAccessPermission.create({ data: { petId, userId: sitter.id, permissions: ['VIEW_PET_PROFILE', 'MANAGE_MEDICATION_LOGS'], grantedById: owner.id } });
    await http().get(`/api/v1/pets/${petId}/preventive-care`).set(auth(sitter)).expect(200);
    await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(sitter)).send({ givenAt: iso(60_000) }).expect(201);
    expect((await prisma.preventiveDose.findFirstOrThrow({ where: { planId: plan.id } })).givenById).toBe(sitter.id);
    await http().patch(`/api/v1/preventive-care/${plan.id}`).set(auth(sitter)).send({ intervalDays: 10 }).expect(403);
    await add(sitter, { kind: 'DEWORMING', productName: 'X', intervalDays: 30 }).expect(403);

    const viewer = await registerUser(app);
    await prisma.petAccessPermission.create({ data: { petId, userId: viewer.id, permissions: ['VIEW_PET_PROFILE'], grantedById: owner.id } });
    await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(viewer)).send({ givenAt: iso(60_000), confirmDuplicate: true }).expect(403);

    const stranger = await registerUser(app);
    const s1 = await http().get(`/api/v1/pets/${petId}/preventive-care`).set(auth(stranger));
    expect([403, 404]).toContain(s1.status);
    const s2 = await http().post(`/api/v1/preventive-care/${plan.id}/doses`).set(auth(stranger)).send({ givenAt: iso(60_000), confirmDuplicate: true });
    expect([403, 404]).toContain(s2.status);
    expect(await prisma.preventiveDose.count({ where: { planId: plan.id } })).toBe(1);
  });

  it('lists plans with status and recent doses, newest first', async () => {
    const list = (await http().get(`/api/v1/pets/${petId}/preventive-care`).set(auth(owner)).expect(200)).body.data as { status: string; doses: { givenAt: string }[] }[];
    expect(list.length).toBeGreaterThan(3);
    for (const p of list) {
      expect(['OVERDUE', 'DUE_SOON', 'UP_TO_DATE', 'COMPLETED', 'STOPPED']).toContain(p.status);
      const times = p.doses.map((d) => new Date(d.givenAt).getTime());
      expect(times).toEqual([...times].sort((a, b) => b - a));
    }
  });
});

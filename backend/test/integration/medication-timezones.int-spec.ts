import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, registerUser, TestUser } from '../utils';

/**
 * Medication schedules are anchored to the time zone they were prescribed in (docs/MEDICATION_TIME_ZONES.md):
 * a dose is the prescribed wall-clock time in that zone, whoever views it and from wherever.
 */
describe('Medication time zones', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  const http = () => request(app.getHttpServer());
  const doses = (date: string, timezone: string) => http().get('/api/v1/medications/doses').query({ date, timezone, petId }).set(auth(owner)).expect(200);
  const prescribe = (name: string, startDate: string, durationDays = 10) =>
    http().post(`/api/v1/pets/${petId}/medications`).set(auth(owner)).send({ items: [{ medicationName: name, dosage: '1 tablet', route: 'Oral', frequency: 'Once daily', timesOfDay: ['08:00'], startDate, durationDays }] }).expect(201);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app); // registered with timezone Europe/London
    petId = (await createPet(app, owner, 'Traveller')).id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('keeps the prescribed time in the schedule’s zone and reports that zone, whatever zone the viewer asks in', async () => {
    await prescribe('Thyroxine', '2026-01-05');
    const london = (await doses('2026-01-10', 'Europe/London')).body.data.filter((d: { medicationName: string }) => d.medicationName === 'Thyroxine');
    expect(london.map((d: { scheduledFor: string }) => d.scheduledFor)).toEqual(['2026-01-10T08:00:00.000Z']);
    expect(london[0].timezone).toBe('Europe/London');
    // Viewed from Karachi (UTC+5) the same dose is the same instant: it is not moved to 08:00 Karachi time.
    const karachi = (await doses('2026-01-10', 'Asia/Karachi')).body.data.filter((d: { medicationName: string }) => d.medicationName === 'Thyroxine');
    expect(karachi.map((d: { scheduledFor: string }) => d.scheduledFor)).toEqual(['2026-01-10T08:00:00.000Z']);
    expect(karachi[0].timezone).toBe('Europe/London');
  });

  it('follows daylight saving in the schedule’s zone (08:00 local before and after the clocks change)', async () => {
    await prescribe('Phenobarbital', '2026-03-27', 5); // UK clocks go forward on 29 March 2026
    const before = (await doses('2026-03-28', 'Europe/London')).body.data.find((d: { medicationName: string }) => d.medicationName === 'Phenobarbital');
    const after = (await doses('2026-03-30', 'Europe/London')).body.data.find((d: { medicationName: string }) => d.medicationName === 'Phenobarbital');
    expect(before.scheduledFor).toBe('2026-03-28T08:00:00.000Z'); // GMT
    expect(after.scheduledFor).toBe('2026-03-30T07:00:00.000Z'); // BST = UTC+1, still 08:00 on the owner's clock
  });

  it('does not shift existing schedules when the owner moves time zone; new prescriptions use the new zone', async () => {
    await http().patch('/api/v1/auth/me').set(auth(owner)).send({ timezone: 'Asia/Tokyo' }).expect(200);
    const existing = (await doses('2026-01-10', 'Asia/Tokyo')).body.data.find((d: { medicationName: string }) => d.medicationName === 'Thyroxine');
    expect(existing).toMatchObject({ scheduledFor: '2026-01-10T08:00:00.000Z', timezone: 'Europe/London' });
    await prescribe('Gabapentin', '2026-01-05');
    const fresh = (await doses('2026-01-10', 'Asia/Tokyo')).body.data.find((d: { medicationName: string }) => d.medicationName === 'Gabapentin');
    expect(fresh).toMatchObject({ scheduledFor: '2026-01-09T23:00:00.000Z', timezone: 'Asia/Tokyo' }); // 08:00 JST
    const schedules = await prisma.medicationSchedule.findMany({ where: { petId }, select: { timezone: true } });
    expect(new Set(schedules.map((s) => s.timezone))).toEqual(new Set(['Europe/London', 'Asia/Tokyo']));
  });

  it('refuses a log at a time that is not a scheduled dose (e.g. the viewer’s local 08:00)', async () => {
    const d = (await doses('2026-01-10', 'Europe/London')).body.data.find((x: { medicationName: string }) => x.medicationName === 'Thyroxine');
    const wrong = await http().post(`/api/v1/medication-schedules/${d.scheduleId}/logs`).set(auth(owner)).send({ scheduledFor: '2026-01-10T03:00:00.000Z', status: 'GIVEN' }).expect(422);
    expect(wrong.body.error.code).toBe('INVALID_DOSE_TIME');
  });
});

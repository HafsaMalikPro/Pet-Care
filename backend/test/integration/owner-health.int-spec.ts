import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, grantPlan, registerUser, TestUser } from '../utils';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pathOf = (url: string) => new URL(url).pathname;

describe('Pet owner platform', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let stranger: TestUser;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    stranger = await registerUser(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  describe('pets', () => {
    it('creates pets with species validation and computes the life stage', async () => {
      const res = await http().post('/api/v1/pets').set(auth(owner)).send({ name: 'Mochi', speciesCode: 'CAT', estimatedAgeMonths: 30, weightKg: 4.1, microchipNumber: `CHIP${Date.now()}` }).expect(201);
      expect(res.body.data.lifeStage.label).toBe('Young adult');
      expect(res.body.data.lifeStage.source).toMatch(/AAHA/);
      expect(res.body.data.identifiers[0].type).toBe('MICROCHIP');
      await http().post('/api/v1/pets').set(auth(owner)).send({ name: 'Bad', speciesCode: 'DRAGON' }).expect(422);
      await http().post('/api/v1/pets').set(auth(owner)).send({ name: 'Future', speciesCode: 'DOG', dateOfBirth: '2999-01-01' }).expect(422);
    });

    it('enforces the FREE tier pet limit (2 active pets) without blocking records', async () => {
      const u = await registerUser(app);
      await grantPlan(prisma, { userId: u.id }, 'FREE');
      await createPet(app, u, 'One');
      await createPet(app, u, 'Two');
      const third = await http().post('/api/v1/pets').set(auth(u)).send({ name: 'Three', speciesCode: 'DOG' }).expect(402);
      expect(third.body.error.code).toBe('PLAN_LIMIT_PETS');
    });

    it('never exposes a pet to unrelated users (404, not 403)', async () => {
      const pet = await createPet(app, owner, 'Private');
      await http().get(`/api/v1/pets/${pet.id}`).set(auth(stranger)).expect(404);
      await http().get(`/api/v1/pets/${pet.id}/timeline`).set(auth(stranger)).expect(404);
      await http().patch(`/api/v1/pets/${pet.id}`).set(auth(stranger)).send({ name: 'Hacked' }).expect(404);
      const list = await http().get('/api/v1/pets').set(auth(stranger)).expect(200);
      expect(list.body.data.find((p: { id: string }) => p.id === pet.id)).toBeUndefined();
    });

    it('archiving keeps medical history', async () => {
      const pet = await createPet(app, owner, 'Archie');
      await http().post(`/api/v1/pets/${pet.id}/medical-records`).set(auth(owner)).send({ recordType: 'NOTE', title: 'Limping', occurredAt: new Date().toISOString() }).expect(201);
      await http().delete(`/api/v1/pets/${pet.id}`).set(auth(owner)).expect(200);
      expect(await prisma.medicalRecord.count({ where: { petId: pet.id } })).toBe(1);
      const archived = await http().get('/api/v1/pets?status=ARCHIVED').set(auth(owner)).expect(200);
      expect(archived.body.data.some((p: { id: string }) => p.id === pet.id)).toBe(true);
    });
  });

  describe('medical records', () => {
    it('versions owner edits and lists them on the timeline as owner-entered', async () => {
      const pet = await createPet(app, owner, 'Timeline');
      const rec = await http().post(`/api/v1/pets/${pet.id}/medical-records`).set(auth(owner)).send({ recordType: 'PROCEDURE', title: 'Dental cleaning', summary: 'Cleaned', occurredAt: '2026-01-05T10:00:00Z', clinicName: 'Old Vet' }).expect(201);
      const upd = await http().patch(`/api/v1/medical-records/${rec.body.data.id}`).set(auth(owner)).send({ summary: 'Cleaned and polished', changeReason: 'Typo' }).expect(200);
      expect(upd.body.data.version).toBe(2);
      expect(upd.body.data.versions).toHaveLength(2);
      const tl = await http().get(`/api/v1/pets/${pet.id}/timeline`).set(auth(owner)).expect(200);
      const entry = tl.body.data.find((e: { id: string }) => e.id === rec.body.data.id);
      expect(entry.verificationStatus).toBe('OWNER_REPORTED');
      expect(entry.edited).toBe(true);
    });
  });

  describe('documents', () => {
    async function uploadDoc(petId: string, body: Buffer, declared = { mimeType: 'application/pdf', checksum: sha(body) }) {
      const init = await http().post(`/api/v1/pets/${petId}/documents`).set(auth(owner)).send({ title: 'Blood panel', category: 'LAB_REPORT', fileName: 'panel.pdf', mimeType: declared.mimeType, sizeBytes: body.length, checksumSha256: declared.checksum }).expect(201);
      await http().put(pathOf(init.body.data.upload.url)).set('Content-Type', declared.mimeType).send(body).expect(200);
      const done = await http().post(`/api/v1/documents/${init.body.data.document.id}/versions/1/complete`).set(auth(owner)).send({}).expect(200);
      return { id: init.body.data.document.id as string, status: done.body.data };
    }

    it('verifies checksum + MIME and serves the file via a signed URL only to authorized users', async () => {
      const pet = await createPet(app, owner, 'Docs');
      const ok = await uploadDoc(pet.id, PDF);
      expect(ok.status.uploadStatus).toBe('AVAILABLE');
      expect(ok.status.scanStatus).toBe('SKIPPED');
      const dl = await http().get(`/api/v1/documents/${ok.id}/download`).set(auth(owner)).expect(200);
      const file = await http().get(pathOf(dl.body.data.url)).expect(200);
      expect(sha(Buffer.from(file.body))).toBe(sha(PDF));
      await http().get(`/api/v1/documents/${ok.id}/download`).set(auth(stranger)).expect(404);
      // tampered token
      await http().get(`${pathOf(dl.body.data.url)}x`).expect(403);
    });

    it('rejects corrupted uploads and disguised file types', async () => {
      const pet = await createPet(app, owner, 'Bad docs');
      const corrupted = await uploadDoc(pet.id, PDF, { mimeType: 'application/pdf', checksum: sha(Buffer.from('other')) });
      expect(corrupted.status.uploadStatus).toBe('REJECTED');
      expect(corrupted.status.rejectReason).toMatch(/Checksum/);
      const exe = Buffer.from('MZ\x90\x00 pretend executable pretend executable');
      const disguised = await uploadDoc(pet.id, exe, { mimeType: 'application/pdf', checksum: sha(exe) });
      expect(disguised.status.uploadStatus).toBe('REJECTED');
      const list = await http().get(`/api/v1/pets/${pet.id}/documents`).set(auth(owner)).expect(200);
      expect(list.body.data).toHaveLength(0);
    });

    it('keeps version history when a new version is uploaded', async () => {
      const pet = await createPet(app, owner, 'Versions');
      const first = await uploadDoc(pet.id, PDF);
      const v2body = Buffer.concat([PDF, Buffer.from('% revised\n')]);
      const v2 = await http().post(`/api/v1/documents/${first.id}/versions`).set(auth(owner)).send({ fileName: 'panel-v2.pdf', mimeType: 'application/pdf', sizeBytes: v2body.length, checksumSha256: sha(v2body) }).expect(201);
      await http().put(pathOf(v2.body.data.upload.url)).set('Content-Type', 'application/pdf').send(v2body).expect(200);
      await http().post(`/api/v1/documents/${first.id}/versions/2/complete`).set(auth(owner)).send({}).expect(200);
      const doc = await http().get(`/api/v1/documents/${first.id}`).set(auth(owner)).expect(200);
      expect(doc.body.data.currentVersion).toBe(2);
      expect(doc.body.data.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      expect(doc.body.data.versions[0].storageKey).toBeUndefined();
    });
  });

  describe('medication tracking & reminder synchronization', () => {
    const start = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const item = { medicationName: 'Amoxicillin', strength: '250 mg', dosage: '1 tablet', route: 'Oral', frequency: 'Twice daily', timesOfDay: ['08:00', '20:00'], startDate: start, durationDays: 7 };
    const active = (scheduleIds: string[]) => prisma.reminder.findMany({ where: { sourceType: 'MEDICATION', sourceId: { in: scheduleIds }, status: 'SCHEDULED' } });

    it('creates schedules and dose reminders; a change replaces them without duplicates; discontinuation stops them', async () => {
      const pet = await createPet(app, owner, 'Meds');
      const rx = await http().post(`/api/v1/pets/${pet.id}/medications`).set(auth(owner)).send({ items: [item], prescriberName: 'Dr Who' }).expect(201);
      const s1 = rx.body.data.items[0].schedules[0].id as string;
      const first = await active([s1]);
      expect(first.length).toBeGreaterThanOrEqual(2);
      expect(new Set(first.map((r) => r.dedupeKey)).size).toBe(first.length);

      const upd = await http().patch(`/api/v1/prescriptions/${rx.body.data.id}`).set(auth(owner)).send({ items: [{ ...item, timesOfDay: ['09:00'] }], reason: 'Vet reduced frequency' }).expect(200);
      const newSchedule = upd.body.data.items.find((i: { schedules: { status: string }[] }) => i.schedules[0].status === 'ACTIVE').schedules[0].id;
      expect(await active([s1])).toHaveLength(0);
      const second = await active([newSchedule]);
      expect(second.every((r) => new Date(r.scheduledFor).toISOString().endsWith('09:00:00.000Z'))).toBe(true);
      expect((await prisma.medicationSchedule.findUniqueOrThrow({ where: { id: s1 } })).status).toBe('SUPERSEDED');

      await http().post(`/api/v1/prescriptions/${rx.body.data.id}/discontinue`).set(auth(owner)).send({ reason: 'Finished early' }).expect(200);
      expect(await active([newSchedule])).toHaveLength(0);
      const changes = await prisma.medicationChange.findMany({ where: { prescriptionId: rx.body.data.id }, orderBy: { createdAt: 'asc' } });
      expect(changes.map((c) => c.changeType)).toEqual(['CREATED', 'UPDATED', 'DISCONTINUED']);
    });

    it('logs doses idempotently with an auditable status and rejects non-scheduled times', async () => {
      const pet = await createPet(app, owner, 'Doses');
      const today = new Date().toISOString().slice(0, 10);
      const rx = await http().post(`/api/v1/pets/${pet.id}/medications`).set(auth(owner)).send({ items: [{ ...item, startDate: today, timesOfDay: ['00:05'] }] }).expect(201);
      const scheduleId = rx.body.data.items[0].schedules[0].id;
      const doses = await http().get(`/api/v1/medications/doses?date=${today}&timezone=UTC&petId=${pet.id}`).set(auth(owner)).expect(200);
      expect(doses.body.data).toHaveLength(1);
      const at = doses.body.data[0].scheduledFor;
      await http().post(`/api/v1/medication-schedules/${scheduleId}/logs`).set(auth(owner)).send({ scheduledFor: at, status: 'GIVEN' }).expect(201);
      await http().post(`/api/v1/medication-schedules/${scheduleId}/logs`).set(auth(owner)).send({ scheduledFor: at, status: 'MISSED', sideEffects: 'Vomited' }).expect(201);
      const logs = await prisma.medicationLog.findMany({ where: { scheduleId } });
      expect(logs).toHaveLength(1);
      expect(logs[0].status).toBe('MISSED');
      await http().post(`/api/v1/medication-schedules/${scheduleId}/logs`).set(auth(owner)).send({ scheduledFor: `${today}T03:17:00.000Z`, status: 'GIVEN' }).expect(422);
      await http().post(`/api/v1/medication-schedules/${scheduleId}/logs`).set(auth(stranger)).send({ scheduledFor: at, status: 'GIVEN' }).expect(404);
    });
  });

  describe('vaccinations', () => {
    it('schedules due reminders, re-derives them when the due date changes and supersedes older records', async () => {
      const pet = await createPet(app, owner, 'Vax');
      const vaccine = (await prisma.vaccineCatalog.findFirstOrThrow({ where: { name: 'Rabies' } })).id;
      const due1 = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
      const v = await http().post(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(owner)).send({ vaccineId: vaccine, administeredAt: '2025-12-01', nextDueAt: due1 }).expect(201);
      const before = await prisma.reminder.findMany({ where: { sourceId: v.body.data.id, status: 'SCHEDULED' } });
      expect(before.map((r) => r.kind).sort()).toEqual(['vaccination.due_soon', 'vaccination.due_today', 'vaccination.overdue']);

      const due2 = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
      await http().patch(`/api/v1/vaccinations/${v.body.data.id}`).set(auth(owner)).send({ nextDueAt: due2 }).expect(200);
      const after = await prisma.reminder.findMany({ where: { sourceId: v.body.data.id, status: 'SCHEDULED' } });
      expect(after).toHaveLength(3);
      expect(after.find((r) => r.kind === 'vaccination.due_today')!.scheduledFor.toISOString().slice(0, 10)).toBe(due2);
      expect(await prisma.reminder.count({ where: { sourceId: v.body.data.id, status: 'CANCELLED' } })).toBe(3);

      await http().post(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(owner)).send({ vaccineId: vaccine, administeredAt: new Date().toISOString().slice(0, 10), nextDueAt: due2 }).expect(201);
      expect(await prisma.reminder.count({ where: { sourceId: v.body.data.id, status: 'SCHEDULED' } })).toBe(0);
      await http().patch(`/api/v1/vaccinations/${v.body.data.id}`).set(auth(owner)).send({ nextDueAt: '2025-11-01' }).expect(422);
    });

    it('generates a downloadable PDF certificate', async () => {
      const pet = await createPet(app, owner, 'Cert');
      await http().post(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(owner)).send({ vaccineName: 'Leptospira', administeredAt: '2026-01-10' }).expect(201);
      const res = await http().get(`/api/v1/pets/${pet.id}/vaccinations/certificate`).set(auth(owner)).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });
  });

  describe('lifestyle', () => {
    it('logs weight (updating the profile weight), activity with daily goals, and grooming with due reminders', async () => {
      const pet = await createPet(app, owner, 'Fit');
      await http().patch(`/api/v1/pets/${pet.id}`).set(auth(owner)).send({ dailyActivityGoalMin: 60 }).expect(200);
      await http().post(`/api/v1/pets/${pet.id}/weight`).set(auth(owner)).send({ weightKg: 20.5, measuredAt: new Date().toISOString() }).expect(201);
      expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).weightKg?.toNumber()).toBe(20.5);
      await http().post(`/api/v1/pets/${pet.id}/activity`).set(auth(owner)).send({ type: 'WALK', startedAt: new Date().toISOString(), durationMinutes: 75, distanceKm: 4.2 }).expect(201);
      const sum = await http().get(`/api/v1/pets/${pet.id}/activity/summary?days=7&timezone=UTC`).set(auth(owner)).expect(200);
      expect(sum.body.data.days.at(-1)).toMatchObject({ minutes: 75, goalMet: true });
      const g = await http().post(`/api/v1/pets/${pet.id}/grooming`).set(auth(owner)).send({ type: 'NAIL_TRIM', performedAt: new Date().toISOString(), nextDueAt: new Date(Date.now() + 30 * 86_400_000).toISOString() }).expect(201);
      expect(await prisma.reminder.count({ where: { sourceType: 'GROOMING', sourceId: g.body.data.id, status: 'SCHEDULED' } })).toBe(1);
      await http().post(`/api/v1/pets/${pet.id}/weight`).set(auth(owner)).send({ weightKg: 20, measuredAt: '2999-01-01T00:00:00Z' }).expect(422);
    });
  });
});

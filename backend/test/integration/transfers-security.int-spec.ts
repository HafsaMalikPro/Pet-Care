import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { addDaysIso } from '../../src/common/utils/time';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { AssistantLlm, LlmResult, LlmTurn } from '../../src/modules/assistant/assistant-llm';
import { auth, createClinic, createPet, createTestApp, grantPlan, lastEmailTo, registerUser, TestClinic, TestUser, uniqueEmail } from '../utils';

class FakeLlm extends AssistantLlm {
  enabled = true;
  last: { system: string; messages: LlmTurn[] } | null = null;
  async complete(system: string, messages: LlmTurn[]): Promise<LlmResult> { this.last = { system, messages }; return { text: 'See the library article. Please consult your veterinarian.', refused: false }; }
}

describe('Ownership transfer, password policy & grounded assistant', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let from: TestUser;
  let to: TestUser;
  let clinic: TestClinic;
  const llm = new FakeLlm();
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp((b) => b.overrideProvider(AssistantLlm).useValue(llm)));
    from = await registerUser(app, { prefix: 'breeder' });
    await grantPlan(prisma, { userId: from.id }, 'PREMIUM');
    to = await registerUser(app, { prefix: 'adopter' });
    clinic = await createClinic(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const tokenFrom = (text: string) => decodeURIComponent(/token=([^\s&]+)/.exec(text)![1]);

  describe('password policy', () => {
    const reg = (password: string, email = uniqueEmail(), firstName = 'Robin') => http().post('/api/v1/auth/register').send({ email, password, firstName, lastName: 'Nguyen', acceptTerms: true });
    it('rejects common and personal passwords, accepts strong ones', async () => {
      expect((await reg('Password12345').expect(422)).body.error.code).toBe('PASSWORD_TOO_COMMON');
      expect((await reg('Qwertyuiop123').expect(422)).body.error.code).toBe('PASSWORD_TOO_COMMON');
      expect((await reg('Aaaaaaaaaa11').expect(422)).body.error.code).toBe('PASSWORD_TOO_SIMPLE');
      expect((await reg('Robin-Garden42', uniqueEmail(), 'Robin').expect(422)).body.error.code).toBe('PASSWORD_PERSONAL');
      await reg('Copper-Lantern-Fig7').expect(202);
    });
    it('applies the policy to password changes', async () => {
      const u = await registerUser(app);
      await http().post('/api/v1/auth/change-password').set(auth(u)).send({ currentPassword: u.password, newPassword: 'Welcome12345' }).expect(422);
    });
  });

  describe('pet ownership transfer', () => {
    it('blocks transfers while appointments are upcoming, and only the primary owner can start one', async () => {
      const pet = await createPet(app, from, 'Busy');
      const day = addDaysIso(new Date().toISOString().slice(0, 10), 2);
      const slots = (await http().get(`/api/v1/clinics/${clinic.clinicId}/availability`).query({ branchId: clinic.branchId, serviceId: clinic.serviceId, from: day, days: 1 }).expect(200)).body.data.days[0].slots;
      await http().post('/api/v1/appointments').set(auth(from)).set('Idempotency-Key', randomUUID()).send({ petId: pet.id, clinicId: clinic.clinicId, branchId: clinic.branchId, serviceId: clinic.serviceId, startAt: slots[0].startAt, reason: 'Check-up' }).expect(201);
      const r = await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(from)).send({ email: to.email }).expect(409);
      expect(r.body.error.code).toBe('UPCOMING_APPOINTMENTS');
      await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(to)).send({ email: to.email }).expect(404);
    });

    it('moves the pet and its history to the recipient and ends all previous access', async () => {
      const pet = await createPet(app, from, 'Biscuit');
      await http().post(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(from)).send({ vaccineName: 'Rabies', administeredAt: '2026-01-05', nextDueAt: '2027-01-05' }).expect(201);
      // a caregiver and a clinic consent exist before the transfer
      const sitter = await registerUser(app);
      const hh = (await http().get('/api/v1/households').set(auth(from)).expect(200)).body.data[0].id;
      await prisma.householdMember.create({ data: { householdId: hh, userId: sitter.id, role: 'PET_SITTER' } });
      await prisma.petAccessPermission.create({ data: { petId: pet.id, userId: sitter.id, permissions: ['VIEW_PET_PROFILE'], grantedById: from.id } });
      await prisma.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: clinic.clinicId, scope: 'FULL', grantedById: from.id } });
      await http().get(`/api/v1/pets/${pet.id}`).set(auth(sitter)).expect(200);

      await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(from)).send({ email: from.email }).expect(422);
      const t = (await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(from)).send({ email: to.email, message: 'He loves long walks' }).expect(201)).body.data;
      expect(t.tokenHash).toBeUndefined();
      await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(from)).send({ email: to.email }).expect(409);
      const token = tokenFrom((await lastEmailTo(to.email))!.text);
      expect((await http().get('/api/v1/pet-transfers/preview').query({ token }).expect(200)).body.data.pet.name).toBe('Biscuit');
      expect((await http().get('/api/v1/pet-transfers/incoming').set(auth(to)).expect(200)).body.data.map((x: { id: string }) => x.id)).toContain(t.id);
      // someone else can't accept
      const stranger = await registerUser(app);
      await http().post('/api/v1/pet-transfers/accept').set(auth(stranger)).send({ token }).expect(403);
      await http().post(`/api/v1/pet-transfers/${t.id}/accept`).set(auth(stranger)).expect(404);

      await http().post('/api/v1/pet-transfers/accept').set(auth(to)).send({ token }).expect(200);
      await http().post('/api/v1/pet-transfers/accept').set(auth(to)).send({ token }).expect(400);

      const mine = (await http().get(`/api/v1/pets/${pet.id}`).set(auth(to)).expect(200)).body.data;
      expect(mine.access.isOwner).toBe(true);
      const vacs = (await http().get(`/api/v1/pets/${pet.id}/vaccinations`).set(auth(to)).expect(200)).body.data;
      expect(vacs.some((v: { vaccineName: string }) => v.vaccineName === 'Rabies')).toBe(true);
      await http().get(`/api/v1/pets/${pet.id}`).set(auth(from)).expect(404);
      await http().get(`/api/v1/pets/${pet.id}`).set(auth(sitter)).expect(404);
      expect((await prisma.medicalRecordAccess.findFirst({ where: { petId: pet.id, clinicId: clinic.clinicId } }))!.revokedAt).not.toBeNull();
      expect(await prisma.notification.count({ where: { userId: from.id, title: { contains: 'new owner' } } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { entityId: pet.id, action: 'pet.transfer_accept' } })).toBe(1);
    });

    it('lets the sender cancel and the recipient decline', async () => {
      const a = await createPet(app, from, 'Pip');
      const t1 = (await http().post(`/api/v1/pets/${a.id}/transfers`).set(auth(from)).send({ email: to.email }).expect(201)).body.data;
      await http().delete(`/api/v1/pet-transfers/${t1.id}`).set(auth(to)).expect(404);
      await http().delete(`/api/v1/pet-transfers/${t1.id}`).set(auth(from)).expect(200);
      await http().post(`/api/v1/pet-transfers/${t1.id}/accept`).set(auth(to)).expect(400);
      const t2 = (await http().post(`/api/v1/pets/${a.id}/transfers`).set(auth(from)).send({ email: to.email, keepClinicAccess: true }).expect(201)).body.data;
      await http().post(`/api/v1/pet-transfers/${t2.id}/decline`).set(auth(to)).expect(200);
      await http().get(`/api/v1/pets/${a.id}`).set(auth(from)).expect(200);
      expect((await http().get(`/api/v1/pets/${a.id}/transfers`).set(auth(from)).expect(200)).body.data.map((x: { status: string }) => x.status)).toEqual(['DECLINED', 'CANCELLED']);
    });

    it('enforces the recipient’s plan pet limit', async () => {
      const full = await registerUser(app);
      await grantPlan(prisma, { userId: full.id }, 'FREE');
      await createPet(app, full, 'One');
      await createPet(app, full, 'Two');
      const p = await createPet(app, from, 'Extra');
      const t = (await http().post(`/api/v1/pets/${p.id}/transfers`).set(auth(from)).send({ email: full.email }).expect(201)).body.data;
      expect((await http().post(`/api/v1/pet-transfers/${t.id}/accept`).set(auth(full)).expect(402)).body.error.code).toBe('PLAN_LIMIT_PETS');
    });
  });

  describe('assistant grounding', () => {
    it('passes relevant published library articles to the model and returns them as sources', async () => {
      expect(await prisma.contentArticle.count({ where: { slug: 'core-vaccines-dogs-and-cats', status: 'PUBLISHED' } })).toBe(1);
      const word = `zq${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 8)}`;
      await prisma.contentArticle.create({ data: { type: 'LIBRARY', slug: `${word}-guide`, title: `Caring for ${word} coats`, excerpt: `How to look after ${word} coats.`, body: `Brush ${word} coats weekly.`, status: 'PUBLISHED', publishedAt: new Date(), authorId: to.id, source: 'Test source guideline' } });
      await prisma.contentArticle.create({ data: { type: 'LIBRARY', slug: `${word}-draft`, title: `Draft about ${word}`, excerpt: 'Unpublished', body: `${word}`, status: 'DRAFT', authorId: to.id, source: 'x' } });
      const r = (await http().post('/api/v1/assistant/chat').set(auth(to)).send({ message: `How should I groom ${word} coats?` }).expect(200)).body.data;
      expect(llm.last!.system).toMatch(new RegExp(`<reference_articles>[\\s\\S]*Caring for ${word} coats`));
      expect(llm.last!.system).not.toMatch(`Draft about ${word}`);
      expect(r.sources[0]).toMatchObject({ title: `Caring for ${word} coats`, path: `/library/${word}-guide`, source: 'Test source guideline' });
      const none = (await http().post('/api/v1/assistant/chat').set(auth(to)).send({ message: 'Hi there' }).expect(200)).body.data;
      expect(none.sources).toEqual([]);
    });

    it('ranks the most relevant article first however many articles share a common word (regression)', async () => {
      // Retrieval used to fetch any 25 loosely matching articles before scoring, so with a larger library the
      // relevant one could be dropped. 30 decoys share "groom" and "coats"; only the target names the breed.
      const tag = `zr${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 8)}`;
      await prisma.contentArticle.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ type: 'LIBRARY' as const, slug: `${tag}-decoy-${i}`, title: `How to groom coats, part ${i}`, excerpt: 'Grooming coats at home.', body: 'Groom coats weekly.', status: 'PUBLISHED' as const, publishedAt: new Date(Date.now() + 60_000), authorId: to.id, source: 'Test source' })) });
      await prisma.contentArticle.create({ data: { type: 'LIBRARY', slug: `${tag}-guide`, title: `Caring for ${tag} coats`, excerpt: `How to groom ${tag} coats.`, body: `Brush ${tag} coats weekly.`, status: 'PUBLISHED', publishedAt: new Date(Date.now() - 86_400_000), authorId: to.id, source: 'Breed guideline' } });
      const r = (await http().post('/api/v1/assistant/chat').set(auth(to)).send({ message: `How should I groom ${tag} coats?` }).expect(200)).body.data;
      expect(r.sources[0]).toMatchObject({ title: `Caring for ${tag} coats`, path: `/library/${tag}-guide` });
      expect(r.sources.length).toBeLessThanOrEqual(3);
    });
  });
});

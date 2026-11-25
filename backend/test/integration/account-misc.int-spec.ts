import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, lastEmailTo, makePlatformAdmin, registerUser, TestUser } from '../utils';

/** Notifications and push, households, transfers, messaging lists, assistant, account security extras, support, catalogs, health, admin lists. */
describe('Account, communication and platform routes', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let admin: TestUser;
  const http = () => request(app.getHttpServer());
  const tokenFrom = (text: string) => decodeURIComponent(/token=([^\s&]+)/.exec(text)![1]);

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    owner = await registerUser(app);
    await grantPlan(prisma, { userId: owner.id }, 'PREMIUM');
    admin = await registerUser(app, { prefix: 'admin' });
    await makePlatformAdmin(prisma, admin.id);
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('notifications', () => {
    it('counts unread, marks one and then all as read, never touching another user\'s', async () => {
      const mk = (userId: string) => prisma.notification.create({ data: { userId, category: 'SYSTEM', title: 'Hello', body: 'Body', dedupeKey: `t:${randomUUID()}` } });
      const [a] = await Promise.all([mk(owner.id), mk(owner.id), mk(owner.id)]);
      const other = await registerUser(app);
      const theirs = await mk(other.id);
      expect((await http().get('/api/v1/notifications/unread-count').set(auth(owner)).expect(200)).body.data.unread).toBe(3);
      await http().post(`/api/v1/notifications/${a.id}/read`).set(auth(owner)).expect(200);
      expect((await http().get('/api/v1/notifications/unread-count').set(auth(owner)).expect(200)).body.data.unread).toBe(2);
      await http().post(`/api/v1/notifications/${theirs.id}/read`).set(auth(owner)).expect(404);
      expect((await http().post('/api/v1/notifications/read-all').set(auth(owner)).expect(200)).body.data.updated).toBe(2);
      expect((await http().get('/api/v1/notifications/unread-count').set(auth(owner)).expect(200)).body.data.unread).toBe(0);
      expect((await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
    });

    it('reads and saves channel preferences and quiet hours', async () => {
      const before = (await http().get('/api/v1/notification-preferences').set(auth(owner)).expect(200)).body.data;
      expect(before.preferences.find((p: { category: string }) => p.category === 'APPOINTMENT')).toMatchObject({ inApp: true, email: true });
      expect(before.channels).toEqual({ push: false, sms: false });
      const incomplete = await http().put('/api/v1/notification-preferences').set(auth(owner)).send({ preferences: [], quietHoursStart: '22:00' }).expect(422);
      expect(incomplete.body.error.code).toBe('QUIET_HOURS_INCOMPLETE');
      const saved = await http().put('/api/v1/notification-preferences').set(auth(owner)).send({ preferences: [{ category: 'APPOINTMENT', inApp: true, email: false, push: false, sms: false, leadTimeMinutes: 120 }], quietHoursStart: '22:00', quietHoursEnd: '07:00' }).expect(200);
      expect(saved.body.data).toMatchObject({ quietHoursStart: '22:00', quietHoursEnd: '07:00' });
      expect(saved.body.data.preferences.find((p: { category: string }) => p.category === 'APPOINTMENT')).toMatchObject({ email: false, leadTimeMinutes: 120 });
    });

    it('reports push availability, and accepts subscriptions only from real browser push services', async () => {
      const key = await http().get('/api/v1/push/public-key').set(auth(owner)).expect(200);
      expect(key.body.data).toEqual({ enabled: false, publicKey: null });
      const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: 'BPk-test-key', auth: 'auth-secret' };
      await http().post('/api/v1/push-subscriptions').set(auth(owner)).send(sub).expect(201);
      expect(await prisma.pushSubscription.count({ where: { userId: owner.id, endpoint: sub.endpoint } })).toBe(1);
      for (const endpoint of ['http://169.254.169.254/latest/meta-data', 'https://localhost:6379/x', 'https://fcm.googleapis.com.attacker.example/x']) {
        const r = await http().post('/api/v1/push-subscriptions').set(auth(owner)).send({ ...sub, endpoint }).expect(422);
        expect(r.body.error.code).toBe('INVALID_PUSH_ENDPOINT');
      }
      // removal is scoped to the caller
      const other = await registerUser(app);
      await http().delete('/api/v1/push-subscriptions').query({ endpoint: sub.endpoint }).set(auth(other)).expect(200);
      expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(1);
      await http().delete('/api/v1/push-subscriptions').query({ endpoint: sub.endpoint }).set(auth(owner)).expect(200);
      expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
    });
  });

  describe('households and transfers', () => {
    it('creates and renames a household; only an owner may rename it', async () => {
      const h = (await http().post('/api/v1/households').set(auth(owner)).send({ name: 'Beach house' }).expect(201)).body.data;
      const renamed = await http().patch(`/api/v1/households/${h.id}`).set(auth(owner)).send({ name: 'Lake house' }).expect(200);
      expect(renamed.body.data.name).toBe('Lake house');
      const stranger = await registerUser(app);
      expect([403, 404]).toContain((await http().patch(`/api/v1/households/${h.id}`).set(auth(stranger)).send({ name: 'Mine now' })).status);
      expect((await prisma.household.findUniqueOrThrow({ where: { id: h.id } })).name).toBe('Lake house');
    });

    it('revokes a pending invitation so it can no longer be accepted, and shows household activity', async () => {
      const [hh] = (await http().get('/api/v1/households').set(auth(owner)).expect(200)).body.data as { id: string }[];
      const pet = await createPet(app, owner, 'Activity');
      const invitee = await registerUser(app);
      const inv = (await http().post(`/api/v1/households/${hh.id}/invitations`).set(auth(owner)).send({ email: invitee.email, role: 'CAREGIVER', petIds: [pet.id], permissions: ['VIEW_PET_PROFILE'] }).expect(201)).body.data;
      const token = tokenFrom((await lastEmailTo(invitee.email))!.text);
      await http().delete(`/api/v1/household-invitations/${inv.id}`).set(auth(owner)).expect(200);
      const late = await http().post('/api/v1/invitations/accept').set(auth(invitee)).send({ token });
      expect(late.status).toBeGreaterThanOrEqual(400);
      expect(await prisma.householdMember.count({ where: { householdId: hh.id, userId: invitee.id } })).toBe(0);
      await http().post(`/api/v1/pets/${pet.id}/activity`).set(auth(owner)).send({ type: 'WALK', startedAt: new Date(Date.now() - 3_600_000).toISOString(), durationMinutes: 20 }).expect(201);
      const act = await http().get(`/api/v1/households/${hh.id}/activity`).set(auth(owner)).expect(200);
      expect(JSON.stringify(act.body.data)).toContain('Activity');
      expect([403, 404]).toContain((await http().get(`/api/v1/households/${hh.id}/activity`).set(auth(invitee))).status);
    });

    it('lists and removes care assignments for a household member', async () => {
      const [hh] = (await http().get('/api/v1/households').set(auth(owner)).expect(200)).body.data as { id: string }[];
      const pet = await createPet(app, owner, 'Assigned');
      const sitter = await registerUser(app);
      await http().post(`/api/v1/households/${hh.id}/invitations`).set(auth(owner)).send({ email: sitter.email, role: 'CAREGIVER', petIds: [pet.id], permissions: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS'] }).expect(201);
      await http().post('/api/v1/invitations/accept').set(auth(sitter)).send({ token: tokenFrom((await lastEmailTo(sitter.email))!.text) }).expect(200);
      const a = (await http().post(`/api/v1/pets/${pet.id}/care-assignments`).set(auth(owner)).send({ userId: sitter.id, taskType: 'WALKING', schedule: 'Mornings' }).expect(201)).body.data;
      const list = await http().get(`/api/v1/pets/${pet.id}/care-assignments`).set(auth(sitter)).expect(200);
      expect(list.body.data.some((x: { id: string }) => x.id === a.id)).toBe(true);
      expect([403, 404]).toContain((await http().delete(`/api/v1/care-assignments/${a.id}`).set(auth(sitter))).status);
      await http().delete(`/api/v1/care-assignments/${a.id}`).set(auth(owner)).expect(200);
      expect((await http().get(`/api/v1/pets/${pet.id}/care-assignments`).set(auth(owner)).expect(200)).body.data.some((x: { id: string }) => x.id === a.id)).toBe(false);
    });

    it('lets the recipient decline a transfer by token; the pet stays with the sender', async () => {
      const pet = await createPet(app, owner, 'Staying');
      const recipient = await registerUser(app);
      await http().post(`/api/v1/pets/${pet.id}/transfers`).set(auth(owner)).send({ email: recipient.email }).expect(201);
      const token = tokenFrom((await lastEmailTo(recipient.email))!.text);
      await http().post('/api/v1/pet-transfers/decline').set(auth(recipient)).send({ token }).expect(200);
      const t = await prisma.petTransfer.findFirstOrThrow({ where: { petId: pet.id } });
      expect(t.status).toBe('DECLINED');
      expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).primaryOwnerId).toBe(owner.id);
      expect((await http().post('/api/v1/pet-transfers/accept').set(auth(recipient)).send({ token })).status).toBeGreaterThanOrEqual(400);
      expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } })).primaryOwnerId).toBe(owner.id);
    });
  });

  describe('messaging and assistant', () => {
    it('lists the owner\'s conversations only', async () => {
      const clinic = await createClinic(app);
      const pet = await createPet(app, owner, 'Chatty');
      await http().post(`/api/v1/pets/${pet.id}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'BASIC' }).expect(201);
      const c = (await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, subject: 'Question', body: 'Is he due a booster?' }).expect(201)).body.data;
      const mine = await http().get('/api/v1/conversations').set(auth(owner)).expect(200);
      expect(mine.body.data.some((x: { id: string }) => x.id === c.id)).toBe(true);
      const other = await registerUser(app);
      expect((await http().get('/api/v1/conversations').set(auth(other)).expect(200)).body.data).toHaveLength(0);
      const inbox = await http().get('/api/v1/clinic/conversations').set(clinicHeaders(clinic)).expect(200);
      expect(inbox.body.data.some((x: { id: string }) => x.id === c.id)).toBe(true);
    });

    it('deletes all of a user\'s assistant conversations and nobody else\'s', async () => {
      const other = await registerUser(app);
      await prisma.aiConversation.createMany({ data: [{ userId: owner.id, title: 'One' }, { userId: owner.id, title: 'Two' }, { userId: other.id, title: 'Theirs' }] });
      const r = await http().delete('/api/v1/assistant/conversations').set(auth(owner)).expect(200);
      expect(r.body.data.deleted).toBeGreaterThanOrEqual(2);
      expect(await prisma.aiConversation.count({ where: { userId: owner.id } })).toBe(0);
      expect(await prisma.aiConversation.count({ where: { userId: other.id } })).toBe(1);
    });
  });

  describe('account security extras', () => {
    it('lists sign-in history, revokes another session, and exposes only configured providers', async () => {
      const second = (await http().post('/api/v1/auth/login').send({ email: owner.email, password: owner.password }).expect(200)).body.data.accessToken as string;
      await http().post('/api/v1/auth/login').send({ email: owner.email, password: 'Wrong-password-1' }).expect(401);
      const history = await http().get('/api/v1/auth/login-history').set(auth(owner)).expect(200);
      expect(history.body.data.some((e: { success: boolean }) => e.success === false)).toBe(true);
      expect(JSON.stringify(history.body.data)).not.toMatch(/passwordHash|tokenHash/);
      const sessions = (await http().get('/api/v1/auth/sessions').set(auth(owner)).expect(200)).body.data as { id: string; current: boolean }[];
      const other = sessions.filter((s) => !s.current);
      expect(other.length).toBeGreaterThan(0);
      for (const s of other) await http().delete(`/api/v1/auth/sessions/${s.id}`).set(auth(owner)).expect(200);
      await http().get('/api/v1/auth/me').set(auth({ token: second })).expect(401);
      const stranger = await registerUser(app);
      await http().delete(`/api/v1/auth/sessions/${sessions.find((s) => s.current)!.id}`).set(auth(stranger)).expect(404);
      const providers = await http().get('/api/v1/auth/providers').expect(200);
      expect(providers.body.data).toEqual(expect.objectContaining({ google: false }));
    });

    it('resends a verification email (rate limited) and does nothing for verified accounts', async () => {
      const u = await registerUser(app, { verified: false });
      // registration itself just sent one: within a minute a resend is refused
      expect((await http().post('/api/v1/auth/resend-verification').set(auth(u)).expect(429)).body.error.code).toBe('RATE_LIMITED');
      await prisma.emailVerification.updateMany({ where: { userId: u.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
      const r = await http().post('/api/v1/auth/resend-verification').set(auth(u)).expect(200);
      expect(r.body.data).toEqual({ sent: true });
      expect((await lastEmailTo(u.email))?.subject).toMatch(/verify/i);
      expect((await http().post('/api/v1/auth/resend-verification').set(auth(u)).expect(429)).body.error.code).toBe('RATE_LIMITED');
      expect((await http().post('/api/v1/auth/resend-verification').set(auth(owner)).expect(200)).body.data).toEqual({ alreadyVerified: true });
    });

    it('refuses an OAuth callback without a matching state (no account is created)', async () => {
      const res = await http().get('/api/v1/auth/google/callback').query({ code: 'x', state: 'forged' });
      expect(res.status).toBe(302);
      expect(res.headers.location).not.toMatch(/token=/);
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      expect(cookies.some((c) => c.startsWith('pc_access=') && !c.includes('Expires=Thu, 01 Jan 1970'))).toBe(false);
    });
  });

  describe('support, catalogs and health', () => {
    it('lists only the user\'s own support tickets', async () => {
      const t = (await http().post('/api/v1/support/tickets').set(auth(owner)).send({ subject: 'Cannot upload', category: 'BUG', body: 'The upload button spins forever' }).expect(201)).body.data;
      expect((await http().get('/api/v1/support/tickets').set(auth(owner)).expect(200)).body.data.some((x: { id: string }) => x.id === t.id)).toBe(true);
      const other = await registerUser(app);
      expect((await http().get('/api/v1/support/tickets').set(auth(other)).expect(200)).body.data).toHaveLength(0);
    });

    it('serves the public reference catalogs', async () => {
      const species = (await http().get('/api/v1/species').expect(200)).body.data as { code: string }[];
      expect(species.map((s) => s.code)).toEqual(expect.arrayContaining(['DOG', 'CAT']));
      const breeds = (await http().get('/api/v1/species/DOG/breeds').expect(200)).body.data as { name: string }[];
      expect(breeds.length).toBeGreaterThan(5);
      await http().get('/api/v1/species/DRAGON/breeds').expect(404);
      expect(Array.isArray((await http().get('/api/v1/medications/catalog').expect(200)).body.data)).toBe(true);
      expect(Array.isArray((await http().get('/api/v1/foods').expect(200)).body.data)).toBe(true);
      expect((await http().get('/api/v1/reference/settings').expect(200)).body.data).toBeTruthy();
    });

    it('answers liveness and readiness (database and Redis) without leaking details', async () => {
      await http().get('/api/v1/health/live').expect(200);
      const ready = await http().get('/api/v1/health/ready').expect(200);
      expect(JSON.stringify(ready.body)).not.toMatch(/password|postgresql:\/\/|redis:\/\//i);
    });
  });

  describe('platform administration lists', () => {
    it('lists and reads users, content, tiers, support, flags and reviews', async () => {
      const A = auth(admin);
      expect((await http().get(`/api/v1/admin/users/${owner.id}`).set(A).expect(200)).body.data).toMatchObject({ id: owner.id, email: owner.email });
      expect(JSON.stringify((await http().get(`/api/v1/admin/users/${owner.id}`).set(A).expect(200)).body)).not.toMatch(/passwordHash|mfaSecret/);
      const article = (await http().post('/api/v1/admin/content').set(A).send({ type: 'BLOG', slug: `admin-list-${Date.now()}`, title: 'Admin list test', excerpt: 'A short excerpt here', body: 'Body text that is long enough to pass.' }).expect(201)).body.data;
      expect((await http().get('/api/v1/admin/content').query({ type: 'BLOG' }).set(A).expect(200)).body.data.some((x: { id: string }) => x.id === article.id)).toBe(true);
      expect((await http().get(`/api/v1/admin/content/${article.id}`).set(A).expect(200)).body.data.status).toBe('DRAFT');
      // drafts are never public
      await http().get(`/api/v1/content/${article.slug}`).expect(404);
      expect(Array.isArray((await http().get('/api/v1/admin/subscriptions').set(A).expect(200)).body.data)).toBe(true);
      expect(Array.isArray((await http().get('/api/v1/admin/feature-flags').set(A).expect(200)).body.data)).toBe(true);
      const t = (await http().post('/api/v1/support/tickets').set(auth(owner)).send({ subject: 'Admin view', category: 'OTHER', body: 'Please look at this' }).expect(201)).body.data;
      expect((await http().get('/api/v1/admin/support').set(A).expect(200)).body.data.some((x: { id: string }) => x.id === t.id)).toBe(true);
      expect((await http().get(`/api/v1/admin/support/${t.id}`).set(A).expect(200)).body.data.subject).toBe('Admin view');
      expect(Array.isArray((await http().get('/api/v1/admin/reviews').set(A).expect(200)).body.data)).toBe(true);
    });

    it('moderates a reported review: hiding it removes it from the public clinic profile and resolves the reports', async () => {
      const clinic = await createClinic(app);
      const review = await prisma.review.create({ data: { authorId: owner.id, clinicId: clinic.clinicId, rating: 1, body: 'Rude and abusive words here' } });
      await http().post(`/api/v1/reviews/${review.id}/report`).set(auth(await registerUser(app))).send({ text: 'Abusive' }).expect(201);
      const reported = await http().get('/api/v1/admin/reviews').set(auth(admin)).expect(200);
      expect(reported.body.data.some((r: { id: string }) => r.id === review.id)).toBe(true);
      await http().post(`/api/v1/admin/reviews/${review.id}/moderate`).set(auth(admin)).send({ action: 'HIDE', note: 'Abusive language' }).expect(200);
      expect((await prisma.review.findUniqueOrThrow({ where: { id: review.id } })).status).toBe('HIDDEN');
      expect(await prisma.reviewReport.count({ where: { reviewId: review.id, status: 'OPEN' } })).toBe(0);
      const profile = await http().get(`/api/v1/clinics/${clinic.clinicId}`).expect(200);
      expect(JSON.stringify(profile.body)).not.toContain('Rude and abusive words here');
      expect([403]).toContain((await http().post(`/api/v1/admin/reviews/${review.id}/moderate`).set(auth(owner)).send({ action: 'PUBLISH' })).status);
    });
  });
});

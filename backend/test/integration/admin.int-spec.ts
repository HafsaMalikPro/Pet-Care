import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createTestApp, makePlatformAdmin, registerUser, stepUp, TestUser } from '../utils';

describe('Platform administration, content & support', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: TestUser;
  let user: TestUser;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    admin = await registerUser(app, { prefix: 'admin' });
    await makePlatformAdmin(prisma, admin.id, 'SUPER_ADMIN');
    admin.token = (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: admin.email, password: admin.password })).body.data.accessToken;
    user = await registerUser(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const A = () => auth(admin);

  it('requires step-up re-authentication for sensitive admin actions', async () => {
    const r = await http().put('/api/v1/admin/feature-flags/ai_assistant').set(A()).send({ enabled: true }).expect(403);
    expect(r.body.error.code).toBe('STEP_UP_REQUIRED');
    await http().post('/api/v1/auth/step-up').set(A()).send({ password: 'wrong-Password-1' }).expect(401);
    expect((await http().get('/api/v1/auth/step-up').set(A()).expect(200)).body.data.active).toBe(false);
    await stepUp(app, admin);
    expect((await http().get('/api/v1/auth/step-up').set(A()).expect(200)).body.data.active).toBe(true);
    await http().put('/api/v1/admin/feature-flags/ai_assistant').set(A()).send({ enabled: true }).expect(200);
    // step-up is per session: a new login must re-confirm
    const other = (await http().post('/api/v1/auth/login').send({ email: admin.email, password: admin.password })).body.data.accessToken;
    await http().put('/api/v1/admin/feature-flags/ai_assistant').set({ Authorization: `Bearer ${other}` }).send({ enabled: true }).expect(403);
    expect(await prisma.auditLog.count({ where: { actorId: admin.id, action: 'auth.step_up' } })).toBeGreaterThanOrEqual(1);
  });

  it('denies admin endpoints to regular users', async () => {
    for (const path of ['/api/v1/admin/analytics', '/api/v1/admin/users', '/api/v1/admin/audit-logs', '/api/v1/admin/feature-flags', '/api/v1/admin/support']) await http().get(path).set(auth(user)).expect(403);
  });

  it('shows analytics and searches users', async () => {
    const a = (await http().get('/api/v1/admin/analytics').set(A()).expect(200)).body.data;
    expect(a.totals.users).toBeGreaterThan(0);
    expect(a.period).toHaveProperty('cancellationRate');
    const res = (await http().get('/api/v1/admin/users').query({ q: user.email }).set(A()).expect(200)).body;
    expect(res.data[0]).toMatchObject({ id: user.id, status: 'ACTIVE' });
  });

  it('suspends a user, revoking sessions immediately, and audits it', async () => {
    await stepUp(app, admin);
    const victim = await registerUser(app);
    await http().get('/api/v1/auth/me').set(auth(victim)).expect(200);
    await http().post(`/api/v1/admin/users/${victim.id}/status`).set(A()).send({ status: 'SUSPENDED', reason: 'Spam reports' }).expect(200);
    await http().get('/api/v1/auth/me').set(auth(victim)).expect(401);
    await http().post('/api/v1/auth/login').send({ email: victim.email, password: victim.password }).expect(401);
    await http().post(`/api/v1/admin/users/${admin.id}/status`).set(A()).send({ status: 'SUSPENDED', reason: 'self' }).expect(409);
    await http().post(`/api/v1/admin/users/${victim.id}/status`).set(A()).send({ status: 'ACTIVE', reason: 'Appeal accepted' }).expect(200);
    await http().post('/api/v1/auth/login').send({ email: victim.email, password: victim.password }).expect(200);
    const logs = (await http().get('/api/v1/admin/audit-logs').query({ entityId: victim.id }).set(A()).expect(200)).body.data;
    expect(logs.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['admin.user_suspend', 'admin.user_reactivate']));
  });

  it('grants and revokes platform roles with safeguards', async () => {
    await stepUp(app, admin);
    const r = (await http().post(`/api/v1/admin/users/${user.id}/roles`).set(A()).send({ role: 'PLATFORM_ADMIN', grant: true }).expect(200)).body.data;
    expect(r.platformRoles).toContain('PLATFORM_ADMIN');
    const login = await http().post('/api/v1/auth/login').send({ email: user.email, password: user.password });
    // a platform admin cannot grant super admin
    await http().post(`/api/v1/admin/users/${user.id}/roles`).set({ Authorization: `Bearer ${login.body.data.accessToken}` }).send({ role: 'SUPER_ADMIN', grant: true }).expect(403);
    await http().post(`/api/v1/admin/users/${admin.id}/roles`).set(A()).send({ role: 'SUPER_ADMIN', grant: false }).expect(409);
    await http().post(`/api/v1/admin/users/${user.id}/roles`).set(A()).send({ role: 'PLATFORM_ADMIN', grant: false }).expect(200);
    await http().post(`/api/v1/admin/users/${user.id}/roles`).set(A()).send({ role: 'CLINIC_ADMIN', grant: true }).expect(422);
  });

  it('manages catalogs and plans', async () => {
    await stepUp(app, admin);
    const name = `Test Breed ${Date.now()}`;
    const b = (await http().post('/api/v1/admin/catalogs/breeds').set(A()).send({ name, speciesCode: 'DOG', source: 'FCI breed list' }).expect(201)).body.data;
    await http().post('/api/v1/admin/catalogs/breeds').set(A()).send({ name, speciesCode: 'DOG' }).expect(409);
    await http().patch(`/api/v1/admin/catalogs/breeds/${b.id}`).set(A()).send({ name, isActive: false }).expect(200);
    await http().get('/api/v1/admin/catalogs/unicorns').set(A()).expect(404);
    const plans = (await http().get('/api/v1/admin/plans').set(A()).expect(200)).body.data;
    const free = plans.find((p: { code: string }) => p.code === 'FREE');
    // Payments are out of scope: tiers carry no prices and price fields are rejected.
    expect(free).not.toHaveProperty('priceMonthly');
    await http().patch(`/api/v1/admin/plans/${free.id}`).set(A()).send({ priceMonthly: 5 }).expect(422);
    await http().patch(`/api/v1/admin/plans/${free.id}`).set(A()).send({ providerPriceMonthlyId: 'price_x' }).expect(422);
    await http().patch(`/api/v1/admin/plans/${free.id}`).set(A()).send({ description: 'Basic limits' }).expect(200);
    // Tier assignment (no payment): an owner moved to FREE gets FREE limits; revoking restores the standard tier.
    const owner = await registerUser(app);
    const assigned = (await http().post('/api/v1/admin/subscriptions').set(A()).send({ planCode: 'FREE', userId: owner.id }).expect(201)).body.data;
    expect((await http().get('/api/v1/subscriptions/me').set(auth(owner)).expect(200)).body.data.entitlements.planCode).toBe('FREE');
    await http().post('/api/v1/admin/subscriptions').set(A()).send({ planCode: 'CLINIC_STARTER', userId: owner.id }).expect(422);
    await http().post(`/api/v1/admin/subscriptions/${assigned.id}/revoke`).set(A()).expect(200);
    expect((await http().get('/api/v1/subscriptions/me').set(auth(owner)).expect(200)).body.data.entitlements.planCode).toBe('PREMIUM');
    await http().get('/api/v1/admin/payments').set(A()).expect(404);
  });

  it('publishes content with source requirements for the pet-care library', async () => {
    const slug = `vaccines-explained-${Date.now()}`;
    const a = (await http().post('/api/v1/admin/content').set(A()).send({ type: 'LIBRARY', slug, title: 'Core vaccines explained', excerpt: 'What core vaccines are and why they matter.', body: 'Core vaccines are recommended for all dogs regardless of lifestyle.' }).expect(201)).body.data;
    await http().get(`/api/v1/content/${slug}`).expect(404);
    await http().post(`/api/v1/admin/content/${a.id}/status`).set(A()).send({ status: 'PUBLISHED' }).expect(422);
    await http().put(`/api/v1/admin/content/${a.id}`).set(A()).send({ type: 'LIBRARY', slug, title: 'Core vaccines explained', excerpt: 'What core vaccines are and why they matter.', body: 'Core vaccines are recommended for all dogs regardless of lifestyle.', source: 'WSAVA Vaccination Guidelines (2024)', category: 'Vaccination' }).expect(200);
    await http().post(`/api/v1/admin/content/${a.id}/status`).set(A()).send({ status: 'PUBLISHED' }).expect(200);
    const pub = (await http().get(`/api/v1/content/${slug}`).expect(200)).body.data;
    expect(pub).toMatchObject({ title: 'Core vaccines explained', source: 'WSAVA Vaccination Guidelines (2024)' });
    expect(pub.authorId).toBeUndefined();
    const list = (await http().get('/api/v1/content').query({ type: 'LIBRARY' }).expect(200)).body;
    expect(list.meta.categories).toContain('Vaccination');
  });

  it('runs the support ticket workflow', async () => {
    const t = (await http().post('/api/v1/support/tickets').set(auth(user)).send({ subject: 'Cannot upload PDF', category: 'BUG', body: 'Upload fails at 90%.' }).expect(201)).body.data;
    const stranger = await registerUser(app);
    await http().get(`/api/v1/support/tickets/${t.id}`).set(auth(stranger)).expect(404);
    await http().post(`/api/v1/admin/support/${t.id}/messages`).set(A()).send({ body: 'Thanks, we are looking into it.' }).expect(201);
    const mine = (await http().get(`/api/v1/support/tickets/${t.id}`).set(auth(user)).expect(200)).body.data;
    expect(mine.status).toBe('IN_PROGRESS');
    expect(mine.messages[1]).toMatchObject({ isStaff: true, author: 'PetCare support' });
    expect(await prisma.notification.count({ where: { userId: user.id, link: `/support?t=${t.id}` } })).toBe(1);
    await http().patch(`/api/v1/admin/support/${t.id}`).set(A()).send({ status: 'CLOSED' }).expect(200);
    await http().post(`/api/v1/support/tickets/${t.id}/messages`).set(auth(user)).send({ body: 'still broken' }).expect(409);
  });

  it('toggles feature flags that change behaviour', async () => {
    await stepUp(app, admin);
    await http().put('/api/v1/admin/feature-flags/ai_assistant').set(A()).send({ enabled: false }).expect(200);
    expect((await http().get('/api/v1/assistant/status').set(auth(user)).expect(200)).body.data.enabled).toBe(false);
    await http().put('/api/v1/admin/feature-flags/ai_assistant').set(A()).send({ enabled: true }).expect(200);
    await http().put('/api/v1/admin/feature-flags/nope').set(A()).send({ enabled: true }).expect(404);
    await http().put('/api/v1/admin/settings/support_email').set(A()).send({ value: 'support@example.com' }).expect(200);
    expect((await http().get('/api/v1/admin/settings').set(A()).expect(200)).body.data.some((s: { key: string }) => s.key === 'support_email')).toBe(true);
  });
});

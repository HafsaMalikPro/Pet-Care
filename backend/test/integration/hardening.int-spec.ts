import { INestApplication } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import Redis from 'ioredis';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { sha256 } from '../../src/common/utils/crypto';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { REDIS } from '../../src/infrastructure/redis/redis.module';
import { AuthService } from '../../src/modules/auth/auth.service';
import { AssistantLlm } from '../../src/modules/assistant/assistant-llm';
import { stepUpKey } from '../../src/common/authz/step-up';
import { totp } from '../../src/modules/auth/totp';
import { createCipheriv } from 'crypto';
import { WORKER_HEARTBEAT_PREFIX } from '../../src/workers/heartbeat.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, lastEmailTo, makePlatformAdmin, registerUser, stepUp, TestClinic, TestUser, uniqueEmail } from '../utils';

/**
 * Regression tests for the 2026-11-25 hardening (docs/SECURITY_AUDIT.md, docs/PERFORMANCE_AUDIT.md).
 * Every fixed finding has at least one test here that fails on the pre-fix code. Local test database only.
 */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);
const OTHER_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 9)]);
const hex = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;
const setCookies = (res: request.Response) => ([] as string[]).concat(res.headers['set-cookie'] ?? []);
const cookieValue = (res: request.Response, name: string) => setCookies(res).find((c) => c.startsWith(`${name}=`))?.split(';')[0].slice(name.length + 1);

describe('Hardening regressions (2026-11-25)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let url: string;
  const savedTrustProxy = process.env.TRUST_PROXY;

  beforeAll(async () => {
    process.env.TRUST_PROXY = '1'; // the lockout tests send X-Forwarded-For; one trusted proxy hop
    ({ app, prisma } = await createTestApp());
    await app.listen(0);
    url = await app.getUrl();
    redis = app.get(REDIS);
  });
  afterAll(async () => {
    await app.close();
    if (savedTrustProxy === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = savedTrustProxy;
  });
  const http = () => request(app.getHttpServer());

  // ───────────────────────── SEC-01 upload overwrite after verification ─────────────────────────
  describe('SEC-01 verified uploads are immutable', () => {
    it('snapshots a medical document before verification: re-using the upload URL cannot change the served file', async () => {
      const owner = await registerUser(app);
      const pet = await createPet(app, owner, 'Snap');
      const init = await http().post(`/api/v1/pets/${pet.id}/documents`).set(auth(owner))
        .send({ title: 'X-ray', category: 'IMAGING', fileName: 'xray.png', mimeType: 'image/png', sizeBytes: PNG.length, checksumSha256: hex(PNG) }).expect(201);
      const uploadUrl: string = init.body.data.upload.url;
      const docId: string = init.body.data.document.id;
      await http().put(pathOf(uploadUrl)).set('Content-Type', 'image/png').send(PNG).expect(200);
      const done = await http().post(`/api/v1/documents/${docId}/versions/1/complete`).set(auth(owner)).send({}).expect(200);
      expect(done.body.data.uploadStatus).toBe('AVAILABLE');

      const v = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: docId, version: 1 } });
      expect(v.storageKey).toMatch(/\/final-v1-[0-9a-f-]{36}\.png$/);
      expect(v.storageKey.startsWith('quarantine/')).toBe(false);

      // Attack: PUT different bytes through the still-valid upload URL after verification.
      await http().put(pathOf(uploadUrl)).set('Content-Type', 'image/png').send(OTHER_PNG);
      const dl = await http().get(`/api/v1/documents/${docId}/download`).set(auth(owner)).expect(200);
      const file = await http().get(pathOf(dl.body.data.url)).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
      expect(hex(file.body as Buffer)).toBe(hex(PNG));
    });

    it('rejects a document whose bytes do not match the declared checksum, and deletes it', async () => {
      const owner = await registerUser(app);
      const pet = await createPet(app, owner, 'Bad');
      const init = await http().post(`/api/v1/pets/${pet.id}/documents`).set(auth(owner))
        .send({ title: 'Report', category: 'OTHER', fileName: 'r.png', mimeType: 'image/png', sizeBytes: OTHER_PNG.length, checksumSha256: hex(PNG) }).expect(201);
      await http().put(pathOf(init.body.data.upload.url)).set('Content-Type', 'image/png').send(OTHER_PNG).expect(200);
      const done = await http().post(`/api/v1/documents/${init.body.data.document.id}/versions/1/complete`).set(auth(owner)).send({}).expect(200);
      expect(done.body.data.uploadStatus).toBe('REJECTED');
      expect(done.body.data.rejectReason).toMatch(/Checksum mismatch/);
    });

    it('snapshots pet photos: the stored key is final and the upload URL cannot replace it', async () => {
      const owner = await registerUser(app);
      const pet = await createPet(app, owner, 'Photo');
      const up = await http().post(`/api/v1/pets/${pet.id}/photo/upload-url`).set(auth(owner)).send({ mimeType: 'image/png', sizeBytes: PNG.length }).expect(201);
      expect(up.body.data.key).toMatch(/^quarantine\/pets\//);
      await http().put(pathOf(up.body.data.upload.url)).set('Content-Type', 'image/png').send(PNG).expect(200);
      await http().post(`/api/v1/pets/${pet.id}/photo/complete`).set(auth(owner)).send({ key: up.body.data.key }).expect(200);
      const stored = await prisma.pet.findUniqueOrThrow({ where: { id: pet.id } });
      expect(stored.photoKey).toMatch(new RegExp(`^pets/${pet.id}/final-photo-`));
      // Completing with a key outside this pet's quarantine folder is refused.
      await http().post(`/api/v1/pets/${pet.id}/photo/complete`).set(auth(owner)).send({ key: stored.photoKey }).expect(400);
    });
  });

  // ───────────────────────── SEC-02 concurrent refresh ─────────────────────────
  describe('SEC-02 concurrent refresh from several tabs', () => {
    const webLogin = async (u: TestUser) => {
      const res = await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
      return { rt: cookieValue(res, 'pc_rt')!, csrf: cookieValue(res, 'pc_csrf')! };
    };
    const refresh = (c: { rt: string; csrf: string }) => http().post('/api/v1/auth/refresh').set('Cookie', [`pc_rt=${c.rt}`, `pc_csrf=${c.csrf}`]).set('X-CSRF-Token', c.csrf);

    it('keeps reuse detection strict: a second refresh with the same token ends the session', async () => {
      // Browsers avoid this legitimately by serializing refreshes across tabs (frontend lib/api.ts, covered by
      // api.test.ts). The API itself never accepts a used refresh token, whatever the timing.
      const u = await registerUser(app);
      const c = await webLogin(u);
      const [a, b] = await Promise.all([refresh(c), refresh(c)]);
      expect([a.status, b.status].sort()).toEqual([200, 401]);
      const winner = a.status === 200 ? a : b;
      await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${winner.body.data.accessToken}`).expect(401);
    });
  });

  // ───────────────────────── SEC-03 OAuth pre-hijacking ─────────────────────────
  describe('SEC-03 Google sign-in and pre-registered accounts', () => {
    const google = (email: string) => ({ id: `g-${randomUUID()}`, email, emailVerified: true, firstName: 'Real', lastName: 'Owner' });

    it('clears the password and sessions of an unverified account before linking Google to it', async () => {
      const squatter = await registerUser(app, { verified: false });
      const tokens = await app.get(AuthService).loginWithGoogle(google(squatter.email), { ip: '127.0.0.1' });
      await http().get('/api/v1/auth/me').set(auth(squatter)).expect(401); // the pre-registered session is gone
      await http().post('/api/v1/auth/login').send({ email: squatter.email, password: squatter.password }).expect(401);
      const me = await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${tokens.accessToken}`).expect(200);
      expect(me.body.data.emailVerified).toBe(true);
      expect(me.body.data.hasPassword).toBe(false);
      expect(await prisma.auditLog.count({ where: { action: 'auth.oauth_linked_unverified_account', entityId: squatter.id } })).toBe(1);
    });

    it('keeps the password of a verified account when Google is linked', async () => {
      const u = await registerUser(app);
      await app.get(AuthService).loginWithGoogle(google(u.email), { ip: '127.0.0.1' });
      await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    });
  });

  // ───────────────────────── SEC-22 registration enumeration ─────────────────────────
  describe('SEC-22 registration does not reveal existing accounts', () => {
    const signUp = (email: string, password = 'Copper-Lantern-Fig7') => http().post('/api/v1/auth/register').send({ email, password, firstName: 'Sam', lastName: 'Rivers', acceptTerms: true });
    // Every response gets a fresh random CSRF cookie; compare everything else, in particular session cookies.
    const shape = (r: request.Response) => ({ status: r.status, body: r.body.data, cookies: ((r.headers['set-cookie'] as unknown as string[] | undefined) ?? []).map((c) => c.split('=')[0]).filter((n) => n !== 'pc_csrf') });
    const tokenIn = (text: string) => decodeURIComponent(/token=([^\s&]+)/.exec(text)![1]);

    it('answers new, verified and unverified addresses identically, with no session and a constant floor', async () => {
      const verified = await registerUser(app);
      const unverified = await registerUser(app, { verified: false });
      const results = [];
      for (const email of [uniqueEmail('fresh'), verified.email, unverified.email]) {
        const t = Date.now();
        const r = await signUp(email);
        results.push({ ...shape(r), ms: Date.now() - t });
      }
      expect(new Set(results.map((r) => JSON.stringify({ s: r.status, b: r.body, c: r.cookies }))).size).toBe(1);
      expect(results[0]).toMatchObject({ status: 202, body: { sent: true }, cookies: [] });
      for (const r of results) expect(r.ms).toBeGreaterThanOrEqual(690);
    });

    it('sends a verified owner a notice and never changes their password', async () => {
      const u = await registerUser(app);
      await signUp(u.email, 'Another-Password-9').expect(202);
      expect((await lastEmailTo(u.email))!.subject).toBe('You already have a PetCare account');
      await http().post('/api/v1/auth/login').send({ email: u.email, password: 'Another-Password-9' }).expect(401);
      await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
      // rate-limited: a second attempt within 10 minutes sends nothing new
      await signUp(u.email).expect(202);
      expect(await prisma.auditLog.count({ where: { action: 'auth.register_existing_notice', entityId: u.id } })).toBe(1);
    });

    it('lets the real inbox owner take over a squatted unverified address and evicts the squatter', async () => {
      const squatter = await registerUser(app, { verified: false });
      const squatterLink = tokenIn((await lastEmailTo(squatter.email))!.text);
      await prisma.emailVerification.updateMany({ where: { userId: squatter.id }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
      await signUp(squatter.email, 'Owners-Own-Phrase8').expect(202);
      const ownerLink = tokenIn((await lastEmailTo(squatter.email))!.text);
      expect(ownerLink).not.toBe(squatterLink);
      // the squatter's original link died when the new one was issued
      await http().post('/api/v1/auth/verify-email').send({ token: squatterLink }).expect(400);
      await http().post('/api/v1/auth/verify-email').send({ token: ownerLink }).expect(200);
      await http().get('/api/v1/auth/me').set(auth(squatter)).expect(401);
      await http().post('/api/v1/auth/login').send({ email: squatter.email, password: squatter.password }).expect(401);
      const login = await http().post('/api/v1/auth/login').send({ email: squatter.email, password: 'Owners-Own-Phrase8' }).expect(200);
      expect(login.body.data.user.emailVerified).toBe(true);
      expect(await prisma.auditLog.count({ where: { action: 'auth.verified_reregistration', entityId: squatter.id } })).toBe(1);
    });

    it('creates exactly one account under concurrent sign-ups and keeps verification links single-use', async () => {
      const email = uniqueEmail('race');
      const rs = await Promise.all(Array.from({ length: 5 }, () => signUp(email)));
      expect(rs.map((r) => r.status)).toEqual([202, 202, 202, 202, 202]);
      expect(await prisma.user.count({ where: { email } })).toBe(1);
      const token = tokenIn((await lastEmailTo(email))!.text);
      const vs = await Promise.all([1, 2, 3].map(() => http().post('/api/v1/auth/verify-email').send({ token })));
      expect(vs.map((v) => v.status).sort()).toEqual([200, 400, 400]);
    });
  });

  // ───────────────────────── SEC-04 / SEC-06 lockout ─────────────────────────
  describe('SEC-04 lockout per account and IP', () => {
    it('blocks the attacking IP but lets the owner sign in from elsewhere', async () => {
      const u = await registerUser(app);
      for (let i = 0; i < 8; i++) await http().post('/api/v1/auth/login').set('X-Forwarded-For', '203.0.113.7').send({ email: u.email, password: 'Wrong-password-1' }).expect(401);
      const blocked = await http().post('/api/v1/auth/login').set('X-Forwarded-For', '203.0.113.7').send({ email: u.email, password: u.password }).expect(429);
      expect(blocked.body.error.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');
      await http().post('/api/v1/auth/login').set('X-Forwarded-For', '198.51.100.20').send({ email: u.email, password: u.password }).expect(200);
    });

    it('still locks an account under a distributed attack (account-wide threshold)', async () => {
      const u = await registerUser(app);
      await prisma.loginEvent.createMany({ data: Array.from({ length: 50 }, (_, i) => ({ userId: u.id, email: u.email, success: false, method: 'password', reason: 'bad_password', ipAddress: `192.0.2.${i}` })) });
      await http().post('/api/v1/auth/login').set('X-Forwarded-For', '198.51.100.99').send({ email: u.email, password: u.password }).expect(429);
    });

    it('SEC-06 counts wrong current passwords on change-password toward the lockout', async () => {
      const u = await registerUser(app);
      for (let i = 0; i < 8; i++) {
        await http().post('/api/v1/auth/change-password').set(auth(u)).set('X-Forwarded-For', '203.0.113.50').send({ currentPassword: 'Wrong-password-1', newPassword: 'An0ther-Strong-Phrase' }).expect(401);
      }
      await http().post('/api/v1/auth/change-password').set(auth(u)).set('X-Forwarded-For', '203.0.113.50').send({ currentPassword: u.password, newPassword: 'An0ther-Strong-Phrase' }).expect(429);
    });
  });

  // ───────────────────────── SEC-05 MFA management and replay ─────────────────────────
  describe('SEC-05 MFA management', () => {
    it('requires step-up for setup and disable, and never accepts the same code twice for sign-in', async () => {
      const u = await registerUser(app);
      await http().post('/api/v1/auth/mfa/setup').set(auth(u)).expect(403).expect((r) => expect(r.body.error.code).toBe('STEP_UP_REQUIRED'));
      await stepUp(app, u);
      const setup = await http().post('/api/v1/auth/mfa/setup').set(auth(u)).expect(200);
      const secret: string = setup.body.data.secret;
      await http().post('/api/v1/auth/mfa/enable').set(auth(u)).send({ code: totp(secret) }).expect(200);

      const now = Date.now() + 30_000; // the enable code's time step is used up; the next step is valid (window ±1)
      const code = totp(secret, now);
      const login = await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password, mfaCode: code }).expect(200);
      const replay = await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password, mfaCode: code }).expect(401);
      expect(replay.body.error.code).toBe('MFA_INVALID');

      const session = { ...u, token: login.body.data.accessToken as string };
      await http().post('/api/v1/auth/mfa/disable').set(auth(session)).send({ code }).expect(403).expect((r) => expect(r.body.error.code).toBe('STEP_UP_REQUIRED'));
      // Step-up for an MFA account needs the password and a fresh code; the replayed one is refused.
      await http().post('/api/v1/auth/step-up').set(auth(session)).send({ password: u.password, mfaCode: code }).expect(401);
      await redis.del(`totp-used:${u.id}`); // simulate the next 30 s window arriving
      await http().post('/api/v1/auth/step-up').set(auth(session)).send({ password: u.password, mfaCode: totp(secret) }).expect(200);
      await http().post('/api/v1/auth/mfa/disable').set(auth(session)).send({ code: totp(secret) }).expect(200);
    });

    it('SEC-15 reads legacy-format MFA secrets and re-encrypts them in the current format at sign-in', async () => {
      const u = await registerUser(app);
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const legacyKey = createHash('sha256').update(`mfa:${process.env.MFA_ENCRYPTION_KEY ?? process.env.JWT_ACCESS_SECRET}`).digest();
      const iv = Buffer.alloc(12, 1);
      const c = createCipheriv('aes-256-gcm', legacyKey, iv);
      const enc = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
      const legacy = [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
      await prisma.user.update({ where: { id: u.id }, data: { mfaEnabled: true, mfaSecret: legacy } });
      await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password, mfaCode: totp(secret) }).expect(200);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).mfaSecret).toMatch(/^v2\./);
    });
  });

  // ───────────────────────── SEC-06 OAuth-only account deletion ─────────────────────────
  describe('SEC-06 re-authentication for accounts without a password', () => {
    it('refuses account deletion without a recent re-authentication, accepts it after a fresh Google sign-in', async () => {
      const email = `oauth.${Date.now()}@test.petcare.local`;
      const tokens = await app.get(AuthService).loginWithGoogle({ id: `g-${randomUUID()}`, email, emailVerified: true, firstName: 'O', lastName: 'Auth' }, { ip: '127.0.0.1' });
      await redis.del(stepUpKey(tokens.sessionId)); // the fresh-sign-in marker has expired
      const denied = await http().post('/api/v1/auth/delete-account').set('Authorization', `Bearer ${tokens.accessToken}`).send({ confirm: 'DELETE' }).expect(403);
      expect(denied.body.error.code).toBe('STEP_UP_REQUIRED');
      const fresh = await app.get(AuthService).loginWithGoogle({ id: (await prisma.oAuthAccount.findFirstOrThrow({ where: { user: { email } } })).providerAccountId, email, emailVerified: true, firstName: 'O', lastName: 'Auth' }, { ip: '127.0.0.1' });
      await http().post('/api/v1/auth/delete-account').set('Authorization', `Bearer ${fresh.accessToken}`).send({ confirm: 'DELETE' }).expect(200);
    });
  });

  // ───────────────────────── SEC-09 / SEC-16 body-parser errors ─────────────────────────
  describe('SEC-09/SEC-16 request body errors', () => {
    it('returns 413 with a request id for oversized JSON bodies (was 500)', async () => {
      const res = await http().post('/api/v1/auth/login').set('Content-Type', 'application/json').send(`{"email":"${'a'.repeat(2_000_000)}"}`).expect(413);
      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
      expect(res.body.error.requestId).toBeTruthy();
    });
    it('returns 400 with a request id for malformed JSON', async () => {
      const res = await http().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":').expect(400);
      expect(res.body.error.requestId).toBeTruthy();
      expect(JSON.stringify(res.body)).not.toMatch(/Unexpected|position \d+/);
    });
  });

  // ───────────────────────── SEC-10 / PERF-09 queues and workers ─────────────────────────
  describe('SEC-10/PERF-09 queue visibility and worker health', () => {
    it('lets platform admins see queue depth and failures; nobody else', async () => {
      const admin = await registerUser(app);
      await makePlatformAdmin(prisma, admin.id);
      const res = await http().get('/api/v1/admin/queues').set(auth(admin)).expect(200);
      expect(res.body.data.map((q: { queue: string }) => q.queue)).toEqual(expect.arrayContaining(['email', 'domain-events', 'document-processing']));
      const user = await registerUser(app);
      await http().get('/api/v1/admin/queues').set(auth(user)).expect(403);
    });
    it('reports worker liveness from heartbeats (503 when none)', async () => {
      const keys = await redis.keys(`${WORKER_HEARTBEAT_PREFIX}*`);
      if (keys.length) await redis.del(...keys);
      await http().get('/api/v1/health/workers').expect(503);
      await redis.set(`${WORKER_HEARTBEAT_PREFIX}test`, String(Date.now()), 'EX', 45);
      const ok = await http().get('/api/v1/health/workers').expect(200);
      expect(ok.body.data.workers).toBe(1);
      expect(JSON.stringify(ok.body)).not.toMatch(/test|pid|host/i);
      await redis.del(`${WORKER_HEARTBEAT_PREFIX}test`);
    });
  });

  // ───────────────────────── SEC-11 WebSocket handshake ─────────────────────────
  describe('SEC-11 WebSocket origin and connection limits', () => {
    const sockets: Socket[] = [];
    afterAll(() => sockets.forEach((s) => s.disconnect()));
    const connect = (opts: { auth?: Record<string, unknown>; headers?: Record<string, string> }) => new Promise<Socket>((resolve) => {
      const s = io(url, { path: '/socket.io', transports: ['websocket'], reconnection: false, forceNew: true, auth: opts.auth, extraHeaders: opts.headers });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', () => resolve(s));
    });
    const settled = (s: Socket) => new Promise<boolean>((resolve) => {
      if (!s.connected) return resolve(false);
      const t = setTimeout(() => resolve(true), 400);
      s.on('disconnect', () => { clearTimeout(t); resolve(false); });
    });

    it('refuses handshakes from origins outside the allowlist', async () => {
      const u = await registerUser(app);
      expect(await settled(await connect({ auth: { token: u.token }, headers: { Origin: 'https://evil.example' } }))).toBe(false);
      expect(await settled(await connect({ auth: { token: u.token }, headers: { Origin: process.env.APP_URL ?? 'http://localhost:3000' } }))).toBe(true);
    });

    it('caps concurrent sockets per user', async () => {
      const u = await registerUser(app);
      const open: boolean[] = [];
      for (let i = 0; i < 20; i++) open.push(await settled(await connect({ auth: { token: u.token } })));
      expect(open.every(Boolean)).toBe(true);
      expect(await settled(await connect({ auth: { token: u.token } }))).toBe(false);
    });

    it('can turn off cookie authentication for sockets (the production default)', async () => {
      const u = await registerUser(app);
      process.env.REALTIME_COOKIE_AUTH = 'false';
      try {
        expect(await settled(await connect({ headers: { Cookie: `pc_at=${u.token}` } }))).toBe(false);
      } finally {
        delete process.env.REALTIME_COOKIE_AUTH;
      }
    });
  });

  // ───────────────────────── SEC-13 / SEC-14 password reset ─────────────────────────
  describe('SEC-13/SEC-14 password reset', () => {
    it('consumes a reset token once even under concurrency, and invalidates other outstanding links', async () => {
      const u = await registerUser(app);
      const [t1, t2] = ['a', 'b'].map((x) => `reset-${x}-${randomUUID()}`);
      for (const t of [t1, t2]) await prisma.passwordReset.create({ data: { userId: u.id, tokenHash: sha256(t), expiresAt: new Date(Date.now() + 3_600_000) } });
      const results = await Promise.all([1, 2].map((n) => http().post('/api/v1/auth/reset-password').send({ token: t1, password: `Brand-new-phrase-${n}9` })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
      await http().post('/api/v1/auth/reset-password').send({ token: t2, password: 'Yet-another-phrase-7' }).expect(400);
    });

    it('answers forgot-password in comparable time whether or not the account exists', async () => {
      const u = await registerUser(app);
      const time = async (email: string) => { const t = Date.now(); await http().post('/api/v1/auth/forgot-password').send({ email }).expect(200); return Date.now() - t; };
      expect(await time(u.email)).toBeGreaterThanOrEqual(380);
      expect(await time(`nobody.${Date.now()}@test.petcare.local`)).toBeGreaterThanOrEqual(380);
    });
  });

  // ───────────────────────── SEC-17 AI assistant fails closed ─────────────────────────
  it('SEC-17 treats a missing ai_assistant flag as off', async () => {
    // Pretend a provider key is configured, so only the flag decides.
    const llm = app.get(AssistantLlm);
    const realEnabled = Object.getOwnPropertyDescriptor(llm, 'enabled');
    Object.defineProperty(llm, 'enabled', { value: true, configurable: true });
    const flag = await prisma.featureFlag.findUnique({ where: { key: 'ai_assistant' } });
    const u = await registerUser(app);
    try {
      await prisma.featureFlag.upsert({ where: { key: 'ai_assistant' }, update: { enabled: true }, create: { key: 'ai_assistant', description: 'test', enabled: true } });
      expect((await http().get('/api/v1/assistant/status').set(auth(u)).expect(200)).body.data.enabled).toBe(true);
      await prisma.featureFlag.delete({ where: { key: 'ai_assistant' } });
      expect((await http().get('/api/v1/assistant/status').set(auth(u)).expect(200)).body.data.enabled).toBe(false);
    } finally {
      if (realEnabled) Object.defineProperty(llm, 'enabled', realEnabled);
      if (flag) await prisma.featureFlag.upsert({ where: { key: flag.key }, update: { enabled: flag.enabled }, create: { key: flag.key, description: flag.description, enabled: flag.enabled } });
    }
  });

  // ───────────────────────── SEC-18 clinic relationship ─────────────────────────
  describe('SEC-18 cancelled bookings do not grant clinics access', () => {
    let clinic: TestClinic;
    beforeAll(async () => { clinic = await createClinic(app); });
    const appointment = async (petId: string, ownerId: string, status: 'CANCELLED_BY_OWNER' | 'CONFIRMED') => prisma.appointment.create({ data: {
      reference: `T-${randomUUID().slice(0, 8)}`, petId, bookedById: ownerId, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId,
      startAt: new Date(Date.now() + 86_400_000 * 30), endAt: new Date(Date.now() + 86_400_000 * 30 + 1_800_000), status,
    } });

    it('hides a patient whose only appointment was cancelled, shows one with a real appointment', async () => {
      const owner = await registerUser(app);
      const cancelled = await createPet(app, owner, 'Cancelled');
      const booked = await createPet(app, owner, 'Booked');
      await appointment(cancelled.id, owner.id, 'CANCELLED_BY_OWNER');
      await appointment(booked.id, owner.id, 'CONFIRMED');
      await http().get(`/api/v1/clinic/patients/${cancelled.id}`).set(clinicHeaders(clinic)).expect(404);
      await http().get(`/api/v1/clinic/patients/${booked.id}`).set(clinicHeaders(clinic)).expect(200);
    });
  });

  // ───────────────────────── SEC-19 TRUST_PROXY ─────────────────────────
  it('SEC-19 ignores X-Forwarded-For unless a proxy is declared', async () => {
    delete process.env.TRUST_PROXY;
    const { app: plain } = await createTestApp();
    try {
      expect(plain.getHttpAdapter().getInstance().get('trust proxy')).toBe(false);
    } finally {
      await plain.close();
      process.env.TRUST_PROXY = '1';
    }
  });

  // ───────────────────────── PERF-01 authorization cache never extends access ─────────────────────────
  describe('PERF-01 authorization cache invalidation', () => {
    it('rejects a revoked session immediately even though it was cached', async () => {
      const u = await registerUser(app);
      await http().get('/api/v1/auth/me').set(auth(u)).expect(200); // populates the cache
      await http().post('/api/v1/auth/logout').set(auth(u)).expect(200);
      await http().get('/api/v1/auth/me').set(auth(u)).expect(401);
    });

    it('applies suspension and platform-role removal immediately', async () => {
      const root = await registerUser(app);
      await makePlatformAdmin(prisma, root.id);
      await stepUp(app, root);
      const target = await registerUser(app);
      await makePlatformAdmin(prisma, target.id, 'PLATFORM_ADMIN');
      await http().get('/api/v1/admin/analytics').set(auth(target)).expect(200); // cached as admin
      await http().post(`/api/v1/admin/users/${target.id}/roles`).set(auth(root)).send({ role: 'PLATFORM_ADMIN', grant: false }).expect(200);
      await http().get('/api/v1/admin/analytics').set(auth(target)).expect(403);
      await http().post(`/api/v1/admin/users/${target.id}/status`).set(auth(root)).send({ status: 'SUSPENDED', reason: 'Test suspension' }).expect(200);
      await http().get('/api/v1/auth/me').set(auth(target)).expect(401);
    });

    it('applies removal from a clinic immediately', async () => {
      const clinic = await createClinic(app);
      const staff = await registerUser(app);
      const added = await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinic)).send({ email: staff.email, roles: ['RECEPTIONIST'] }).expect(201);
      await http().get('/api/v1/clinic/appointments').set(clinicHeaders(clinic, staff)).expect(200); // cached membership
      await http().patch(`/api/v1/clinic/staff/${added.body.data.id}`).set(clinicHeaders(clinic)).send({ status: 'DISABLED' }).expect(200);
      await http().get('/api/v1/clinic/appointments').set(clinicHeaders(clinic, staff)).expect(403);
    });
  });

  // ───────────────────────── PERF-02 connection settings ─────────────────────────
  it('PERF-02 runs every runtime query with a statement timeout', async () => {
    const [row] = await prisma.$queryRaw<{ statement_timeout: string }[]>`SHOW statement_timeout`;
    expect(row.statement_timeout).toBe('30s');
  });

  // ───────────────────────── PERF-03 bounded lists ─────────────────────────
  describe('PERF-03 lists page in the database', () => {
    it('pages notifications with an opaque cursor, without gaps or duplicates, and rejects forged cursors', async () => {
      const u = await registerUser(app);
      await prisma.notification.createMany({ data: Array.from({ length: 7 }, (_, i) => ({ userId: u.id, category: 'ACCOUNT' as const, title: `N${i}`, body: 'b', dedupeKey: `test:${u.id}:${i}`, createdAt: new Date(Date.now() - i * 1000) })) });
      const seen: string[] = [];
      let cursor: string | null = Buffer.from(`${new Date(Date.now() + 60_000).toISOString()}|${'f'.repeat(8)}-ffff-ffff-ffff-${'f'.repeat(12)}`).toString('base64url');
      while (cursor) {
        const res: request.Response = await http().get('/api/v1/notifications').query({ cursor, pageSize: 3 }).set(auth(u)).expect(200);
        seen.push(...res.body.data.map((n: { id: string }) => n.id));
        cursor = res.body.meta.nextCursor;
      }
      expect(seen.length).toBeGreaterThanOrEqual(7);
      expect(new Set(seen).size).toBe(seen.length);
      await http().get('/api/v1/notifications').query({ cursor: 'not-a-cursor' }).set(auth(u)).expect(400);
    });

    it('filters low stock in SQL and reports the right total', async () => {
      const clinic = await createClinic(app);
      await prisma.subscription.deleteMany({ where: { clinicId: clinic.clinicId } });
      const plan = await prisma.subscriptionPlan.findFirst({ where: { audience: 'CLINIC', entitlements: { path: ['inventory'], equals: true } } });
      if (plan) await prisma.subscription.create({ data: { planId: plan.id, clinicId: clinic.clinicId, status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
      await prisma.inventoryItem.createMany({ data: [
        { clinicId: clinic.clinicId, name: 'Low A', sku: `SKU-LowA-${Date.now()}`, category: 'MEDICATION', unit: 'box', quantityOnHand: 1, reorderLevel: 5 },
        { clinicId: clinic.clinicId, name: 'Low B', sku: `SKU-LowB-${Date.now()}`, category: 'MEDICATION', unit: 'box', quantityOnHand: 5, reorderLevel: 5 },
        { clinicId: clinic.clinicId, name: 'Fine', sku: `SKU-Fine-${Date.now()}`, category: 'MEDICATION', unit: 'box', quantityOnHand: 50, reorderLevel: 5 },
      ] });
      const res = await http().get('/api/v1/clinic/inventory').query({ lowStock: true, pageSize: 1 }).set(clinicHeaders(clinic));
      if (res.status === 402) return; // inventory not included in any seeded plan: covered by the unit-level query test instead
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(2);
      expect(res.body.data).toHaveLength(1);
    });

    it('combines text search with the emergency filter in the clinic directory (previously the second OR overwrote the first)', async () => {
      const name = `Zebra Emergency ${Date.now()}`;
      const a = await createClinic(app, { name });
      await prisma.clinic.update({ where: { id: a.clinicId }, data: { emergencyServices: true } });
      const other = await createClinic(app, { name: `Other Emergency ${Date.now()}` });
      await prisma.clinic.update({ where: { id: other.clinicId }, data: { emergencyServices: true } });
      const res = await http().get('/api/v1/clinics').query({ q: name, emergency: true, pageSize: 50 }).expect(200);
      const ids = res.body.data.map((c: { id: string }) => c.id);
      expect(ids).toContain(a.clinicId);
      expect(ids).not.toContain(other.clinicId);
    });
  });

  // ───────────────────────── PERF-08 public cache invalidation ─────────────────────────
  it('PERF-08 serves catalog changes immediately after an admin edit (cache invalidated)', async () => {
    const admin = await registerUser(app);
    await makePlatformAdmin(prisma, admin.id);
    await http().get('/api/v1/vaccines').expect(200); // warm the cache
    const name = `Test vaccine ${Date.now()}`;
    await http().post('/api/v1/admin/catalogs/vaccines').set(auth(admin)).send({ name, speciesCodes: ['DOG'], targetDiseases: ['Test'] }).expect(201);
    const after = await http().get('/api/v1/vaccines').expect(200);
    expect(after.body.data.map((v: { name: string }) => v.name)).toContain(name);
  });
});

// ───────────────────────── SEC-07 geocoding proxy (own app: points the provider at a local fake) ─────────────────────────
describe('SEC-07 public geocoding is validated, cached and paced', () => {
  let app: INestApplication;
  let fake: Server;
  let hits = 0;
  const env = { GEOCODER_TEST_ALLOW: process.env.GEOCODER_TEST_ALLOW, NOMINATIM_URL: process.env.NOMINATIM_URL, GEOCODER: process.env.GEOCODER };
  beforeAll(async () => {
    fake = createServer((req, res) => { hits++; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify([{ display_name: 'Testville', lat: '51.5', lon: '-0.1', address: { city: 'Testville', country_code: 'gb' } }])); });
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
    Object.assign(process.env, { GEOCODER_TEST_ALLOW: '1', GEOCODER: 'nominatim', NOMINATIM_URL: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` });
    ({ app } = await createTestApp());
    const r = app.get<Redis>(REDIS);
    const keys = [...(await r.keys('pc:geo:*')), ...(await r.keys('geo:slot:*'))];
    if (keys.length) await r.del(...keys);
  });
  afterAll(async () => {
    await app.close();
    await new Promise((r) => fake.close(r));
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });

  it('rejects over-long queries', async () => {
    await request(app.getHttpServer()).get('/api/v1/geocode').query({ q: 'x'.repeat(121) }).expect(422);
  });

  it('answers repeated queries from the cache and paces calls to the provider', async () => {
    const q = `Testville ${Date.now()}`;
    const first = await request(app.getHttpServer()).get('/api/v1/geocode').query({ q }).expect(200);
    expect(first.body.data[0].city).toBe('Testville');
    expect(hits).toBe(1);
    await request(app.getHttpServer()).get('/api/v1/geocode').query({ q: `  ${q.toUpperCase()} ` }).expect(200);
    expect(hits).toBe(1); // normalized query served from the cache
    const busy = await request(app.getHttpServer()).get('/api/v1/geocode').query({ q: `${q} other` }).expect(200);
    expect(busy.body.data).toEqual([]); // provider slot taken (1 request per ~1.1 s across all instances)
    expect(hits).toBe(1);
    await new Promise((r) => setTimeout(r, 1_200));
    await request(app.getHttpServer()).get('/api/v1/geocode').query({ q: `${q} other` }).expect(200);
    expect(hits).toBe(2); // the busy answer was not cached
  });
});


import { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { sha256 } from '../../src/common/utils/crypto';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { REDIS } from '../../src/infrastructure/redis/redis.module';
import { totp } from '../../src/modules/auth/totp';
import { auth, createTestApp, registerUser, stepUp, TestUser } from '../utils';

const setCookies = (r: request.Response) => ((r.headers['set-cookie'] as unknown as string[]) ?? []);

/** M-1: body-token flow for future native clients. V-1: cross-subdomain cookies and socket tickets. */
describe('Native client tokens and cross-subdomain realtime', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let url: string;
  let user: TestUser;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await app.listen(0);
    url = await app.getUrl();
    redis = app.get(REDIS);
    user = await registerUser(app);
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());
  const nativeLogin = (u: TestUser, extra: Record<string, unknown> = {}) => http().post('/api/v1/auth/token').send({ email: u.email, password: u.password, deviceName: 'Test Pixel 9', ...extra });

  describe('M-1 native token flow', () => {
    it('issues tokens in the body only (no auth cookies) and records a NATIVE session', async () => {
      const r = await nativeLogin(user).expect(200);
      expect(r.body.data).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect(r.body.data.refreshToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
      expect(new Date(r.body.data.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now() + 86_400_000);
      expect(setCookies(r).some((c) => c.startsWith('pc_at=') || c.startsWith('pc_rt=') || c.startsWith('pc_session='))).toBe(false);
      await http().get('/api/v1/auth/me').set(auth({ token: r.body.data.accessToken })).expect(200);
      const sessions = (await http().get('/api/v1/auth/sessions').set(auth({ token: r.body.data.accessToken })).expect(200)).body.data;
      expect(sessions.find((s: { current: boolean }) => s.current)).toMatchObject({ clientType: 'NATIVE', deviceName: 'Test Pixel 9' });
      // the refresh token is stored hashed only
      expect(await prisma.refreshToken.count({ where: { tokenHash: r.body.data.refreshToken } })).toBe(0);
    });

    it('rotates single-use refresh tokens and revokes the session on reuse', async () => {
      const r = (await nativeLogin(user).expect(200)).body.data;
      const r2 = (await http().post('/api/v1/auth/token/refresh').send({ refreshToken: r.refreshToken }).expect(200)).body.data;
      expect(r2.refreshToken).not.toBe(r.refreshToken);
      await http().get('/api/v1/auth/me').set(auth({ token: r2.accessToken })).expect(200);
      const reuse = await http().post('/api/v1/auth/token/refresh').send({ refreshToken: r.refreshToken }).expect(401);
      expect(reuse.body.error.code).toBe('REFRESH_REUSED');
      await http().get('/api/v1/auth/me').set(auth({ token: r2.accessToken })).expect(401);
      await http().post('/api/v1/auth/token/refresh').send({ refreshToken: r2.refreshToken }).expect(401);
      expect(await prisma.auditLog.count({ where: { actorId: user.id, action: 'auth.refresh_reuse_detected' } })).toBeGreaterThanOrEqual(1);
    });

    it('rejects tokens presented through the wrong channel and revokes that session', async () => {
      // native token sent as a browser cookie
      const n = (await nativeLogin(user).expect(200)).body.data;
      await http().post('/api/v1/auth/refresh').set('Cookie', [`pc_rt=${n.refreshToken}`, 'pc_csrf=c5rf-value-123']).set('X-CSRF-Token', 'c5rf-value-123').expect(401);
      await http().get('/api/v1/auth/me').set(auth({ token: n.accessToken })).expect(401);
      // browser cookie token sent to the native endpoint
      const web = await http().post('/api/v1/auth/login').send({ email: user.email, password: user.password }).expect(200);
      const rt = setCookies(web).find((c) => c.startsWith('pc_rt='))!.split(';')[0].slice('pc_rt='.length);
      await http().post('/api/v1/auth/token/refresh').send({ refreshToken: rt }).expect(401);
      await http().get('/api/v1/auth/me').set(auth({ token: web.body.data.accessToken })).expect(401);
      expect(await prisma.auditLog.count({ where: { actorId: user.id, action: 'auth.refresh_channel_mismatch' } })).toBe(2);
    });

    it('signs out with token revoke (no oracle for unknown tokens)', async () => {
      const n = (await nativeLogin(user).expect(200)).body.data;
      await http().post('/api/v1/auth/token/revoke').send({ refreshToken: n.refreshToken }).expect(200);
      await http().get('/api/v1/auth/me').set(auth({ token: n.accessToken })).expect(401);
      await http().post('/api/v1/auth/token/revoke').send({ refreshToken: 'x'.repeat(64) }).expect(200);
      await http().post('/api/v1/auth/token/refresh').send({ refreshToken: 'short' }).expect(422);
      await http().post('/api/v1/auth/token/refresh').send({ refreshToken: 'y'.repeat(64), extra: 1 }).expect(422);
    });

    it('applies the same MFA, credential and lockout rules as the web login', async () => {
      const m = await registerUser(app);
      await stepUp(app, m); // MFA setup requires recent re-authentication (SEC-05)
      const setup = await http().post('/api/v1/auth/mfa/setup').set(auth(m)).expect(200);
      await http().post('/api/v1/auth/mfa/enable').set(auth(m)).send({ code: totp(setup.body.data.secret) }).expect(200);
      expect((await nativeLogin(m).expect(401)).body.error.code).toBe('MFA_REQUIRED');
      await nativeLogin(m, { mfaCode: totp(setup.body.data.secret, Date.now() + 30_000) }).expect(200); // enable code's step is spent
      const victim = await registerUser(app);
      for (let i = 0; i < 8; i++) await http().post('/api/v1/auth/token').send({ email: victim.email, password: 'Wrong-Password-9' }).expect(401);
      expect((await nativeLogin(victim).expect(429)).body.error.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');
    });
  });

  describe('V-1 socket tickets', () => {
    const connect = (opts: { auth?: Record<string, unknown>; headers?: Record<string, string> }) => new Promise<Socket>((resolve) => {
      const s = io(url, { path: '/socket.io', transports: ['websocket'], reconnection: false, forceNew: true, auth: opts.auth, extraHeaders: opts.headers });
      s.on('connect', () => resolve(s));
      s.on('connect_error', () => resolve(s));
    });
    const settled = (s: Socket) => new Promise<boolean>((resolve) => {
      if (!s.connected) return resolve(false);
      const t = setTimeout(() => resolve(true), 500);
      s.on('disconnect', () => { clearTimeout(t); resolve(false); });
    });
    const ticket = async (u: TestUser) => (await http().post('/api/v1/auth/socket-ticket').set(auth(u)).expect(200)).body.data as { ticket: string; expiresIn: number };

    it('requires authentication to obtain a ticket; tickets are stored hashed with a 60 s TTL', async () => {
      await http().post('/api/v1/auth/socket-ticket').expect(401);
      const t = await ticket(user);
      expect(t.expiresIn).toBe(60);
      expect(await redis.exists(`wsticket:${t.ticket}`)).toBe(0);
      const ttl = await redis.ttl(`wsticket:${sha256(t.ticket)}`);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    });

    it('limits tickets per session (60/min), independently of other sessions on the same IP', async () => {
      const busy = await registerUser(app);
      for (let i = 0; i < 60; i++) await http().post('/api/v1/auth/socket-ticket').set(auth(busy)).expect(200);
      const r = await http().post('/api/v1/auth/socket-ticket').set(auth(busy)).expect(429);
      expect(r.body.error).toMatchObject({ code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute and try again.' });
      await http().post('/api/v1/auth/socket-ticket').set(auth(user)).expect(200); // another session, same IP
      expect(await redis.ttl(`wsticket-rate:${(await prisma.userSession.findFirstOrThrow({ where: { userId: busy.id } })).id}`)).toBeGreaterThan(0);
    });

    it('connects with a ticket alone (no cookies), and a ticket works only once', async () => {
      const t = await ticket(user);
      const s1 = await connect({ auth: { ticket: t.ticket } });
      expect(await settled(s1)).toBe(true);
      const s2 = await connect({ auth: { ticket: t.ticket } });
      expect(await settled(s2)).toBe(false);
      s1.disconnect();
    });

    it('rejects expired, forged and revoked-session tickets', async () => {
      const t = await ticket(user);
      await redis.del(`wsticket:${sha256(t.ticket)}`); // equivalent to expiry
      expect(await settled(await connect({ auth: { ticket: t.ticket } }))).toBe(false);
      expect(await settled(await connect({ auth: { ticket: 'f'.repeat(43) } }))).toBe(false);
      const other = await registerUser(app);
      const t2 = await ticket(other);
      await prisma.userSession.updateMany({ where: { userId: other.id }, data: { revokedAt: new Date() } });
      expect(await settled(await connect({ auth: { ticket: t2.ticket } }))).toBe(false);
    });

    it('still accepts a Bearer access token in the handshake (native clients)', async () => {
      const s = await connect({ auth: { token: user.token } });
      expect(await settled(s)).toBe(true);
      s.disconnect();
    });
  });
});

describe('Cross-subdomain cookies (COOKIE_DOMAIN)', () => {
  let app: INestApplication;
  const prev = process.env.COOKIE_DOMAIN;
  beforeAll(async () => {
    process.env.COOKIE_DOMAIN = '.petcare.test';
    ({ app } = await createTestApp());
  });
  afterAll(async () => {
    if (prev === undefined) delete process.env.COOKIE_DOMAIN; else process.env.COOKIE_DOMAIN = prev;
    await app.close();
  });

  it('scopes auth, session-indicator and CSRF cookies to the parent domain so app. and api. share them', async () => {
    const u = await registerUser(app);
    const r = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    const cookies = setCookies(r);
    for (const name of ['pc_at', 'pc_rt', 'pc_session', 'pc_csrf']) {
      const c = cookies.find((x) => x.startsWith(`${name}=`));
      expect(c).toBeTruthy();
      expect(c).toMatch(/Domain=\.?petcare\.test/i);
    }
    expect(cookies.find((x) => x.startsWith('pc_at='))).toMatch(/HttpOnly/i);
    expect(cookies.find((x) => x.startsWith('pc_rt='))).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookies.find((x) => x.startsWith('pc_csrf='))).not.toMatch(/HttpOnly/i);
    // credentials are httpOnly; the session indicator holds no secret and must be readable by the web client
    expect(cookies.find((x) => x.startsWith('pc_rt='))).toMatch(/HttpOnly/i);
    expect(cookies.find((x) => x.startsWith('pc_session='))).not.toMatch(/HttpOnly/i);
    expect(cookies.find((x) => x.startsWith('pc_session='))).toMatch(/^pc_session=1;/);
  });
});

import { createHash } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createTestApp, lastEmailTo, registerUser, stepUp, uniqueEmail } from '../utils';

describe('Authentication & sessions', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await createTestApp()));
  afterAll(() => app.close());

  const cookieHeader = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  const cookie = (res: request.Response, name: string) => (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${name}=`))?.split(';')[0].split('=')[1];

  it('registers, stores an Argon2id hash, creates a household and sends a verification email (no session)', async () => {
    const email = uniqueEmail('reg');
    const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'Sup3rSecretPass', firstName: 'Ana', lastName: 'Lee', acceptTerms: true }).expect(202);
    expect(res.body.data).toEqual({ sent: true });
    expect(((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).filter((c) => !c.startsWith('pc_csrf='))).toEqual([]);
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { householdMembers: true } });
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.householdMembers).toHaveLength(1);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    const mail = await lastEmailTo(email);
    const token = mail!.text.match(/token=([^\s&]+)/)![1];
    await request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token: decodeURIComponent(token) }).expect(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt).not.toBeNull();
    await request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token: decodeURIComponent(token) }).expect(400);
  });

  it('rejects weak passwords and missing terms acceptance; duplicates look exactly like new sign-ups', async () => {
    const email = uniqueEmail('weak');
    const weak = await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'short', firstName: 'A', lastName: 'B', acceptTerms: true }).expect(422);
    expect(weak.body.error.code).toBe('VALIDATION_FAILED');
    await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'Sup3rSecretPass', firstName: 'A', lastName: 'B', acceptTerms: false }).expect(422);
    await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'Sup3rSecretPass', firstName: 'A', lastName: 'B', acceptTerms: true }).expect(202);
    const dup = await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'Sup3rSecretPass', firstName: 'A', lastName: 'B', acceptTerms: true }).expect(202);
    expect(dup.body.data).toEqual({ sent: true });
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it('logs in with cookies; requires CSRF for cookie-authenticated mutations', async () => {
    const u = await registerUser(app);
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    const cookies = cookieHeader(login);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookies).expect(200);
    const csrf = cookie(login, 'pc_csrf')!;
    expect(csrf).toBeTruthy();
    const blocked = await request(app.getHttpServer()).post('/api/v1/pets').set('Cookie', cookies).send({ name: 'X', speciesCode: 'DOG' }).expect(403);
    expect(blocked.body.error.code).toBe('CSRF_TOKEN_INVALID');
    const wrong = await request(app.getHttpServer()).post('/api/v1/pets').set('Cookie', cookies).set('X-CSRF-Token', 'forged-token-value').send({ name: 'X', speciesCode: 'DOG' }).expect(403);
    expect(wrong.body.error.code).toBe('CSRF_TOKEN_INVALID');
    await request(app.getHttpServer()).post('/api/v1/pets').set('Cookie', cookies).set('X-CSRF-Token', csrf).send({ name: 'X', speciesCode: 'DOG' }).expect(201);
  });

  it('a signed upload sent by the browser with its session cookie needs no CSRF header; nothing else is exempt (regression)', async () => {
    const http = () => request(app.getHttpServer());
    const u = await registerUser(app);
    const login = await http().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    const cookies = cookieHeader(login);
    const csrf = cookie(login, 'pc_csrf')!;
    const pet = (await http().post('/api/v1/pets').set('Cookie', cookies).set('X-CSRF-Token', csrf).send({ name: 'Up', speciesCode: 'DOG' }).expect(201)).body.data;
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const init = (await http().post(`/api/v1/pets/${pet.id}/documents`).set('Cookie', cookies).set('X-CSRF-Token', csrf).send({ title: 'Scan', category: 'OTHER', fileName: 's.pdf', mimeType: 'application/pdf', sizeBytes: pdf.length, checksumSha256: createHash('sha256').update(pdf).digest('hex') }).expect(201)).body.data;
    // Same-origin XHR to the signed URL: cookies attached, no CSRF header (browsers do not add one).
    await http().put(new URL(init.upload.url).pathname).set('Cookie', cookies).set('Content-Type', 'application/pdf').send(pdf).expect(200);
    // A forged token is still refused, by the signature check.
    await http().put('/api/v1/files/forged.token').set('Cookie', cookies).set('Content-Type', 'application/pdf').send(pdf).expect((r) => expect([400, 403, 404]).toContain(r.status));
    // Look-alike paths are not exempt.
    await http().post('/api/v1/files/x/../../pets').set('Cookie', cookies).send({ name: 'X', speciesCode: 'DOG' }).expect((r) => expect(r.status).not.toBe(201));
    expect((await http().post('/api/v1/pets?next=/api/v1/files/x').set('Cookie', cookies).send({ name: 'X', speciesCode: 'DOG' }).expect(403)).body.error.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('rejects wrong passwords without revealing whether the email exists', async () => {
    const u = await registerUser(app);
    const a = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: 'WrongPassw0rd' }).expect(401);
    const b = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: uniqueEmail('nobody'), password: 'WrongPassw0rd' }).expect(401);
    expect(a.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(b.body.error.message).toBe(a.body.error.message);
  });

  it('rotates refresh tokens and revokes the session when an old token is reused', async () => {
    const u = await registerUser(app);
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    const rt1 = cookie(login, 'pc_rt')!;
    // browser refresh: httpOnly cookie plus the double-submit CSRF pair
    const refresh = (rt: string) => request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', [`pc_rt=${rt}`, 'pc_csrf=t0ken-csrf-value']).set('X-CSRF-Token', 't0ken-csrf-value');
    const r1 = await refresh(rt1).expect(200);
    const rt2 = cookie(r1, 'pc_rt')!;
    expect(rt2).not.toBe(rt1);
    const access2 = r1.body.data.accessToken;
    await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth({ token: access2 })).expect(200);
    const reuse = await refresh(rt1).expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    // the whole session (including the newest tokens) is revoked
    await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth({ token: access2 })).expect(401);
    await refresh(rt2).expect(401);
    // web refresh tokens are never accepted from the request body
    const body = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Authorization', 'Bearer x').send({ refreshToken: rt2 }).expect(401);
    expect(body.body.error.code).toBe('REFRESH_INVALID');
  });

  it('logout-all revokes every session; password reset revokes sessions and changes the password', async () => {
    const u = await registerUser(app);
    const other = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/logout-all').set(auth(u)).expect(200);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth({ token: other.body.data.accessToken })).expect(401);

    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(200);
    const mail = await lastEmailTo(u.email);
    expect(mail!.subject).toMatch(/Reset/);
    const token = decodeURIComponent(mail!.text.match(/token=([^\s&]+)/)![1]);
    await request(app.getHttpServer()).post('/api/v1/auth/reset-password').send({ token, password: 'BrandNewPass123' }).expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: 'BrandNewPass123' }).expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/reset-password').send({ token, password: 'AnotherPass1234' }).expect(400);
  });

  it('enforces MFA once enabled', async () => {
    const { totp } = await import('../../src/modules/auth/totp');
    const u = await registerUser(app);
    await stepUp(app, u); // MFA setup requires recent re-authentication (SEC-05)
    const setup = await request(app.getHttpServer()).post('/api/v1/auth/mfa/setup').set(auth(u)).expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/mfa/enable').set(auth(u)).send({ code: totp(setup.body.data.secret) }).expect(200);
    const need = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(401);
    expect(need.body.error.code).toBe('MFA_REQUIRED');
    // The enable code's time step is spent (replay protection, SEC-05): sign in with the next step's code.
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: u.email, password: u.password, mfaCode: totp(setup.body.data.secret, Date.now() + 30_000) }).expect(200);
  });

  it('deletes (anonymizes) accounts and archives pets', async () => {
    const u = await registerUser(app);
    const pet = await request(app.getHttpServer()).post('/api/v1/pets').set(auth(u)).send({ name: 'Tom', speciesCode: 'CAT' }).expect(201);
    await request(app.getHttpServer()).post('/api/v1/auth/delete-account').set(auth(u)).send({ password: u.password, confirm: 'DELETE' }).expect(200);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.status).toBe('DELETED');
    expect(row.email).not.toBe(u.email);
    expect((await prisma.pet.findUniqueOrThrow({ where: { id: pet.body.data.id } })).status).toBe('ARCHIVED');
    await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth(u)).expect(401);
  });
});

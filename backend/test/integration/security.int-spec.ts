import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { promises as fs } from 'fs';
import { join } from 'path';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { EmailService } from '../../src/infrastructure/email/email.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { TenantContext } from '../../src/infrastructure/database/tenant-context';
import { tenantScope, withoutTenant } from '../../src/infrastructure/database/tenant-scope';
import { redactUrl } from '../../src/infrastructure/monitoring/logger';
import { RedisThrottlerStorage } from '../../src/infrastructure/redis/redis-throttler.storage';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { totp } from '../../src/modules/auth/totp';
import { RealtimeGateway } from '../../src/modules/notifications/realtime.gateway';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, makePlatformAdmin, registerUser, stepUp, TestClinic, TestUser } from '../utils';

/**
 * Security regression suite (OWASP API Top 10 / ASVS oriented). Runs only against the local test database.
 */
describe('Security hardening', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let url: string;
  let clinicA: TestClinic;
  let clinicB: TestClinic;
  let owner: TestUser;
  let petId: string;
  const secret = process.env.JWT_ACCESS_SECRET!;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await app.listen(0);
    url = await app.getUrl();
    clinicA = await createClinic(app);
    clinicB = await createClinic(app);
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Sec')).id;
    await prisma.medicalRecordAccess.create({ data: { petId, clinicId: clinicA.clinicId, scope: 'BASIC', grantedById: owner.id } });
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  describe('API1/API5 authentication and function-level authorization', () => {
    it('rejects unauthenticated access to protected endpoints', async () => {
      for (const path of ['/api/v1/pets', '/api/v1/invoices', '/api/v1/households', '/api/v1/exports', '/api/v1/assistant/conversations', '/api/v1/admin/users', '/api/v1/clinic/invoices']) {
        await http().get(path).expect(401);
      }
    });

    it('rejects forged, unsigned and mis-scoped access tokens', async () => {
      const sessionId = (await prisma.userSession.findFirstOrThrow({ where: { userId: owner.id, revokedAt: null } })).id;
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: owner.id, sid: sessionId, iss: 'petcare-api', aud: 'petcare-web', exp: Math.floor(Date.now() / 1000) + 600 })}.`;
      const jwt = new JwtService();
      const wrongKey = jwt.sign({ sub: owner.id, sid: sessionId }, { secret: 'x'.repeat(48), issuer: 'petcare-api', audience: 'petcare-web' });
      const wrongAud = jwt.sign({ sub: owner.id, sid: sessionId }, { secret, issuer: 'petcare-api', audience: 'someone-else' });
      const hs512 = jwt.sign({ sub: owner.id, sid: sessionId }, { secret, algorithm: 'HS512', issuer: 'petcare-api', audience: 'petcare-web' });
      const valid = jwt.sign({ sub: owner.id, sid: sessionId }, { secret, issuer: 'petcare-api', audience: 'petcare-web' });
      for (const token of [none, wrongKey, wrongAud, hs512]) {
        const r = await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
        expect(r.body.error.code).toBe('TOKEN_INVALID');
      }
      await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${valid}`).expect(200);
      // a valid signature over another user's id with this session is rejected (sub/sid mismatch)
      const other = await registerUser(app);
      const swapped = jwt.sign({ sub: other.id, sid: sessionId }, { secret, issuer: 'petcare-api', audience: 'petcare-web' });
      await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${swapped}`).expect(401);
    });

    it('requires MFA for platform administration when enforced, then step-up for sensitive actions', async () => {
      const admin = await registerUser(app, { prefix: 'mfaadmin' });
      await makePlatformAdmin(prisma, admin.id, 'PLATFORM_ADMIN');
      const prev = process.env.ADMIN_MFA_REQUIRED;
      process.env.ADMIN_MFA_REQUIRED = 'true';
      try {
        const r = await http().get('/api/v1/admin/users').set(auth(admin)).expect(403);
        expect(r.body.error.code).toBe('ADMIN_MFA_REQUIRED');
        await stepUp(app, admin); // MFA setup requires recent re-authentication (SEC-05)
        const setup = await http().post('/api/v1/auth/mfa/setup').set(auth(admin)).expect(200);
        await http().post('/api/v1/auth/mfa/enable').set(auth(admin)).send({ code: totp(setup.body.data.secret) }).expect(200);
        await http().get('/api/v1/admin/users').set(auth(admin)).expect(200);
        // step-up for MFA users needs the TOTP code as well as the password
        await http().post('/api/v1/auth/step-up').set(auth(admin)).send({ password: admin.password }).expect(401);
        // next time step: the enable code cannot be replayed (SEC-05)
        await http().post('/api/v1/auth/step-up').set(auth(admin)).send({ password: admin.password, mfaCode: totp(setup.body.data.secret, Date.now() + 30_000) }).expect(200);
      } finally {
        if (prev === undefined) delete process.env.ADMIN_MFA_REQUIRED; else process.env.ADMIN_MFA_REQUIRED = prev;
      }
    });

    it('blocks privilege escalation by clinic staff', async () => {
      const recep = await registerUser(app);
      await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinicA)).send({ email: recep.email, roles: ['RECEPTIONIST'] }).expect(201);
      const R = clinicHeaders(clinicA, recep);
      await http().post('/api/v1/clinic/staff').set(R).send({ email: recep.email, roles: ['CLINIC_ADMIN'] }).expect(403);
      await http().get('/api/v1/clinic/consultations').set(R).expect(403);
      // platform roles can never be assigned through clinic staff management
      await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinicA)).send({ email: recep.email, roles: ['SUPER_ADMIN'] }).expect(422);
      await http().get('/api/v1/admin/users').set(auth(clinicA.admin)).expect(403);
    });
  });

  describe('API1 object-level and tenant isolation', () => {
    it('denies cross-tenant access through the API (header spoofing and foreign ids)', async () => {
      const inv = (await http().post('/api/v1/clinic/invoices').set(clinicHeaders(clinicA)).send({ petId, items: [{ type: 'OTHER', description: 'A', quantity: 1, unitPrice: 10 }] }).expect(201)).body.data;
      // B's admin claims to be in clinic A
      await http().get(`/api/v1/clinic/invoices/${inv.id}`).set({ ...auth(clinicB.admin), 'X-Clinic-Id': clinicA.clinicId }).expect(403);
      // B's admin in their own clinic, asking for A's invoice id
      await http().get(`/api/v1/clinic/invoices/${inv.id}`).set(clinicHeaders(clinicB)).expect(404);
      await http().get('/api/v1/clinic/invoices').set({ ...auth(clinicB.admin), 'X-Clinic-Id': 'not-a-uuid' }).expect(400);
      // B has no relationship with the pet
      await http().get(`/api/v1/clinic/patients/${petId}`).set(clinicHeaders(clinicB)).expect(404);
    });

    it('PostgreSQL RLS hides other tenants’ rows inside a tenant transaction, even without a clinicId filter', async () => {
      await prisma.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'petcare_rls_probe') THEN CREATE ROLE petcare_rls_probe NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $$`);
      await prisma.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO petcare_rls_probe');
      await prisma.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO petcare_rls_probe');
      const a = await prisma.invoice.create({ data: { clinicId: clinicA.clinicId, number: `RLS-A-${Date.now()}`, petId, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicA.admin.id } });
      const b = await prisma.invoice.create({ data: { clinicId: clinicB.clinicId, number: `RLS-B-${Date.now()}`, petId, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicB.admin.id } });
      const asTenant = <T>(clinicId: string | null, fn: (tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0]) => Promise<T>) =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL ROLE petcare_rls_probe');
          if (clinicId) await tx.$executeRaw`SELECT set_config('app.clinic_id', ${clinicId}, true)`;
          return fn(tx);
        });
      // deliberately unscoped queries (simulating a missing clinicId filter bug)
      const seenByA = await asTenant(clinicA.clinicId, (tx) => tx.invoice.findMany({ where: { id: { in: [a.id, b.id] } }, select: { id: true } }));
      expect(seenByA.map((x) => x.id)).toEqual([a.id]);
      const updated = await asTenant(clinicA.clinicId, (tx) => tx.invoice.updateMany({ where: { id: b.id }, data: { notes: 'tampered' } }));
      expect(updated.count).toBe(0);
      await expect(asTenant(clinicA.clinicId, (tx) => tx.invoice.create({ data: { clinicId: clinicB.clinicId, number: `RLS-X-${Date.now()}`, petId, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicA.admin.id } }))).rejects.toThrow(/row-level security/i);
      // without a tenant context (owner/platform paths) access is unchanged
      const seenUnscoped = await asTenant(null, (tx) => tx.invoice.count({ where: { id: { in: [a.id, b.id] } } }));
      expect(seenUnscoped).toBe(2);
    });

    it('RLS stage 2: a clinic-scoped request carries its tenant on every query, transaction and batch automatically', async () => {
      const setting = (c: { $queryRaw: PrismaService['$queryRaw'] }) => c.$queryRaw<{ v: string | null }[]>`SELECT current_setting('app.clinic_id', true) AS v`.then((r) => r[0].v ?? '');
      const seen = await tenantScope.run({ clinicId: clinicA.clinicId }, async () => ({
        single: await setting(prisma),
        interactive: await prisma.$transaction((tx) => setting(tx)),
        batch: ((await prisma.$transaction([prisma.$queryRaw<{ v: string }[]>`SELECT current_setting('app.clinic_id', true) AS v`])) as { v: string }[][])[0][0].v,
        // a query made through the root client inside an interactive transaction is wrapped on its own connection
        nested: await prisma.$transaction(async () => setting(prisma)),
        escaped: await withoutTenant(() => setting(prisma)),
      }));
      expect(seen).toEqual({ single: clinicA.clinicId, interactive: clinicA.clinicId, batch: clinicA.clinicId, nested: clinicA.clinicId, escaped: '' });
      expect(await setting(prisma)).toBe('');
      // policies engage with no explicit set_config: only the automatic tenant from the request scope
      const a = await prisma.invoice.create({ data: { clinicId: clinicA.clinicId, number: `RLS2-A-${Date.now()}`, petId, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicA.admin.id } });
      const b = await prisma.invoice.create({ data: { clinicId: clinicB.clinicId, number: `RLS2-B-${Date.now()}`, petId, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicB.admin.id } });
      const visible = await tenantScope.run({ clinicId: clinicA.clinicId }, () => prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE petcare_rls_probe');
        return tx.invoice.findMany({ where: { id: { in: [a.id, b.id] } }, select: { id: true } });
      }));
      expect(visible.map((x) => x.id)).toEqual([a.id]);
    });

    it('RLS stage 2c: other clinics’ clinical records need an active FULL grant; writes stay own-clinic; children follow parents', async () => {
      const pet = await createPet(app, owner, 'Rls2c');
      const asTenant = <T>(clinicId: string, fn: (tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0]) => Promise<T>) =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL ROLE petcare_rls_probe');
          await tx.$executeRaw`SELECT set_config('app.clinic_id', ${clinicId}, true)`;
          return fn(tx);
        });
      const consB = await prisma.consultation.create({ data: { petId: pet.id, clinicId: clinicB.clinicId, doctorId: clinicB.doctorId, chiefComplaint: 'B visit' } });
      const invB = await prisma.invoice.create({ data: { clinicId: clinicB.clinicId, number: `RLS2C-${Date.now()}`, petId: pet.id, currency: 'GBP', subtotal: 1, discountTotal: 0, taxTotal: 0, total: 1, createdById: clinicB.admin.id, items: { create: { type: 'OTHER', description: 'x', quantity: 1, unitPrice: 1, lineTotal: 1 } } } });
      const seesB = () => asTenant(clinicA.clinicId, (tx) => tx.consultation.count({ where: { id: consB.id } }));
      expect(await seesB()).toBe(0); // no grant
      const grant = await prisma.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: clinicA.clinicId, scope: 'BASIC', grantedById: owner.id } });
      expect(await seesB()).toBe(0); // BASIC is not full history
      await prisma.medicalRecordAccess.update({ where: { id: grant.id }, data: { scope: 'FULL' } });
      expect(await seesB()).toBe(1); // owner consent: portable record, readable
      // ...but never writable by clinic A, and the doctor of clinic B still resolves (public directory data)
      expect((await asTenant(clinicA.clinicId, (tx) => tx.consultation.updateMany({ where: { id: consB.id }, data: { chiefComplaint: 'tampered' } }))).count).toBe(0);
      expect((await asTenant(clinicA.clinicId, (tx) => tx.consultation.findUnique({ where: { id: consB.id }, include: { doctor: { select: { displayName: true } } } })))?.doctor.displayName).toBeTruthy();
      await expect(asTenant(clinicA.clinicId, (tx) => tx.consultation.create({ data: { petId: pet.id, clinicId: clinicB.clinicId, doctorId: clinicB.doctorId } }))).rejects.toThrow(/row-level security/i);
      // child rows follow their parent: B's invoice items are invisible and cannot be added to by A
      expect(await asTenant(clinicA.clinicId, (tx) => tx.invoiceItem.count({ where: { invoiceId: invB.id } }))).toBe(0);
      await expect(asTenant(clinicA.clinicId, (tx) => tx.invoiceItem.create({ data: { invoiceId: invB.id, type: 'OTHER', description: 'inject', quantity: 1, unitPrice: 1, lineTotal: 1 } }))).rejects.toThrow(/row-level security/i);
      expect(await asTenant(clinicB.clinicId, (tx) => tx.invoiceItem.count({ where: { invoiceId: invB.id } }))).toBe(1);
      // revoked or expired grants close access again
      await prisma.medicalRecordAccess.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
      expect(await seesB()).toBe(0);
      await prisma.medicalRecordAccess.update({ where: { id: grant.id }, data: { revokedAt: null, expiresAt: new Date(Date.now() - 1000) } });
      expect(await seesB()).toBe(0);
      // other clinics' staff lists stay hidden
      expect(await asTenant(clinicA.clinicId, (tx) => tx.clinicMember.count({ where: { clinicId: clinicB.clinicId } }))).toBe(0);
    });

    it('never leaks the tenant setting to other requests on pooled connections, and isolates concurrent tenants', async () => {
      const tenant = app.get(TenantContext);
      const read = () => prisma.$queryRaw<{ v: string | null }[]>`SELECT current_setting('app.clinic_id', true) AS v`.then((r) => r[0].v ?? '');
      const inside = await Promise.all([
        ...Array.from({ length: 10 }, () => tenant.run(clinicA.clinicId, (tx) => tx.$queryRaw<{ v: string }[]>`SELECT current_setting('app.clinic_id', true) AS v`.then((r) => r[0].v))),
        ...Array.from({ length: 10 }, () => tenant.run(clinicB.clinicId, (tx) => tx.$queryRaw<{ v: string }[]>`SELECT current_setting('app.clinic_id', true) AS v`.then((r) => r[0].v))),
      ]);
      expect(inside.slice(0, 10).every((v) => v === clinicA.clinicId)).toBe(true);
      expect(inside.slice(10).every((v) => v === clinicB.clinicId)).toBe(true);
      const after = await Promise.all(Array.from({ length: 30 }, read));
      expect(after.every((v) => v === '')).toBe(true);
      // a failing tenant transaction rolls back and still does not leak
      await expect(tenant.run(clinicA.clinicId, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
      expect((await Promise.all(Array.from({ length: 10 }, read))).every((v) => v === '')).toBe(true);
      expect(() => tenant.run('not-a-uuid', async () => 1)).toThrow();
    });

    it('measures tenant-context overhead (performance guard)', async () => {
      const tenant = app.get(TenantContext);
      const N = 50;
      const t0 = Date.now();
      for (let i = 0; i < N; i++) await prisma.invoice.count({ where: { clinicId: clinicA.clinicId } });
      const plain = (Date.now() - t0) / N;
      const t1 = Date.now();
      for (let i = 0; i < N; i++) await tenant.run(clinicA.clinicId, (tx) => tx.invoice.count({ where: { clinicId: clinicA.clinicId } }));
      const scoped = (Date.now() - t1) / N;
      console.log(`[rls-perf] plain ${plain.toFixed(2)} ms/query, tenant-scoped ${scoped.toFixed(2)} ms/query (+${(scoped - plain).toFixed(2)} ms)`);
      expect(scoped - plain).toBeLessThan(50);
    });
  });

  describe('data integrity', () => {
    it('keeps the audit log append-only at the database level', async () => {
      const row = await prisma.auditLog.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
      await expect(prisma.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/);
      await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    });
  });

  describe('API3/API8 input handling', () => {
    it('rejects mass assignment of protected fields', async () => {
      await http().post('/api/v1/pets').set(auth(owner)).send({ name: 'Mass', speciesCode: 'DOG', primaryOwnerId: clinicA.admin.id }).expect(422);
      await http().post('/api/v1/pets').set(auth(owner)).send({ name: 'Mass', speciesCode: 'DOG', isDemo: true }).expect(422);
      await http().patch('/api/v1/auth/me').set(auth(owner)).send({ firstName: 'X', status: 'ACTIVE', emailVerifiedAt: new Date().toISOString() }).expect(422);
    });

    it('treats injection payloads as data', async () => {
      for (const q of ["' OR 1=1 --", '"; DROP TABLE users; --', '%27%20OR%201=1', '{"$gt": ""}', '\\u0000']) {
        const r = await http().get('/api/v1/clinics').query({ q }).expect(200);
        expect(Array.isArray(r.body.data)).toBe(true);
        await http().get('/api/v1/clinic/invoices').set(clinicHeaders(clinicA)).query({ q }).expect(200);
      }
      expect(await prisma.user.count()).toBeGreaterThan(0);
      await http().get(`/api/v1/pets/${encodeURIComponent("1' OR '1'='1")}`).set(auth(owner)).expect(400);
    });

    it('does not leak schema details in error responses', async () => {
      const r = await http().post('/api/v1/auth/register').send({ email: owner.email, password: 'Copper-Lantern-Fig7', firstName: 'A', lastName: 'B', acceptTerms: 'yes' }).expect(422);
      expect(JSON.stringify(r.body)).not.toMatch(/prisma|constraint|users_email|stack/i);
    });

    it('escapes user input in outgoing emails (no HTML injection)', async () => {
      const hh = (await http().get('/api/v1/households').set(auth(owner)).expect(200)).body.data[0].id;
      const evil = 'Evil <a href="https://phish.example">click</a><script>x()</script>';
      await prisma.userProfile.update({ where: { userId: owner.id }, data: { firstName: evil } });
      const to = `invitee.${Date.now()}@test.petcare.local`;
      await http().post(`/api/v1/households/${hh}/invitations`).set(auth(owner)).send({ email: to, role: 'CAREGIVER', petIds: [petId] }).expect(201);
      const dir = EmailService.mailDir();
      const files = (await fs.readdir(dir)).sort().reverse();
      let html = '';
      for (const f of files) { const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8')); if (m.to === to) { html = m.html; break; } }
      expect(html).toContain('&lt;script&gt;');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('href="https://phish.example"');
      await prisma.userProfile.update({ where: { userId: owner.id }, data: { firstName: 'Test' } });
    });

    it('confines storage keys to the storage root', () => {
      const storage = app.get(StorageService);
      expect(() => storage.localPath('../etc/passwd')).toThrow();
      expect(() => storage.localPath('../storage-test-evil/x')).toThrow();
      expect(() => storage.localPath('')).toThrow();
      expect(storage.localPath('pets/abc/file.pdf')).toContain('pets');
    });

    it('rejects tampered signed file links', async () => {
      await http().get('/api/v1/files/eyJmYWtlIjoxfQ.invalid').expect(403);
      await http().put('/api/v1/files/eyJmYWtlIjoxfQ.invalid').set('Content-Type', 'application/octet-stream').send(Buffer.from('x')).expect(403);
    });
  });

  describe('open redirect and logging', () => {
    it('only accepts same-site relative OAuth return paths', async () => {
      for (const next of ['//evil.example', '/\\evil.example', 'https://evil.example', '/ok path']) {
        const r = await http().get('/api/v1/auth/google').query({ next });
        const c = ((r.headers['set-cookie'] as unknown as string[]) ?? []).find((x) => x.startsWith('pc_oauth='));
        if (c) expect(decodeURIComponent(c)).toContain('"next":"/dashboard"');
      }
    });

    it('redacts tokens from logged URLs', () => {
      expect(redactUrl('/api/v1/files/abc.def?download=1')).toBe('/api/v1/files/[redacted]?download=1');
      expect(redactUrl('/api/v1/shared/AbC_dEf-123')).toBe('/api/v1/shared/[redacted]');
      expect(redactUrl('/api/v1/invitations/preview?token=secret123&x=1')).toBe('/api/v1/invitations/preview?token=[redacted]&x=1');
      expect(redactUrl('/api/v1/auth/google/callback?code=abc&state=def')).toBe('/api/v1/auth/google/callback?code=[redacted]&state=[redacted]');
    });
  });

  describe('API4 rate limiting', () => {
    it('enforces limits atomically in shared (Redis) storage, with blocking', async () => {
      const storage = app.get(RedisThrottlerStorage);
      const key = `test-${Date.now()}`;
      const results = await Promise.all(Array.from({ length: 6 }, () => storage.increment(key, 60_000, 3, 5_000, 'sec')));
      // exactly `limit` requests get through, even when they arrive concurrently
      expect(results.filter((r) => !r.isBlocked)).toHaveLength(3);
      expect(results.filter((r) => r.isBlocked)).toHaveLength(3);
      const after = await storage.increment(key, 60_000, 3, 5_000, 'sec');
      expect(after.isBlocked).toBe(true);
    });
  });

  describe('WebSocket access control', () => {
    const connect = (headers: Record<string, string>) => new Promise<Socket>((resolve) => {
      const s = io(url, { path: '/socket.io', transports: ['websocket'], extraHeaders: headers, reconnection: false, forceNew: true });
      s.on('connect', () => resolve(s));
      s.on('connect_error', () => resolve(s));
    });
    const waitDisconnect = (s: Socket) => new Promise<boolean>((resolve) => { if (!s.connected) return resolve(true); const t = setTimeout(() => resolve(false), 3000); s.on('disconnect', () => { clearTimeout(t); resolve(true); }); });

    it('rejects anonymous and forged sockets', async () => {
      const anon = await connect({});
      expect(await waitDisconnect(anon)).toBe(true);
      const forged = await connect({ Authorization: 'x', cookie: 'pc_at=not.a.jwt' });
      expect(await waitDisconnect(forged)).toBe(true);
    });

    it('drops sockets of revoked sessions and removes clinic rooms after membership ends', async () => {
      const staff = await registerUser(app);
      await http().post('/api/v1/clinic/staff').set(clinicHeaders(clinicA)).send({ email: staff.email, roles: ['RECEPTIONIST'] }).expect(201);
      const s = await connect({ cookie: `pc_at=${staff.token}` });
      expect(s.connected).toBe(true);
      const gw = app.get(RealtimeGateway);
      const serverSock = async () => (await gw.server.local.fetchSockets()).find((x) => x.data?.userId === staff.id);
      await new Promise((r) => setTimeout(r, 200));
      expect((await serverSock())!.rooms.has(`clinic:${clinicA.clinicId}`)).toBe(true);
      await prisma.clinicMember.updateMany({ where: { clinicId: clinicA.clinicId, userId: staff.id }, data: { status: 'DISABLED' } });
      await gw.revalidate();
      expect((await serverSock())!.rooms.has(`clinic:${clinicA.clinicId}`)).toBe(false);
      await prisma.userSession.updateMany({ where: { userId: staff.id }, data: { revokedAt: new Date() } });
      await gw.revalidate();
      expect(await waitDisconnect(s)).toBe(true);
    });
  });

  describe('sensitive admin operations', () => {
    it('audits step-up and admin changes', async () => {
      const admin = await registerUser(app, { prefix: 'auditadmin' });
      await makePlatformAdmin(prisma, admin.id, 'SUPER_ADMIN');
      await stepUp(app, admin);
      await http().put('/api/v1/admin/feature-flags/ai_assistant').set(auth(admin)).send({ enabled: true }).expect(200);
      expect(await prisma.auditLog.count({ where: { actorId: admin.id, action: { in: ['auth.step_up', 'admin.flag_update'] } } })).toBe(2);
    });
  });
});

import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { appendFileSync, promises as fs } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/infrastructure/email/email.service';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { setupApp } from '../src/setup-app';

export async function createTestApp(configure: (b: TestingModuleBuilder) => TestingModuleBuilder = (b) => b): Promise<{ app: INestApplication; prisma: PrismaService }> {
  const moduleRef = await configure(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  traceRequests(app);
  setupApp(app);
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

/**
 * Opt-in execution trace for docs/API_TEST_REPORT.md: with API_TRACE_FILE set, every request handled by a test app
 * appends "METHOD<TAB>route pattern<TAB>status". Does nothing otherwise.
 */
function traceRequests(app: INestApplication) {
  const file = process.env.API_TRACE_FILE;
  if (!file) return;
  app.use((req: { method: string; route?: { path?: string }; originalUrl: string }, res: { statusCode: number; on(e: string, f: () => void): void }, next: () => void) => {
    res.on('finish', () => appendFileSync(file, `${req.method}\t${req.route?.path ?? `UNMATCHED ${req.originalUrl.split('?')[0]}`}\t${res.statusCode}\n`));
    next();
  });
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}.${Date.now()}.${process.pid}.${counter++}@test.petcare.local`;

export interface TestUser {
  id: string;
  email: string;
  token: string;
  password: string;
}

export async function registerUser(app: INestApplication, opts: { verified?: boolean; prefix?: string } = {}): Promise<TestUser> {
  const email = uniqueEmail(opts.prefix);
  const password = 'Sup3rSecretPass';
  await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password, firstName: 'Test', lastName: 'User', timezone: 'Europe/London', acceptTerms: true }).expect(202);
  const prisma = app.get(PrismaService);
  const { id } = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  if (opts.verified !== false) await prisma.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });
  // Registration creates no session (no enumeration); sign in like a real user.
  const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password }).expect(200);
  return { id, email, token: login.body.data.accessToken, password };
}

export const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });

/** Latest email sent to an address by the log email driver. */
export async function lastEmailTo(to: string): Promise<{ subject: string; text: string } | null> {
  const dir = EmailService.mailDir();
  const files = (await fs.readdir(dir).catch(() => [])).sort().reverse();
  for (const f of files) {
    const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8')) as { to: string; subject: string; text: string };
    if (m.to === to) return m;
  }
  return null;
}

export async function createPet(app: INestApplication, u: TestUser, name = 'Rex', speciesCode = 'DOG') {
  const res = await request(app.getHttpServer()).post('/api/v1/pets').set(auth(u)).send({ name, speciesCode, dateOfBirth: '2020-01-15' }).expect(201);
  return res.body.data as { id: string; name: string };
}

/** Give a user a paid plan for tests that need more than the Free limits. */
export async function grantPlan(prisma: PrismaService, target: { userId?: string; clinicId?: string }, code: string) {
  const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code } });
  await prisma.subscription.create({ data: { planId: plan.id, ...target, status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
}

export interface TestClinic {
  clinicId: string;
  branchId: string;
  serviceId: string;
  doctorId: string;
  admin: TestUser;
}

/** Registers a clinic through the API (admin is also the vet), adds a 7-day schedule, a service, and verifies it. */
export async function createClinic(app: INestApplication, opts: { verify?: boolean; timezone?: string; name?: string } = {}): Promise<TestClinic> {
  const admin = await registerUser(app, { prefix: 'clinicadmin' });
  // fresh token so the verified flag is reflected
  const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: admin.email, password: admin.password });
  admin.token = login.body.data.accessToken;
  const tz = opts.timezone ?? 'UTC';
  const reg = await request(app.getHttpServer()).post('/api/v1/clinics').set(auth(admin)).send({
    name: opts.name ?? `Test Clinic ${Date.now()}`, legalName: 'Test Clinic Ltd', registrationNumber: 'REG-1', country: 'GB', email: 'clinic@example.com', phone: '+440000000', currency: 'GBP',
    responsibleVetName: 'Dr Test', iAmVeterinarian: true, mainBranch: { name: 'Main', addressLine1: '1 High St', city: 'Testville', country: 'GB', timezone: tz, latitude: 51.5, longitude: -0.1 },
  }).expect(201);
  const clinicId = reg.body.data.id;
  const H = { ...auth(admin), 'X-Clinic-Id': clinicId };
  const profile = await request(app.getHttpServer()).get('/api/v1/clinic/profile').set(H).expect(200);
  const branchId = profile.body.data.branches[0].id;
  await request(app.getHttpServer()).put(`/api/v1/clinic/branches/${branchId}/opening-hours`).set(H).send({ days: Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, isClosed: false, opensAt: '08:00', closesAt: '18:00' })) }).expect(200);
  await request(app.getHttpServer()).put('/api/v1/clinic/settings').set(H).send({ minLeadTimeMinutes: 0, maxAdvanceDays: 60 }).expect(200);
  const svc = await request(app.getHttpServer()).post('/api/v1/clinic/services').set(H).send({ name: 'Consultation', category: 'Consultation', durationMinutes: 30, price: 50, supportedSpecies: ['DOG', 'CAT'] }).expect(201);
  const doctors = await request(app.getHttpServer()).get('/api/v1/clinic/doctors').set(H).expect(200);
  const doctorId = doctors.body.data[0].id;
  await request(app.getHttpServer()).patch(`/api/v1/clinic/doctors/${doctorId}`).set(H).send({ acceptsOnlineBooking: true, specializations: ['General practice'] }).expect(200);
  await request(app.getHttpServer()).put(`/api/v1/clinic/doctors/${doctorId}/schedule`).set(H).send({ rows: Array.from({ length: 7 }, (_, d) => ({ branchId, dayOfWeek: d, startTime: '09:00', endTime: '17:00', breakStart: '12:00', breakEnd: '13:00', slotMinutes: 30 })) }).expect(200);
  if (opts.verify !== false) await app.get(PrismaService).clinic.update({ where: { id: clinicId }, data: { verificationStatus: 'VERIFIED', verifiedAt: new Date() } });
  return { clinicId, branchId, serviceId: svc.body.data.id, doctorId, admin };
}

export const clinicHeaders = (c: { admin: TestUser; clinicId: string }, user?: TestUser) => ({ ...auth(user ?? c.admin), 'X-Clinic-Id': c.clinicId });

export async function makePlatformAdmin(prisma: PrismaService, userId: string, code: 'SUPER_ADMIN' | 'PLATFORM_ADMIN' | 'CLINICAL_REVIEWER' = 'SUPER_ADMIN') {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  await prisma.userRole.create({ data: { userId, roleId: role.id } });
}

/** Re-authenticates the user's session for @RequireStepUp endpoints (valid 10 minutes). */
export async function stepUp(app: INestApplication, u: TestUser) {
  await request(app.getHttpServer()).post('/api/v1/auth/step-up').set(auth(u)).send({ password: u.password }).expect(200);
}

import { INestApplication } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { collectRoutes, RouteInfo, routeKey } from '../route-inventory';
import { synthesizeBody } from '../request-bodies';
import { bolaScope } from '../authz-policy';
import { addDaysIso } from '../../src/common/utils/time';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, grantPlan, lastEmailTo, registerUser, TestClinic, TestUser } from '../utils';

/**
 * Object-level authorization (BOLA / IDOR) sweep across users and tenants (Phase 4, docs/API_TEST_MATRIX.md).
 *
 * Victims: owner A (with a pet shared FULL with clinic A) and clinic A. Every resource they own is created through the API.
 * Attackers: owner B, a verified stranger; and the admin of clinic B, a fully privileged member of a different clinic.
 * For every route that addresses a resource (path parameter or id in the body), the attacker sends a **valid** request
 * (body synthesized from the DTO's validation rules, ids pointing at the victim's resources) and must get 403 or 404.
 * Proof that the denial is about identity, not a missing fixture: the victim gets a non-denial answer on the same GET,
 * and a database fingerprint taken before and after the attacker sweep is unchanged (nothing was modified).
 */

type Ids = Record<string, string>;
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** Tables that may legitimately change while the attackers are refused (logs, sessions, queues, rate limiting). */
const VOLATILE = new Set(['_prisma_migrations', 'audit_logs', 'login_events', 'user_sessions', 'refresh_tokens', 'idempotency_keys', 'outbox_events', 'notifications', 'notification_deliveries', 'outbound_emails', 'reminders']);

describe('Resource isolation sweep (BOLA)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: RouteInfo[];
  let ownerA: TestUser;
  let ownerB: TestUser;
  let clinicA: TestClinic;
  let clinicB: TestClinic;
  const ownerIds: Ids = {};
  const clinicIds: Ids = {};
  const http = () => request(app.getHttpServer());

  const call = (method: string, path: string, headers: Record<string, string>, body?: object) => {
    const req = http()[method.toLowerCase() as Method](`/api/v1${path}`).set({ 'Idempotency-Key': randomUUID(), ...headers });
    return method === 'GET' || method === 'DELETE' ? req : req.send(body ?? {});
  };
  /** Runs a fixture-creating request as the victim and returns the created id. */
  async function make(path: string, headers: Record<string, string>, body: object, pick = (d: { id: string }) => d.id): Promise<string> {
    const res = await call('POST', path, headers, body);
    if (res.status >= 300) throw new Error(`fixture ${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 400)}`);
    return pick(res.body.data);
  }
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  /** A complete upload (init → PUT to the signed URL → complete), so downloads have a real version. */
  async function upload(route: string, initPath: string, completePath: (id: string) => string, headers: Record<string, string>): Promise<string> {
    const body = { ...synthesizeBody(routeBody(route)), fileName: 'victim.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') };
    const init = await call('POST', initPath, headers, body);
    if (init.status >= 300) throw new Error(`fixture ${initPath} → ${init.status} ${JSON.stringify(init.body).slice(0, 400)}`);
    await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
    const id = init.body.data.document.id as string;
    await call('POST', completePath(id), headers, {}).expect(200);
    return id;
  }
  const bodyFor = (r: RouteInfo, ids: Ids) => {
    const b = synthesizeBody(r.bodyType);
    // Point every id-like field in the body at the victim's resources.
    for (const k of Object.keys(b)) if (ids[k]) b[k] = ids[k];
    return b;
  };

  async function fingerprint(): Promise<string> {
    const tables = (await prisma.$queryRawUnsafe<{ t: string }[]>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)).map((r) => r.t).filter((t) => !VOLATILE.has(t));
    const parts: string[] = [];
    for (const t of tables) {
      const [row] = await prisma.$queryRawUnsafe<{ h: string | null }[]>(`SELECT md5(string_agg(md5(x::text), '' ORDER BY md5(x::text))) AS h FROM "${t}" x`);
      parts.push(`${t}:${row.h ?? '-'}`);
    }
    return parts.join('\n');
  }

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    routes = collectRoutes(app);
    clinicA = await createClinic(app, { name: `Victim Clinic ${Date.now()}` });
    clinicB = await createClinic(app, { name: `Attacker Clinic ${Date.now()}` });
    await grantPlan(prisma, { clinicId: clinicA.clinicId }, 'CLINIC_PROFESSIONAL');
    ownerA = await registerUser(app, { prefix: 'victim' });
    ownerB = await registerUser(app, { prefix: 'attacker' });
    await grantPlan(prisma, { userId: ownerA.id }, 'PREMIUM');
    const A = auth(ownerA);
    const CA = clinicHeaders(clinicA);
    const pet = await createPet(app, ownerA, 'Victim pet');
    const petId = pet.id;
    Object.assign(ownerIds, { petId, clinicId: clinicA.clinicId });
    await call('POST', `/pets/${petId}/clinic-access`, A, { clinicId: clinicA.clinicId, scope: 'FULL' }).expect(201);

    // ── Owner A's resources ───────────────────────────────────────────────
    ownerIds.allergy = await make(`/pets/${petId}/allergies`, A, { allergen: 'Chicken' });
    ownerIds.condition = await make(`/pets/${petId}/conditions`, A, { name: 'Otitis' });
    ownerIds.identifier = await make(`/pets/${petId}/identifiers`, A, { type: 'TATTOO', value: `T-${Date.now()}` });
    ownerIds.insurance = await make(`/pets/${petId}/insurance`, A, { provider: 'Insurer', policyNumber: 'P-1' });
    ownerIds.contact = await make(`/pets/${petId}/emergency-contacts`, A, { name: 'Neighbour', phone: '+440000001' });
    ownerIds.recordId = await make(`/pets/${petId}/medical-records`, A, { recordType: 'NOTE', title: 'Victim note', occurredAt: new Date().toISOString() });
    ownerIds.vaccination = await make(`/pets/${petId}/vaccinations`, A, { vaccineName: 'Rabies', administeredAt: new Date().toISOString().slice(0, 10) });
    const med = (await call('POST', `/pets/${petId}/medications`, A, { items: [{ medicationName: 'Omega oil', dosage: '1 capsule', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: new Date().toISOString().slice(0, 10), durationDays: 30 }] })).body.data;
    if (!med?.id) throw new Error(`fixture medications: ${JSON.stringify(med)}`);
    ownerIds.prescriptionId = med.id;
    ownerIds.scheduleId = (await prisma.medicationSchedule.findFirstOrThrow({ where: { petId, prescriptionItemId: { in: (await prisma.prescriptionItem.findMany({ where: { prescriptionId: med.id }, select: { id: true } })).map((i) => i.id) } } })).id;
    ownerIds.weight = await make(`/pets/${petId}/weight`, A, { weightKg: 20, measuredAt: new Date().toISOString() });
    ownerIds.activity = await make(`/pets/${petId}/activity`, A, synthesizeBody(routeBody('POST /pets/:petId/activity')));
    ownerIds.grooming = await make(`/pets/${petId}/grooming`, A, synthesizeBody(routeBody('POST /pets/:petId/grooming')));
    ownerIds.dental = await make(`/pets/${petId}/dental`, A, synthesizeBody(routeBody('POST /pets/:petId/dental')));
    ownerIds.feedingPlan = await make(`/pets/${petId}/feeding-plans`, A, synthesizeBody(routeBody('POST /pets/:petId/feeding-plans')));
    ownerIds.documentId = await upload('POST /pets/:petId/documents', `/pets/${petId}/documents`, (id) => `/documents/${id}/versions/1/complete`, A);
    const households = (await call('GET', '/households', A).expect(200)).body.data as { id: string }[];
    ownerIds.household = households[0].id;
    const member = await registerUser(app, { prefix: 'member' });
    await call('POST', `/households/${ownerIds.household}/invitations`, A, { email: member.email, role: 'CAREGIVER', petIds: [petId], permissions: ['VIEW_PET_PROFILE'] }).expect(201);
    const token = decodeURIComponent(/token=([^\s&]+)/.exec((await lastEmailTo(member.email))!.text)![1]);
    await call('POST', '/invitations/accept', auth(member), { token }).expect(200);
    ownerIds.userId = member.id;
    ownerIds.invitation = await make(`/households/${ownerIds.household}/invitations`, A, { email: `pending.${Date.now()}@test.petcare.local`, role: 'CAREGIVER', petIds: [petId], permissions: ['VIEW_PET_PROFILE'] });
    ownerIds.careAssignment = await make(`/pets/${petId}/care-assignments`, A, { ...synthesizeBody(routeBody('POST /pets/:petId/care-assignments')), userId: member.id });
    ownerIds.ticket = await make('/support/tickets', A, { subject: 'Victim ticket', category: 'OTHER', body: 'Please help with my account' });
    ownerIds.notification = (await prisma.notification.create({ data: { userId: ownerA.id, category: 'SYSTEM', title: 'Victim', body: 'Private', dedupeKey: `sweep:${randomUUID()}` } })).id;
    ownerIds.aiConversation = (await prisma.aiConversation.create({ data: { userId: ownerA.id, petId, title: 'Victim chat' } })).id;

    // ── Appointment, consultation and clinic A's resources ──────────────
    const day = addDaysIso(new Date().toISOString().slice(0, 10), 1);
    const av = await call('GET', `/clinics/${clinicA.clinicId}/availability?branchId=${clinicA.branchId}&serviceId=${clinicA.serviceId}&from=${day}&days=5`, {}).expect(200);
    const slots = av.body.data.days.flatMap((d: { slots: { startAt: string }[] }) => d.slots);
    const book = (startAt: string) => http().post('/api/v1/appointments').set(A).set('Idempotency-Key', randomUUID()).send({ petId, clinicId: clinicA.clinicId, branchId: clinicA.branchId, serviceId: clinicA.serviceId, startAt, reason: 'Victim visit' }).expect(201);
    ownerIds.appointmentId = (await book(slots[0].startAt)).body.data.id;
    const done = (await book(slots[1].startAt)).body.data.id;
    await call('POST', `/clinic/appointments/${done}/confirm`, CA).expect(200);
    await prisma.appointment.update({ where: { id: done }, data: { startAt: new Date(Date.now() + 3_600_000), endAt: new Date(Date.now() + 5_400_000) } });
    await call('POST', `/appointments/${done}/check-in`, CA).expect(200);
    const consultation = await make('/clinic/consultations', CA, { appointmentId: done });
    Object.assign(clinicIds, { petId, clinicId: clinicA.clinicId, appointmentId: done, consultationId: consultation });
    clinicIds.diagnosisId = await make(`/clinic/consultations/${consultation}/diagnoses`, CA, { name: 'Victim diagnosis' });
    clinicIds.treatmentId = await make(`/clinic/consultations/${consultation}/treatments`, CA, synthesizeBody(routeBody('POST /clinic/consultations/:id/treatments')));
    clinicIds.prescriptionId = await make('/prescriptions', CA, { petId, consultationId: consultation, items: [{ medicationName: 'Meloxicam', dosage: '1 ml', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: new Date().toISOString().slice(0, 10), durationDays: 5, refillsAllowed: 1 }] });
    await call('POST', `/clinic/consultations/${consultation}/sign`, CA).expect(200);
    await call('POST', `/appointments/${done}/review`, A, { rating: 5, body: 'Kind and thorough team, thank you!' }).expect(201);
    clinicIds.review = (await prisma.review.findFirstOrThrow({ where: { appointmentId: done } })).id;
    ownerIds.review = clinicIds.review;
    clinicIds.orderId = await make('/lab-orders', CA, { petId, items: [{ testType: 'BLOOD', testName: 'Victim panel' }] });
    clinicIds.resultId = await make(`/pets/${petId}/lab-results`, A, synthesizeBody(routeBody('POST /pets/:petId/lab-results')));
    ownerIds.resultId = clinicIds.resultId;
    clinicIds.invoiceId = await make('/clinic/invoices', CA, { petId, items: [{ type: 'OTHER', description: 'Victim item', quantity: 1, unitPrice: 10 }] });
    ownerIds.invoiceId = clinicIds.invoiceId;
    await call('POST', `/clinic/invoices/${clinicIds.invoiceId}/issue`, CA).expect(200);
    clinicIds.inventory = await make('/clinic/inventory', CA, { sku: `V-${Date.now()}`, name: 'Victim stock', category: 'MEDICATION', unit: 'box', reorderLevel: 1, unitPrice: 2 });
    await call('POST', `/clinic/inventory/${clinicIds.inventory}/receive`, CA, { lotNumber: 'L1', quantity: 5, expiryDate: '2031-01-01' }).expect(201);
    const rx = (await call('GET', `/clinic/prescriptions/${clinicIds.prescriptionId}`, CA).expect(200)).body.data;
    const pharmacist = await registerUser(app, { prefix: 'pharmacist' });
    await call('POST', '/clinic/staff', CA, { email: pharmacist.email, roles: ['PHARMACIST'] }).expect(201);
    clinicIds.pharmacyOrder = await make('/clinic/pharmacy/orders', clinicHeaders(clinicA, pharmacist), { prescriptionId: rx.id, prescriptionItemId: rx.items[0].id, inventoryItemId: clinicIds.inventory, quantity: 1 });
    clinicIds.documentId = await upload('POST /clinic/patients/:petId/documents', `/clinic/patients/${petId}/documents`, (id) => `/clinic/documents/${id}/versions/1/complete`, CA);
    clinicIds.verificationDoc = await upload('POST /clinic/verification/documents', '/clinic/verification/documents', (id) => `/clinic/verification/documents/${id}/versions/1/complete`, CA);
    clinicIds.vaccination = await make(`/clinic/patients/${petId}/vaccinations`, CA, { vaccineName: 'Leptospirosis', administeredAt: new Date().toISOString().slice(0, 10) });
    clinicIds.branch = await make('/clinic/branches', CA, synthesizeBody(routeBody('POST /clinic/branches')));
    clinicIds.holiday = await make('/clinic/holidays', CA, synthesizeBody(routeBody('POST /clinic/holidays')));
    clinicIds.department = await make('/clinic/departments', CA, { name: `Dept ${Date.now()}` });
    clinicIds.service = clinicA.serviceId;
    clinicIds.doctor = clinicA.doctorId;
    clinicIds.doctorId = clinicA.doctorId;
    clinicIds.leaveId = await make(`/clinic/doctors/${clinicA.doctorId}/leave`, CA, { startAt: new Date(Date.now() + 40 * 86_400_000).toISOString(), endAt: new Date(Date.now() + 41 * 86_400_000).toISOString() }, (d) => (d as unknown as { leave: { id: string } }).leave.id);
    const staffUser = await registerUser(app, { prefix: 'staff' });
    clinicIds.staff = await make('/clinic/staff', CA, { email: staffUser.email, roles: ['RECEPTIONIST'] });
    ownerIds.conversation = await make('/conversations', A, { clinicId: clinicA.clinicId, subject: 'Victim thread', body: 'Private message' });
    clinicIds.conversation = ownerIds.conversation;
    const attach = async (base: string, headers: Record<string, string>) => {
      const init = await call('POST', `${base}/attachments`, headers, { fileName: 'victim.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') });
      if (init.status >= 300) throw new Error(`fixture ${base}/attachments → ${init.status} ${JSON.stringify(init.body).slice(0, 400)}`);
      await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
      const id = init.body.data.attachment.id as string;
      await call('POST', `${base}/attachments/${id}/complete`, headers, {}).expect(200);
      return id;
    };
    ownerIds.attachmentId = await attach(`/conversations/${ownerIds.conversation}`, A);
    clinicIds.attachmentId = await attach(`/clinic/conversations/${clinicIds.conversation}`, CA);
    // AI import fixtures are inserted directly: the extractor needs an API key the sweep does not have.
    const imp = await prisma.recordImport.create({ data: { petId, documentId: ownerIds.documentId, requestedById: ownerA.id, status: 'READY_FOR_REVIEW', suggestions: { create: { kind: 'ALLERGY', data: { allergen: 'Victim allergen' } } } }, include: { suggestions: true } });
    ownerIds.importId = imp.id;
    ownerIds.suggestionId = imp.suggestions[0].id;
    ownerIds.exportId = await make('/account/export', A, {});
    ownerIds.planId = await make(`/pets/${petId}/preventive-care`, A, { kind: 'DEWORMING', productName: 'Victim wormer', intervalDays: 90, lastGivenAt: new Date(Date.now() - 86_400_000).toISOString() });
    ownerIds.doseId = (await prisma.preventiveDose.findFirstOrThrow({ where: { planId: ownerIds.planId } })).id;
    ownerIds.linkId = await make(`/pets/${petId}/share-links`, A, { label: 'Victim vet' });
    // A pending ownership transfer from A (created last: it does not block the other fixtures).
    // (On a second pet: a pet with upcoming appointments cannot be transferred.)
    const second = await createPet(app, ownerA, 'Victim pet two');
    ownerIds.transfer = await make(`/pets/${second.id}/transfers`, A, { email: `recipient.${Date.now()}@test.petcare.local` });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });

  function routeBody(key: string) {
    const r = routes.find((x) => routeKey(x) === key);
    if (!r) throw new Error(`unknown route ${key}`);
    return r.bodyType;
  }

  /** Maps the :id of a route to the matching victim resource, by the route's path. */
  const ID_BY_PATH: [RegExp, string][] = [
    [/^\/pets\/:petId\/allergies\/:id/, 'allergy'], [/^\/pets\/:petId\/conditions\/:id/, 'condition'], [/^\/pets\/:petId\/identifiers\/:id/, 'identifier'],
    [/^\/pets\/:petId\/insurance\/:id/, 'insurance'], [/^\/pets\/:petId\/emergency-contacts\/:id/, 'contact'],
    [/^\/vaccinations\/:id/, 'vaccination'], [/^\/weight-logs\/:id/, 'weight'], [/^\/activity-logs\/:id/, 'activity'], [/^\/grooming-logs\/:id/, 'grooming'],
    [/^\/dental-logs\/:id/, 'dental'], [/^\/feeding-plans\/:id/, 'feedingPlan'], [/^\/households\/:id/, 'household'], [/^\/household-invitations\/:id/, 'invitation'],
    [/^\/care-assignments\/:id/, 'careAssignment'], [/^\/pet-transfers\/:id/, 'transfer'], [/^\/support\/tickets\/:id/, 'ticket'], [/^\/notifications\/:id/, 'notification'],
    [/^\/assistant\/conversations\/:id/, 'aiConversation'], [/^\/conversations\/:id/, 'conversation'], [/^\/reviews\/:id/, 'review'], [/^\/exports\/:id/, 'exportId'],
    [/^\/clinic\/consultations\/:id/, 'consultationId'], [/^\/clinic\/branches\/:id/, 'branch'], [/^\/clinic\/holidays\/:id/, 'holiday'], [/^\/clinic\/departments\/:id/, 'department'],
    [/^\/clinic\/services\/:id/, 'service'], [/^\/clinic\/staff\/:id/, 'staff'], [/^\/clinic\/doctors\/:id/, 'doctor'], [/^\/clinic\/inventory\/:id/, 'inventory'],
    [/^\/clinic\/pharmacy\/orders\/:id/, 'pharmacyOrder'], [/^\/clinic\/reviews\/:id/, 'review'], [/^\/clinic\/conversations\/:id/, 'conversation'], [/^\/clinic\/vaccinations\/:id/, 'vaccination'],
  ];
  const DOC_FOR: [RegExp, string][] = [[/^\/clinic\/verification\/documents/, 'verificationDoc']];
  function resolve(r: RouteInfo, ids: Ids): string | null {
    let unresolved = false;
    const path = r.path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
      if (name === 'version') return '1';
      if (name === 'action') return 'confirm';
      if (name === 'id') {
        const hit = ID_BY_PATH.find(([re]) => re.test(r.path));
        const v = hit && ids[hit[1]];
        if (!v) unresolved = true;
        return v ?? 'x';
      }
      if (name === 'documentId') {
        const hit = DOC_FOR.find(([re]) => re.test(r.path));
        const v = ids[hit ? hit[1] : 'documentId'];
        if (!v) unresolved = true;
        return v ?? 'x';
      }
      if (!ids[name]) unresolved = true;
      return ids[name] ?? 'x';
    });
    return unresolved ? null : path;
  }

  const sweep = (scope: 'owner' | 'clinic') => routes.filter((r) => bolaScope(r) === scope);

  it.each(['owner', 'clinic'] as const)('every %s route that addresses a resource is swept or explicitly excluded', (scope) => {
    const ids = scope === 'owner' ? ownerIds : clinicIds;
    const unresolved = sweep(scope).filter((r) => r.path.includes(':') && !resolve(r, ids)).map(routeKey);
    expect(unresolved).toEqual([]);
  });

  it('refuses owner B every owner route that targets owner A\'s resources (403/404), and changes nothing', async () => {
    const before = await fingerprint();
    const leaks: string[] = [];
    let swept = 0;
    for (const r of sweep('owner')) {
      const path = resolve(r, ownerIds) ?? r.path;
      const res = await call(r.method, path, auth(ownerB), bodyFor(r, ownerIds));
      swept++;
      if (![403, 404].includes(res.status)) leaks.push(`${routeKey(r)} → ${res.status} ${JSON.stringify(res.body).slice(0, 160)}`);
    }
    expect(leaks).toEqual([]);
    expect(await fingerprint()).toBe(before);
    expect(swept).toBeGreaterThan(60);
  });

  it('refuses clinic B\'s admin every clinic route that targets clinic A\'s resources (403/404), and changes nothing', async () => {
    const before = await fingerprint();
    const leaks: string[] = [];
    let swept = 0;
    const B = clinicHeaders(clinicB);
    for (const r of sweep('clinic')) {
      const path = (resolve(r, clinicIds) ?? r.path).replace(clinicA.clinicId, clinicA.clinicId);
      const res = await call(r.method, path, B, bodyFor(r, clinicIds));
      swept++;
      if (![403, 404].includes(res.status)) leaks.push(`${routeKey(r)} → ${res.status} ${JSON.stringify(res.body).slice(0, 160)}`);
    }
    expect(leaks).toEqual([]);
    expect(await fingerprint()).toBe(before);
    expect(swept).toBeGreaterThan(40);
  });

  it('lets the victims read the same resources (control: the denials above are about identity)', async () => {
    const wrong: string[] = [];
    for (const [scope, headers, ids] of [['owner', auth(ownerA), ownerIds], ['clinic', clinicHeaders(clinicA), clinicIds]] as const) {
      for (const r of sweep(scope).filter((x) => x.method === 'GET')) {
        const path = resolve(r, ids);
        if (!path) continue;
        const res = await call('GET', path, headers);
        if ([401, 403, 404].includes(res.status)) wrong.push(`${scope} ${routeKey(r)} → ${res.status} ${JSON.stringify(res.body).slice(0, 160)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, makePlatformAdmin, registerUser, stepUp, TestClinic, TestUser } from '../utils';

/**
 * Drug-interaction framework. All substance names are synthetic (no real drug pairs), and the data stands in for a
 * licensed source: PetCare itself contains none.
 */
describe('Drug-interaction checks (licensed, reviewed data only)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let importer: TestUser;
  let reviewer: TestUser;
  let platformAdmin: TestUser;
  let clinic: TestClinic;
  let owner: TestUser;
  let petId: string;
  let sourceId: string;
  const SOURCE = 'Synthetic test source';
  const http = () => request(app.getHttpServer());
  const today = () => new Date().toISOString().slice(0, 10);
  const item = (medicationName: string, activeIngredient?: string) => ({ medicationName, activeIngredient, dosage: 'As directed', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: today(), durationDays: 5 });
  const prescribe = (items: unknown[], extra: Record<string, unknown> = {}) => http().post('/api/v1/prescriptions').set(clinicHeaders(clinic)).send({ petId, items, ...extra });
  const check = (items: { medicationName: string; activeIngredient?: string }[]) => http().post(`/api/v1/clinic/pets/${petId}/interaction-check`).set(clinicHeaders(clinic)).send({ items: items.map(({ medicationName, activeIngredient }) => ({ medicationName, activeIngredient })) });
  const rows = [
    { substanceA: 'Testazepam', substanceB: 'Examplomycin', severity: 'MAJOR', species: ['DOG'], summary: 'Synthetic: combined use raises the example marker.', management: 'Synthetic: monitor the example marker.', citation: 'Synthetic Formulary 2026, §1.1' },
    { substanceA: 'testazepam', substanceB: 'placebonil', severity: 'MINOR', summary: 'Synthetic: minor example effect.', citation: 'Synthetic Formulary 2026, §1.2' },
    { substanceA: 'examplomycin', substanceB: 'sampleprofen', severity: 'MODERATE', species: ['CAT'], summary: 'Synthetic: cats only.', citation: 'Synthetic Formulary 2026, §1.3' },
  ];

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await prisma.drugInteractionSource.updateMany({ where: { name: SOURCE }, data: { isActive: false } });
    importer = await registerUser(app); await makePlatformAdmin(prisma, importer.id, 'SUPER_ADMIN');
    reviewer = await registerUser(app); await makePlatformAdmin(prisma, reviewer.id, 'CLINICAL_REVIEWER');
    platformAdmin = await registerUser(app); await makePlatformAdmin(prisma, platformAdmin.id, 'PLATFORM_ADMIN');
    clinic = await createClinic(app);
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Checked')).id;
    await http().post(`/api/v1/pets/${petId}/clinic-access`).set(auth(owner)).send({ clinicId: clinic.clinicId, scope: 'FULL' }).expect(201);
  });
  afterAll(async () => {
    await prisma?.drugInteractionSource.updateMany({ where: { name: SOURCE }, data: { isActive: false } });
    await app?.close();
  });

  it('ships empty: prescribing works and the check says no data is loaded', async () => {
    const r = (await check([item('Testazepam'), item('Examplomycin')]).expect(200)).body.data;
    expect(r).toMatchObject({ dataLoaded: false, warnings: [] });
    expect(r.disclaimer).toMatch(/do not replace clinical judgement/);
  });

  it('import needs catalog rights and step-up; rows start pending and never warn while pending', async () => {
    const body = { source: { name: SOURCE, version: `v${Date.now()}`, licenceReference: 'TEST-LICENCE-0001', licensee: 'PetCare test', effectiveDate: '2026-01-01' }, interactions: rows };
    await http().post('/api/v1/admin/drug-interactions/sources').set(auth(owner)).send(body).expect(403);
    await http().post('/api/v1/admin/drug-interactions/sources').set(auth(reviewer)).send(body).expect(403);
    expect((await http().post('/api/v1/admin/drug-interactions/sources').set(auth(importer)).send(body).expect(403)).body.error.code).toBe('STEP_UP_REQUIRED');
    await stepUp(app, importer);
    const s = (await http().post('/api/v1/admin/drug-interactions/sources').set(auth(importer)).send(body).expect(201)).body.data;
    sourceId = s.id;
    expect(s).toMatchObject({ imported: 3, status: 'PENDING_REVIEW' });
    const listed = (await http().get('/api/v1/admin/drug-interactions/sources').set(auth(importer)).expect(200)).body.data;
    expect(listed.find((x: { id: string }) => x.id === sourceId)).toMatchObject({ licenceReference: 'TEST-LICENCE-0001', isActive: true, _count: { interactions: 3 } });
    await http().get('/api/v1/admin/drug-interactions/sources').set(auth(reviewer)).expect(403);
    await http().post('/api/v1/admin/drug-interactions/sources').set(auth(importer)).send(body).expect(409);
    await http().post('/api/v1/admin/drug-interactions/sources').set(auth(importer)).send({ ...body, source: { ...body.source, version: 'dup' }, interactions: [rows[0], { ...rows[0], substanceA: 'EXAMPLOMYCIN', substanceB: 'testazepam' }] }).expect(422);
    expect((await check([item('Testazepam'), item('Examplomycin')]).expect(200)).body.data.warnings).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: 'drug_interactions.import', entityId: sourceId } })).toBe(1);
  });

  it('only a clinical reviewer other than the importer can approve; platform admins cannot review', async () => {
    const pending = (await http().get('/api/v1/admin/drug-interactions').query({ reviewStatus: 'PENDING_REVIEW', sourceId }).set(auth(reviewer)).expect(200)).body.data;
    expect(pending).toHaveLength(3);
    const [major] = pending.filter((r: { severity: string }) => r.severity === 'MAJOR');
    const sign = { decision: 'APPROVED', reviewerName: 'Dr Test Reviewer', reviewerCredentials: 'DVM (test)' };
    await http().get('/api/v1/admin/drug-interactions').set(auth(platformAdmin)).expect(403);
    await stepUp(app, importer);
    expect((await http().post(`/api/v1/admin/drug-interactions/${major.id}/review`).set(auth(importer)).send(sign).expect(403)).body.error.message).toMatch(/someone other than/);
    expect((await http().post(`/api/v1/admin/drug-interactions/${major.id}/review`).set(auth(reviewer)).send(sign).expect(403)).body.error.code).toBe('STEP_UP_REQUIRED');
    await stepUp(app, reviewer);
    await http().post(`/api/v1/admin/drug-interactions/${major.id}/review`).set(auth(reviewer)).send(sign).expect(200);
    await http().post(`/api/v1/admin/drug-interactions/${major.id}/review`).set(auth(reviewer)).send(sign).expect(409);
    for (const r of pending.filter((x: { severity: string }) => x.severity !== 'MAJOR')) {
      await http().post(`/api/v1/admin/drug-interactions/${r.id}/review`).set(auth(reviewer)).send(r.severity === 'MINOR' ? { ...sign, decision: 'REJECTED', note: 'Not applicable' } : sign).expect(200);
    }
    // The database refuses an approval by the importer even if the API were bypassed.
    await expect(prisma.drugInteraction.update({ where: { id: major.id }, data: { reviewedById: importer.id, importedById: importer.id } })).rejects.toThrow();
  });

  it('warns with source, citation and reviewer; rejected rows and other species never warn; matching is exact', async () => {
    const r = (await check([item(' TESTAZEPAM '), item('Examplomycin'), item('Placebonil'), item('Sampleprofen')]).expect(200)).body.data;
    expect(r.dataLoaded).toBe(true);
    expect(r.warnings).toHaveLength(1); // MINOR was rejected; MODERATE is cats only
    expect(r.warnings[0]).toMatchObject({ severity: 'MAJOR', blocking: true, substances: ['examplomycin', 'testazepam'], citation: 'Synthetic Formulary 2026, §1.1', source: { name: SOURCE, licenceReference: 'TEST-LICENCE-0001' }, reviewedBy: { name: 'Dr Test Reviewer', credentials: 'DVM (test)' } });
    expect((await check([item('Testazepam-XR'), item('Examplomycin')]).expect(200)).body.data.warnings).toEqual([]);
    // Active ingredient counts too.
    expect((await check([item('Brandname A', 'testazepam'), item('Examplomycin')]).expect(200)).body.data.warnings).toHaveLength(1);
  });

  it('a major interaction blocks prescribing until acknowledged with a reason, which is stored and audited', async () => {
    const blocked = await prescribe([item('Testazepam'), item('Examplomycin')]).expect(409);
    expect(blocked.body.error.code).toBe('INTERACTION_ACKNOWLEDGEMENT_REQUIRED');
    const ids = blocked.body.error.details.warnings.map((w: { interactionId: string }) => w.interactionId);
    expect(await prisma.prescription.count({ where: { petId } })).toBe(0);
    await prescribe([item('Testazepam'), item('Examplomycin')], { interactionAcknowledgement: { reason: 'short', interactionIds: ids } }).expect(422);
    await prescribe([item('Testazepam'), item('Examplomycin')], { interactionAcknowledgement: { reason: 'Benefit outweighs the risk; monitoring arranged.', interactionIds: [] } }).expect(409);
    const rx = (await prescribe([item('Testazepam'), item('Examplomycin')], { interactionAcknowledgement: { reason: 'Benefit outweighs the risk; monitoring arranged.', interactionIds: ids } }).expect(201)).body.data;
    const stored = await prisma.prescription.findUniqueOrThrow({ where: { id: rx.id } });
    expect(stored.interactionCheck).toMatchObject({ dataLoaded: true, warnings: [{ severity: 'MAJOR' }], acknowledgement: { reason: 'Benefit outweighs the risk; monitoring arranged.', interactionIds: ids, by: clinic.admin.id } });
    expect(await prisma.auditLog.count({ where: { action: 'prescription.interaction_override', entityId: rx.id } })).toBe(1);
  });

  it("checks new items against the pet's active medications, and stops when the source is deactivated", async () => {
    const r = (await check([item('Examplomycin')]).expect(200)).body.data;
    expect(r.warnings[0].between).toMatchObject({ withExisting: true });
    await prescribe([item('Examplomycin')]).expect(409);
    await stepUp(app, importer);
    await http().post(`/api/v1/admin/drug-interactions/sources/${sourceId}/active`).set(auth(importer)).send({ isActive: false }).expect(200);
    expect((await check([item('Examplomycin')]).expect(200)).body.data.warnings).toEqual([]);
    await prescribe([item('Examplomycin')]).expect(201);
  });

  it('other clinics and owners cannot use the clinic check', async () => {
    const other = await createClinic(app);
    await http().post(`/api/v1/clinic/pets/${petId}/interaction-check`).set(clinicHeaders(other)).send({ items: [{ medicationName: 'Testazepam' }] }).expect((r) => expect([403, 404]).toContain(r.status));
    await http().post(`/api/v1/clinic/pets/${petId}/interaction-check`).set(auth(owner)).send({ items: [{ medicationName: 'Testazepam' }] }).expect((r) => expect([400, 403]).toContain(r.status));
  });
});

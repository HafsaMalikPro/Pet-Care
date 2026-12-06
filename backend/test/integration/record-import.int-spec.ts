import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { RawExtracted, RecordExtractor } from '../../src/modules/record-import/record-extractor';
import { auth, createPet, createTestApp, registerUser, TestUser } from '../utils';

const blank: RawExtracted = { kind: '', excerpt: '', date: null, vaccineName: null, nextDueDate: null, medicationName: null, strength: null, dosageAsWritten: null, allergen: null, reaction: null, severity: null, conditionName: null, conditionStatus: null, weightKg: null, laboratory: null, analytes: null, title: null, summary: null };
const item = (o: Partial<RawExtracted>): RawExtracted => ({ ...blank, ...o });

/** A test double of the model: no network, fixed output (including junk the pipeline must drop). */
class FakeExtractor extends RecordExtractor {
  enabled = true;
  model = 'fake-extractor';
  calls: { mimeType: string; bytes: number }[] = [];
  output: RawExtracted[] = [
    item({ kind: 'VACCINATION', excerpt: 'Rabies 3yr given 2024-03-05, next due 2027-03-05', vaccineName: 'Rabies 3yr', date: '2024-03-05', nextDueDate: '2027-03-05' }),
    item({ kind: 'ALLERGY', excerpt: 'Allergic to chicken (itching)', allergen: 'Chicken', reaction: 'Itching', severity: 'MILD' }),
    item({ kind: 'WEIGHT', excerpt: 'Wt 12.4 kg', weightKg: 12.4, date: '2024-03-05' }),
    item({ kind: 'MEDICATION', excerpt: 'Testamycin 50 mg 1 tab BID x 7d', medicationName: 'Testamycin', strength: '50 mg', dosageAsWritten: '1 tab BID x 7d' }), // no date: needs the owner
    item({ kind: 'LAB_RESULT', excerpt: 'ALT 45 U/L (10-100)', date: '2024-03-05', laboratory: 'Example Lab', analytes: [{ name: 'ALT', value: '45', unit: 'U/L', referenceLow: 10, referenceHigh: 100 }] }),
    item({ kind: 'DIAGNOSIS_GUESS', excerpt: 'model invented kind' }),
    item({ kind: 'VACCINATION', excerpt: 'no name' }),
    item({ kind: 'WEIGHT', excerpt: 'nonsense', weightKg: -3 }),
  ];
  async extract(file: { bytes: Buffer; mimeType: string }) { this.calls.push({ mimeType: file.mimeType, bytes: file.bytes.length }); return this.output; }
}

describe('AI-assisted record import', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner: TestUser;
  let petId: string;
  let docId: string;
  const fake = new FakeExtractor();
  const http = () => request(app.getHttpServer());
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  const recordCounts = async () => ({
    vaccinations: await prisma.vaccination.count({ where: { petId } }), allergies: await prisma.petAllergy.count({ where: { petId } }),
    weights: await prisma.weightLog.count({ where: { petId } }), records: await prisma.medicalRecord.count({ where: { petId } }), labs: await prisma.labResult.count({ where: { petId } }),
  });

  async function uploadDoc(u: TestUser, pet: string) {
    const init = (await http().post(`/api/v1/pets/${pet}/documents`).set(auth(u)).send({ title: 'Old clinic records', category: 'OTHER', fileName: 'history.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, checksumSha256: createHash('sha256').update(PDF).digest('hex') }).expect(201)).body.data;
    await http().put(new URL(init.upload.url).pathname).set('Content-Type', 'application/pdf').send(PDF).expect(200);
    await http().post(`/api/v1/documents/${init.document.id}/versions/1/complete`).set(auth(u)).send({}).expect(200);
    return init.document.id as string;
  }

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp((b) => b.overrideProvider(RecordExtractor).useValue(fake)));
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Importer')).id;
    docId = await uploadDoc(owner, petId);
  });
  afterAll(async () => { await app?.close(); });

  let importId: string;
  let suggestions: { id: string; kind: string; status: string; issues: string[]; data: Record<string, unknown>; sourceExcerpt: string | null }[];

  it('extraction produces pending suggestions with excerpts, drops invalid model output, and writes no records', async () => {
    const before = await recordCounts();
    const imp = (await http().post(`/api/v1/pets/${petId}/imports`).set(auth(owner)).send({ documentId: docId }).expect(201)).body.data;
    importId = imp.id;
    expect(imp.status).toBe('READY_FOR_REVIEW');
    expect(fake.calls.at(-1)).toEqual({ mimeType: 'application/pdf', bytes: PDF.length });
    suggestions = imp.suggestions;
    expect(suggestions.map((s) => s.kind).sort()).toEqual(['ALLERGY', 'LAB_RESULT', 'MEDICATION', 'VACCINATION', 'WEIGHT']);
    expect(suggestions.every((s) => s.status === 'PENDING' && s.sourceExcerpt)).toBe(true);
    expect(suggestions.find((s) => s.kind === 'MEDICATION')!.issues).toContain('occurredAt');
    expect(suggestions.find((s) => s.kind === 'MEDICATION')!.data.summary).toBe('As written in the document: 1 tab BID x 7d');
    expect(await recordCounts()).toEqual(before);
    expect(await prisma.prescription.count({ where: { petId } })).toBe(0);
  });

  it('confirm creates exactly one owner-entered record with provenance, only once', async () => {
    const vac = suggestions.find((s) => s.kind === 'VACCINATION')!;
    const before = await recordCounts();
    const results = await Promise.all([0, 1].map(() => http().post(`/api/v1/import-suggestions/${vac.id}/confirm`).set(auth(owner)).send({})));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await recordCounts()).vaccinations).toBe(before.vaccinations + 1);
    const row = await prisma.importSuggestion.findUniqueOrThrow({ where: { id: vac.id } });
    expect(row).toMatchObject({ status: 'CONFIRMED', reviewedById: owner.id, createdRecordType: 'vaccination' });
    const v = await prisma.vaccination.findUniqueOrThrow({ where: { id: row.createdRecordId! } });
    expect(v.vaccineName).toBe('Rabies 3yr');
    expect(v.notes).toMatch(/extracted by AI and confirmed by the owner/);
    expect(v.verificationStatus).toBe('OWNER_REPORTED');
    expect(await prisma.auditLog.count({ where: { action: 'record_import.confirm', entityId: v.id } })).toBe(1);
  });

  it('an incomplete item cannot be confirmed until the owner edits it; edits are validated like manual entry', async () => {
    const med = suggestions.find((s) => s.kind === 'MEDICATION')!;
    expect((await http().post(`/api/v1/import-suggestions/${med.id}/confirm`).set(auth(owner)).send({}).expect(422)).body.error.code).toBe('INCOMPLETE_SUGGESTION');
    await http().patch(`/api/v1/import-suggestions/${med.id}`).set(auth(owner)).send({ data: { ...med.data, occurredAt: 'yesterday' } }).expect(422);
    await http().patch(`/api/v1/import-suggestions/${med.id}`).set(auth(owner)).send({ data: { ...med.data, occurredAt: '2024-03-05T12:00:00.000Z', isAdmin: true } }).expect(422);
    const edited = (await http().patch(`/api/v1/import-suggestions/${med.id}`).set(auth(owner)).send({ data: { ...med.data, occurredAt: '2024-03-05T12:00:00.000Z' } }).expect(200)).body.data;
    expect(edited.suggestions.find((s: { id: string }) => s.id === med.id).issues).toEqual([]);
    await http().post(`/api/v1/import-suggestions/${med.id}/confirm`).set(auth(owner)).send({}).expect(200);
    const rec = await prisma.medicalRecord.findFirstOrThrow({ where: { petId, title: 'Medication: Testamycin 50 mg' } });
    expect(rec.recordType).toBe('TREATMENT');
    expect(await prisma.prescription.count({ where: { petId } })).toBe(0); // history only: no schedule, no reminders
  });

  it('rejecting writes nothing; reviewed items cannot be reviewed again', async () => {
    const w = suggestions.find((s) => s.kind === 'WEIGHT')!;
    const before = await recordCounts();
    await http().post(`/api/v1/import-suggestions/${w.id}/reject`).set(auth(owner)).send({}).expect(200);
    expect(await recordCounts()).toEqual(before);
    await http().post(`/api/v1/import-suggestions/${w.id}/confirm`).set(auth(owner)).send({}).expect(409);
    await http().patch(`/api/v1/import-suggestions/${w.id}`).set(auth(owner)).send({ data: { weightKg: 1, measuredAt: '2024-01-01T00:00:00Z' } }).expect(409);
  });

  it('lab results and allergies confirm through their normal services', async () => {
    for (const kind of ['LAB_RESULT', 'ALLERGY']) await http().post(`/api/v1/import-suggestions/${suggestions.find((s) => s.kind === kind)!.id}/confirm`).set(auth(owner)).send({}).expect(200);
    const lab = await prisma.labResult.findFirstOrThrow({ where: { petId }, include: { values: true } });
    expect(lab.values.map((v) => v.analyte)).toEqual(['ALT']);
    expect(lab.source).toBe('OWNER');
  });

  it('only the owner can import or review; carers with record access may view; strangers see nothing', async () => {
    const carer = await registerUser(app);
    const stranger = await registerUser(app);
    await prisma.petAccessPermission.create({ data: { petId, userId: carer.id, permissions: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS', 'EDIT_MEDICAL_RECORDS'], grantedById: owner.id } });
    await http().post(`/api/v1/pets/${petId}/imports`).set(auth(carer)).send({ documentId: docId }).expect(403);
    await http().get(`/api/v1/imports/${importId}`).set(auth(carer)).expect(200);
    const pending = (await prisma.importSuggestion.findMany({ where: { importId, status: 'PENDING' } }));
    for (const s of pending) {
      await http().post(`/api/v1/import-suggestions/${s.id}/confirm`).set(auth(carer)).send({}).expect(403);
      await http().post(`/api/v1/import-suggestions/${s.id}/confirm`).set(auth(stranger)).send({}).expect(404);
    }
    await http().get(`/api/v1/imports/${importId}`).set(auth(stranger)).expect(404);
    await http().get(`/api/v1/pets/${petId}/imports`).set(auth(stranger)).expect(404);
  });

  it('the document must belong to the pet', async () => {
    const other = await registerUser(app);
    const otherPet = (await createPet(app, other, 'Other')).id;
    const otherDoc = await uploadDoc(other, otherPet);
    await http().post(`/api/v1/pets/${petId}/imports`).set(auth(owner)).send({ documentId: otherDoc }).expect(404);
    await http().post(`/api/v1/pets/${otherPet}/imports`).set(auth(owner)).send({ documentId: otherDoc }).expect(404);
  });

  it('a model failure marks the import failed without suggestions; without a key the feature is unavailable', async () => {
    const original = fake.extract.bind(fake);
    fake.extract = async () => { throw new Error('boom'); };
    try {
      const imp = (await http().post(`/api/v1/pets/${petId}/imports`).set(auth(owner)).send({ documentId: docId }).expect(201)).body.data;
      expect(imp).toMatchObject({ status: 'FAILED', suggestions: [] });
    } finally { fake.extract = original; }
    fake.enabled = false;
    try {
      expect((await http().post(`/api/v1/pets/${petId}/imports`).set(auth(owner)).send({ documentId: docId }).expect(503)).body.error.code).toBe('IMPORT_UNAVAILABLE');
    } finally { fake.enabled = true; }
  });
});

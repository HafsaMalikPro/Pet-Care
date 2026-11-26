import { Injectable, Logger } from '@nestjs/common';
import { ImportSuggestion, Prisma, SuggestionKind } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { QUEUES } from '../../infrastructure/queues/queue-names';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { ResultDto } from '../laboratory/laboratory.controller';
import { LaboratoryService } from '../laboratory/laboratory.service';
import { WeightLogDto } from '../lifestyle/lifestyle.dto';
import { LifestyleService } from '../lifestyle/lifestyle.service';
import { CreateRecordDto } from '../medical-records/medical-records.controller';
import { MedicalRecordsService } from '../medical-records/medical-records.service';
import { NotificationService } from '../notifications/notification.service';
import { AccessService } from '../permissions/access.service';
import { AllergyDto, ConditionDto } from '../pets/dto/pet.dto';
import { PetsService } from '../pets/pets.service';
import { VaccinationDto } from '../vaccinations/vaccinations.controller';
import { VaccinationsService } from '../vaccinations/vaccinations.service';
import { RawExtracted, RecordExtractor } from './record-extractor';

/** File types the model can read (HEIC is not supported by the model API). */
export const IMPORTABLE_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IMPORT_MAX_BYTES = 25 * 1024 * 1024;
const PER_HOUR = 10;

const DTO: Record<SuggestionKind, new () => object> = {
  VACCINATION: VaccinationDto, MEDICATION: CreateRecordDto, ALLERGY: AllergyDto, CONDITION: ConditionDto, WEIGHT: WeightLogDto, LAB_RESULT: ResultDto, VISIT_NOTE: CreateRecordDto,
};
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v: string | null | undefined) => (v && ISO_DAY.test(v) && !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()) ? `${v}T12:00:00.000Z` : undefined);
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const clean = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/**
 * Turns one raw model item into the data of a suggestion, in the shape of the DTO used for manual entry. Unknown
 * kinds and items without their essential field are dropped. Medications become medication-history entries in the
 * pet's records (no schedule, no reminders, dosage only as written), never active prescriptions.
 */
export function toSuggestion(r: RawExtracted): { kind: SuggestionKind; data: Record<string, unknown>; excerpt: string } | null {
  const excerpt = str(r?.excerpt, 1000) ?? '';
  switch (r?.kind) {
    case 'VACCINATION': {
      const name = str(r.vaccineName, 160); if (!name) return null;
      return { kind: 'VACCINATION', excerpt, data: clean({ vaccineName: name, administeredAt: day(r.date), nextDueAt: day(r.nextDueDate) }) };
    }
    case 'MEDICATION': {
      const name = str(r.medicationName, 120); if (!name) return null;
      const strength = str(r.strength, 60), dosage = str(r.dosageAsWritten, 300);
      return { kind: 'MEDICATION', excerpt, data: clean({ recordType: 'TREATMENT', title: `Medication: ${name}${strength ? ` ${strength}` : ''}`.slice(0, 200), summary: dosage ? `As written in the document: ${dosage}` : undefined, occurredAt: day(r.date) }) };
    }
    case 'ALLERGY': {
      const allergen = str(r.allergen, 120); if (!allergen) return null;
      const severity = ['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN'].includes(r.severity ?? '') ? r.severity! : undefined;
      return { kind: 'ALLERGY', excerpt, data: clean({ allergen, reaction: str(r.reaction, 500), severity }) };
    }
    case 'CONDITION': {
      const name = str(r.conditionName, 160); if (!name) return null;
      const status = ['ACTIVE', 'MANAGED', 'RESOLVED'].includes(r.conditionStatus ?? '') ? r.conditionStatus! : undefined;
      return { kind: 'CONDITION', excerpt, data: clean({ name, status, diagnosedAt: day(r.date) }) };
    }
    case 'WEIGHT': {
      const kg = typeof r.weightKg === 'number' && r.weightKg > 0 && r.weightKg < 2000 ? Math.round(r.weightKg * 1000) / 1000 : undefined;
      if (kg === undefined) return null;
      return { kind: 'WEIGHT', excerpt, data: clean({ weightKg: kg, measuredAt: day(r.date) }) };
    }
    case 'LAB_RESULT': {
      const values = (Array.isArray(r.analytes) ? r.analytes : []).flatMap((a) => {
        const analyte = str(a?.name, 120), value = str(a?.value, 60);
        if (!analyte || !value) return [];
        return [clean({ analyte, value, unit: str(a.unit, 30), referenceLow: typeof a.referenceLow === 'number' ? a.referenceLow : undefined, referenceHigh: typeof a.referenceHigh === 'number' ? a.referenceHigh : undefined })];
      }).slice(0, 200);
      if (!values.length) return null;
      return { kind: 'LAB_RESULT', excerpt, data: clean({ resultDate: day(r.date), laboratory: str(r.laboratory, 160), values }) };
    }
    case 'VISIT_NOTE': {
      const title = str(r.title, 200) ?? (str(r.summary, 80) ? `Visit: ${str(r.summary, 80)}` : undefined);
      if (!title) return null;
      return { kind: 'VISIT_NOTE', excerpt, data: clean({ recordType: 'CONSULTATION_NOTE', title, summary: str(r.summary, 2000), occurredAt: day(r.date) }) };
    }
    default:
      return null;
  }
}

/** Missing or invalid fields of a suggestion, checked with the same DTO as manual entry. */
export async function suggestionIssues(kind: SuggestionKind, data: unknown): Promise<string[]> {
  const errors = await validate(plainToInstance(DTO[kind], data) as object, { whitelist: true, forbidNonWhitelisted: true });
  return errors.map((e) => e.property);
}

@Injectable()
export class RecordImportService {
  private readonly logger = new Logger(RecordImportService.name);
  constructor(
    private readonly prisma: PrismaService, private readonly access: AccessService, private readonly storage: StorageService, private readonly extractor: RecordExtractor,
    private readonly queues: QueueService, private readonly audit: AuditService, private readonly notifications: NotificationService,
    private readonly vaccinations: VaccinationsService, private readonly records: MedicalRecordsService, private readonly pets: PetsService, private readonly lifestyle: LifestyleService, private readonly lab: LaboratoryService,
  ) {}

  private async view(id: string) {
    const imp = await this.prisma.recordImport.findUniqueOrThrow({ where: { id }, include: { suggestions: { orderBy: { createdAt: 'asc' } } } });
    const doc = await this.prisma.medicalDocument.findUnique({ where: { id: imp.documentId }, select: { title: true } });
    const suggestions = await Promise.all(imp.suggestions.map(async (s) => ({ ...s, issues: s.status === 'PENDING' ? await suggestionIssues(s.kind, s.data) : [] })));
    return { ...imp, documentTitle: doc?.title ?? null, suggestions };
  }

  async start(u: AuthUser, petId: string, documentId: string, meta: RequestMeta) {
    await this.access.assertPet(u, petId, 'OWNER');
    if (!this.extractor.enabled) throw new AppError('IMPORT_UNAVAILABLE', 'Record import is not configured on this PetCare deployment', 503);
    const doc = await this.prisma.medicalDocument.findFirst({ where: { id: documentId, petId, deletedAt: null, status: 'AVAILABLE' }, include: { versions: { where: { uploadStatus: 'AVAILABLE' }, orderBy: { version: 'desc' }, take: 1 } } });
    const v = doc?.versions[0];
    if (!doc || !v) throw Errors.notFound('Document');
    if (!IMPORTABLE_MIME.includes(v.mimeType)) throw Errors.invalid('IMPORT_UNSUPPORTED_TYPE', 'PDF, PNG, JPEG, GIF or WebP documents can be imported');
    if (v.sizeBytes > IMPORT_MAX_BYTES) throw Errors.invalid('IMPORT_TOO_LARGE', 'Documents up to 25 MB can be imported');
    const recent = await this.prisma.recordImport.count({ where: { requestedById: u.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
    if (recent >= PER_HOUR) throw new AppError('RATE_LIMITED', 'You have started many imports in the last hour. Please try again later.', 429);
    const imp = await this.prisma.recordImport.create({ data: { petId, documentId, requestedById: u.id, model: this.extractor.model } });
    await this.audit.log({ actorId: u.id, action: 'record_import.start', entityType: 'pet', entityId: petId, metadata: { importId: imp.id, documentId }, meta });
    if (process.env.QUEUE_INLINE === 'true') await this.extract(imp.id);
    else await this.queues.add(QUEUES.documents, 'record-import', { importId: imp.id }, { jobId: `import-${imp.id}` });
    return this.view(imp.id);
  }

  /** Background: read the document, ask the model, store validated suggestions as PENDING. Writes no records. */
  async extract(importId: string) {
    const imp = await this.prisma.recordImport.findUnique({ where: { id: importId }, include: { pet: { include: { species: true } } } });
    if (!imp || imp.status === 'READY_FOR_REVIEW' || imp.status === 'FAILED') return;
    await this.prisma.recordImport.update({ where: { id: importId }, data: { status: 'PROCESSING' } });
    try {
      const doc = await this.prisma.medicalDocument.findFirstOrThrow({ where: { id: imp.documentId, petId: imp.petId }, include: { versions: { where: { uploadStatus: 'AVAILABLE' }, orderBy: { version: 'desc' }, take: 1 } } });
      const v = doc.versions[0];
      if (!v) throw new AppError('IMPORT_ERROR', 'The document is no longer available', 422);
      const chunks: Buffer[] = [];
      for await (const c of await this.storage.getObjectStream(v.storageKey)) chunks.push(Buffer.from(c as Buffer));
      const raw = await this.extractor.extract({ bytes: Buffer.concat(chunks), mimeType: v.mimeType, fileName: v.fileName }, { petName: imp.pet.name, species: imp.pet.species.name });
      const suggestions = (Array.isArray(raw) ? raw : []).slice(0, 200).map(toSuggestion).filter((x): x is NonNullable<typeof x> => x !== null);
      await this.prisma.$transaction(async (tx) => {
        if (suggestions.length) await tx.importSuggestion.createMany({ data: suggestions.map((s) => ({ importId, kind: s.kind, data: s.data as Prisma.InputJsonValue, sourceExcerpt: s.excerpt || null })) });
        await tx.recordImport.update({ where: { id: importId }, data: { status: 'READY_FOR_REVIEW', completedAt: new Date(), error: null } });
      });
      await this.notifications.notify({ userIds: [imp.requestedById], category: 'SYSTEM', title: `${suggestions.length} item${suggestions.length === 1 ? '' : 's'} found in “${doc.title}”`, body: 'Review them before anything is added to the records.', link: `/medical-records?pet=${imp.petId}`, dedupeKey: `record-import:${importId}` });
    } catch (e) {
      const retryable = e instanceof AppError && ['IMPORT_BUSY', 'IMPORT_ERROR'].includes(e.code) && process.env.QUEUE_INLINE !== 'true';
      if (retryable) { await this.prisma.recordImport.update({ where: { id: importId }, data: { status: 'QUEUED' } }); throw e; }
      await this.prisma.recordImport.update({ where: { id: importId }, data: { status: 'FAILED', error: (e instanceof AppError ? e.message : 'The document could not be processed').slice(0, 300), completedAt: new Date() } });
      this.logger.warn(`Record import ${importId} failed: ${(e as Error).message}`);
    }
  }

  async list(u: AuthUser, petId: string) {
    await this.access.assertPet(u, petId, 'VIEW_MEDICAL_RECORDS');
    const rows = await this.prisma.recordImport.findMany({ where: { petId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true } });
    return Promise.all(rows.map((r) => this.view(r.id)));
  }

  async get(u: AuthUser, importId: string) {
    const imp = await this.prisma.recordImport.findUnique({ where: { id: importId } });
    if (!imp) throw Errors.notFound('Import');
    await this.access.assertPet(u, imp.petId, 'VIEW_MEDICAL_RECORDS');
    return this.view(importId);
  }

  private async pending(u: AuthUser, suggestionId: string) {
    const s = await this.prisma.importSuggestion.findUnique({ where: { id: suggestionId }, include: { recordImport: true } });
    if (!s) throw Errors.notFound('Suggestion');
    await this.access.assertPet(u, s.recordImport.petId, 'OWNER');
    if (s.status !== 'PENDING') throw Errors.conflict('ALREADY_REVIEWED', 'This item was already reviewed');
    return s;
  }

  /** The owner corrects an item before confirming; validated against the same DTO as manual entry. */
  async edit(u: AuthUser, suggestionId: string, data: Record<string, unknown>) {
    const s = await this.pending(u, suggestionId);
    const issues = await suggestionIssues(s.kind, data);
    if (issues.length) throw Errors.invalid('INVALID_SUGGESTION', `Check these fields: ${issues.join(', ')}`);
    await this.prisma.importSuggestion.update({ where: { id: s.id }, data: { data: data as Prisma.InputJsonValue } });
    return this.view(s.importId);
  }

  async reject(u: AuthUser, suggestionId: string) {
    const s = await this.pending(u, suggestionId);
    const r = await this.prisma.importSuggestion.updateMany({ where: { id: s.id, status: 'PENDING' }, data: { status: 'REJECTED', reviewedById: u.id, reviewedAt: new Date() } });
    if (!r.count) throw Errors.conflict('ALREADY_REVIEWED', 'This item was already reviewed');
    return this.view(s.importId);
  }

  /**
   * The only path into the pet's records: the owner confirms one item. It is claimed atomically (no double records),
   * validated with the manual-entry DTO, and written through the normal owner service as an owner-entered,
   * unverified entry with provenance. If writing fails, the item returns to PENDING.
   */
  async confirm(u: AuthUser, suggestionId: string, meta: RequestMeta) {
    const s = await this.pending(u, suggestionId);
    const issues = await suggestionIssues(s.kind, s.data);
    if (issues.length) throw Errors.invalid('INCOMPLETE_SUGGESTION', `Complete these fields before confirming: ${issues.join(', ')}`);
    const claimed = await this.prisma.importSuggestion.updateMany({ where: { id: s.id, status: 'PENDING' }, data: { status: 'CONFIRMED', reviewedById: u.id, reviewedAt: new Date() } });
    if (!claimed.count) throw Errors.conflict('ALREADY_REVIEWED', 'This item was already reviewed');
    try {
      const created = await this.write(u, s, meta);
      await this.prisma.importSuggestion.update({ where: { id: s.id }, data: { createdRecordType: created.type, createdRecordId: created.id } });
      await this.audit.log({ actorId: u.id, action: 'record_import.confirm', entityType: created.type, entityId: created.id, metadata: { importId: s.importId, suggestionId: s.id, kind: s.kind }, meta });
    } catch (e) {
      await this.prisma.importSuggestion.update({ where: { id: s.id }, data: { status: 'PENDING', reviewedById: null, reviewedAt: null } });
      throw e;
    }
    return this.view(s.importId);
  }

  private async write(u: AuthUser, s: ImportSuggestion & { recordImport: { petId: string; documentId: string } }, meta: RequestMeta): Promise<{ type: string; id: string }> {
    const petId = s.recordImport.petId;
    const doc = await this.prisma.medicalDocument.findUnique({ where: { id: s.recordImport.documentId }, select: { title: true } });
    const note = `Imported from “${doc?.title ?? 'document'}”: extracted by AI and confirmed by the owner.`;
    const d = s.data as Record<string, unknown>;
    const withNote = (field: string, max: number) => ({ ...d, [field]: [typeof d[field] === 'string' ? d[field] : '', note].filter(Boolean).join('\n').slice(0, max) });
    switch (s.kind) {
      case 'VACCINATION': return { type: 'vaccination', id: ((await this.vaccinations.create(u, petId, withNote('notes', 2000) as never, meta)) as { id: string }).id };
      // The record type is fixed by the kind, whatever an edit says: medication history is a TREATMENT entry.
      case 'MEDICATION':
      case 'VISIT_NOTE': return { type: 'medical_record', id: ((await this.records.create(u, petId, { ...withNote('summary', 2000), recordType: s.kind === 'MEDICATION' ? 'TREATMENT' : 'CONSULTATION_NOTE' } as never, meta)) as { id: string }).id };
      case 'ALLERGY': return { type: 'allergy', id: ((await this.pets.addAllergy(u, petId, d as never)) as { id: string }).id };
      case 'CONDITION': return { type: 'condition', id: ((await this.pets.addCondition(u, petId, withNote('notes', 2000) as never)) as { id: string }).id };
      case 'WEIGHT': return { type: 'weight_log', id: ((await this.lifestyle.addWeight(u, petId, withNote('notes', 500) as never)) as { id: string }).id };
      case 'LAB_RESULT': return { type: 'lab_result', id: ((await this.lab.ownerCreate(u, petId, withNote('summary', 4000) as never, meta)) as { id: string }).id };
    }
  }
}

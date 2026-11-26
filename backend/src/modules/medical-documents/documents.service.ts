import { Injectable } from '@nestjs/common';
import { DocumentCategory } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { QUEUES } from '../../infrastructure/queues/queue-names';
import { ALLOWED_MIME } from '../../infrastructure/storage/file-signature';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AccessService } from '../permissions/access.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { DocumentProcessingService, QUARANTINE_PREFIX } from './document-processing.service';

export interface InitUpload {
  title: string;
  category: DocumentCategory;
  description?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  medicalRecordId?: string;
}

const MULTIPART_THRESHOLD = 16 * 1024 * 1024;
const PART_SIZE = 8 * 1024 * 1024;
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly storage: StorageService,
    private readonly queues: QueueService,
    private readonly processing: DocumentProcessingService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
  ) {}

  private validate(i: Pick<InitUpload, 'mimeType' | 'sizeBytes' | 'fileName'>) {
    if (!(i.mimeType in ALLOWED_MIME)) throw Errors.invalid('INVALID_FILE_TYPE', 'Allowed file types: PDF, PNG, JPEG, WebP, GIF, HEIC');
    if (i.sizeBytes > this.storage.maxUploadBytes) throw new AppError('FILE_TOO_LARGE', `Files can be up to ${Math.round(this.storage.maxUploadBytes / 1024 / 1024)} MB`, 413);
  }

  private async uploadTarget(key: string, mimeType: string, sizeBytes: number) {
    if (!this.storage.isLocal && sizeBytes > MULTIPART_THRESHOLD) {
      const mp = await this.storage.createMultipart(key, mimeType, Math.ceil(sizeBytes / PART_SIZE));
      return { multipart: { ...mp!, partSize: PART_SIZE } };
    }
    return { upload: await this.storage.createUpload(key, mimeType, sizeBytes) };
  }

  /** Owner-side upload for a pet. */
  async initForPet(user: AuthUser, petId: string, input: InitUpload, meta: RequestMeta) {
    const { pet } = await this.access.assertPet(user, petId, 'OWNER');
    this.validate(input);
    await this.entitlements.assertStorage(pet.primaryOwnerId, input.sizeBytes);
    if (input.medicalRecordId && !(await this.prisma.medicalRecord.count({ where: { id: input.medicalRecordId, petId } }))) throw Errors.notFound('Medical record');
    return this.createDocument({ petId, clinicId: null, uploadedById: user.id, source: 'OWNER', input, meta });
  }

  /** Clinic-side upload (verified clinic documents) for a patient the clinic is authorized for. */
  async initForClinic(user: AuthUser, ctx: ClinicContext, petId: string, input: InitUpload, meta: RequestMeta) {
    await this.access.assertClinicPet(ctx, petId);
    this.validate(input);
    if (input.medicalRecordId && !(await this.prisma.medicalRecord.count({ where: { id: input.medicalRecordId, petId, clinicId: ctx.clinicId } }))) throw Errors.notFound('Medical record');
    return this.createDocument({ petId, clinicId: ctx.clinicId, uploadedById: user.id, source: 'CLINIC', input, meta });
  }

  private async createDocument(p: { petId: string; clinicId: string | null; uploadedById: string; source: 'OWNER' | 'CLINIC'; input: InitUpload; meta: RequestMeta }) {
    const id = randomUUID();
    // Upload URLs only ever target quarantine keys; processing snapshots the bytes to an immutable final key (SEC-01).
    const key = `${QUARANTINE_PREFIX}/${p.petId}/${id}/v1-${randomUUID()}.${EXT[p.input.mimeType]}`;
    const doc = await this.prisma.medicalDocument.create({
      data: {
        id, petId: p.petId, clinicId: p.clinicId, uploadedById: p.uploadedById, category: p.input.category, title: p.input.title, description: p.input.description,
        medicalRecordId: p.input.medicalRecordId, source: p.source, verificationStatus: p.source === 'CLINIC' ? 'VERIFIED' : 'OWNER_REPORTED', status: 'PENDING_UPLOAD',
        versions: { create: { version: 1, storageKey: key, fileName: p.input.fileName.slice(0, 200), mimeType: p.input.mimeType, sizeBytes: p.input.sizeBytes, checksumSha256: p.input.checksumSha256.toLowerCase(), uploadedById: p.uploadedById } },
      },
      include: { versions: true },
    });
    await this.audit.log({ actorId: p.uploadedById, action: 'document.upload_started', entityType: 'medical_document', entityId: doc.id, clinicId: p.clinicId, meta: p.meta });
    return { document: { id: doc.id, title: doc.title, status: doc.status }, version: 1, ...(await this.uploadTarget(key, p.input.mimeType, p.input.sizeBytes)) };
  }

  private async assertDocAccess(user: AuthUser, documentId: string, write: boolean, ctx?: ClinicContext) {
    const doc = await this.prisma.medicalDocument.findUnique({ where: { id: documentId }, include: { versions: { orderBy: { version: 'desc' } } } });
    if (!doc || doc.deletedAt || !doc.petId) throw Errors.notFound('Document');
    if (ctx) {
      const acc = await this.access.assertClinicPet(ctx, doc.petId);
      if (write ? doc.clinicId !== ctx.clinicId : !(acc.fullHistory || doc.clinicId === ctx.clinicId)) throw Errors.notFound('Document');
      return doc;
    }
    await this.access.assertPet(user, doc.petId, write ? 'OWNER' : 'VIEW_MEDICAL_RECORDS');
    if (write && doc.source === 'CLINIC') throw Errors.forbidden('Clinic-verified documents can only be changed by the clinic');
    return doc;
  }

  async newVersion(user: AuthUser, documentId: string, input: Omit<InitUpload, 'title' | 'category'>, ctx?: ClinicContext) {
    const doc = await this.assertDocAccess(user, documentId, true, ctx);
    this.validate(input);
    if (!ctx) await this.entitlements.assertStorage((await this.prisma.pet.findUniqueOrThrow({ where: { id: doc.petId! } })).primaryOwnerId, input.sizeBytes);
    const version = (doc.versions[0]?.version ?? 0) + 1;
    const key = `${QUARANTINE_PREFIX}/${doc.petId}/${doc.id}/v${version}-${randomUUID()}.${EXT[input.mimeType]}`;
    await this.prisma.documentVersion.create({ data: { documentId, version, storageKey: key, fileName: input.fileName.slice(0, 200), mimeType: input.mimeType, sizeBytes: input.sizeBytes, checksumSha256: input.checksumSha256.toLowerCase(), uploadedById: user.id } });
    return { document: { id: doc.id, title: doc.title, status: doc.status }, version, ...(await this.uploadTarget(key, input.mimeType, input.sizeBytes)) };
  }

  async complete(user: AuthUser, documentId: string, version: number, parts?: { partNumber: number; etag: string }[], uploadId?: string, ctx?: ClinicContext) {
    const doc = await this.assertDocAccess(user, documentId, true, ctx);
    const v = doc.versions.find((x) => x.version === version);
    if (!v) throw Errors.notFound('Document version');
    if (v.uploadStatus !== 'PENDING_UPLOAD') return this.status(v.id);
    if (parts?.length && uploadId) await this.storage.completeMultipart(v.storageKey, uploadId, parts);
    await this.prisma.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'PROCESSING' } });
    if (doc.status === 'PENDING_UPLOAD') await this.prisma.medicalDocument.update({ where: { id: doc.id }, data: { status: 'PROCESSING' } });
    if (process.env.QUEUE_INLINE === 'true' || this.storage.isLocal) {
      // Development/local storage: process synchronously so the user gets immediate feedback.
      await this.processing.process(v.id);
    } else {
      await this.queues.add(QUEUES.documents, 'process', { versionId: v.id }, { jobId: `doc-${v.id}` });
    }
    return this.status(v.id);
  }

  async status(versionId: string) {
    const v = await this.prisma.documentVersion.findUniqueOrThrow({ where: { id: versionId }, include: { document: { select: { id: true, status: true } } } });
    return { documentId: v.document.id, documentStatus: v.document.status, version: v.version, uploadStatus: v.uploadStatus, scanStatus: v.scanStatus, rejectReason: v.rejectReason };
  }

  async listForPet(user: AuthUser, petId: string, category?: DocumentCategory) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.list({ petId, category });
  }

  async listForClinic(ctx: ClinicContext, petId: string) {
    const acc = await this.access.assertClinicPet(ctx, petId);
    return this.list({ petId, ...(acc.fullHistory ? {} : { clinicId: ctx.clinicId }) });
  }

  private list(where: { petId: string; clinicId?: string; category?: DocumentCategory }) {
    return this.prisma.medicalDocument.findMany({
      // An unfinished first upload is shown only while it can still complete (signed upload URLs last at most an hour),
      // so an interrupted upload never lingers as a blank "Processing…" entry.
      where: { ...where, deletedAt: null, OR: [{ status: { in: ['AVAILABLE', 'PROCESSING'] } }, { status: 'PENDING_UPLOAD', createdAt: { gt: new Date(Date.now() - 3_600_000) } }] },
      orderBy: { createdAt: 'desc' },
      include: { versions: { where: { uploadStatus: 'AVAILABLE' }, orderBy: { version: 'desc' }, select: { version: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true, uploadedById: true, checksumSha256: true } }, clinic: { select: { id: true, name: true } } },
    });
  }

  async get(user: AuthUser, documentId: string, ctx?: ClinicContext) {
    const doc = await this.assertDocAccess(user, documentId, false, ctx);
    const uploaders = await this.prisma.userProfile.findMany({ where: { userId: { in: [...new Set(doc.versions.map((v) => v.uploadedById))] } }, select: { userId: true, firstName: true, lastName: true } });
    const name = new Map(uploaders.map((u) => [u.userId, `${u.firstName} ${u.lastName}`]));
    return {
      ...doc,
      versions: doc.versions.map(({ storageKey: _k, ...v }) => ({ ...v, uploadedBy: name.get(v.uploadedById) ?? null })),
    };
  }

  /** Short-lived signed URL; never exposes raw storage URLs (Part 27). */
  async download(user: AuthUser, documentId: string, version?: number, inline = true, ctx?: ClinicContext) {
    const doc = await this.assertDocAccess(user, documentId, false, ctx);
    const v = version ? doc.versions.find((x) => x.version === version) : doc.versions.find((x) => x.uploadStatus === 'AVAILABLE');
    if (!v || v.uploadStatus !== 'AVAILABLE') throw Errors.notFound('Available file version');
    await this.audit.log({ actorId: user.id, action: 'document.download', entityType: 'medical_document', entityId: doc.id, clinicId: ctx?.clinicId, metadata: { version: v.version } });
    return this.storage.getDownloadUrl(v.storageKey, v.fileName, v.mimeType, inline);
  }

  async remove(user: AuthUser, documentId: string, meta: RequestMeta) {
    const doc = await this.assertDocAccess(user, documentId, true);
    await this.prisma.medicalDocument.update({ where: { id: doc.id }, data: { deletedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'document.delete', entityType: 'medical_document', entityId: doc.id, meta });
    return { deleted: true };
  }
}

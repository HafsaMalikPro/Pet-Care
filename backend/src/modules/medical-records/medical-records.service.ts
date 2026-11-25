import { Injectable } from '@nestjs/common';
import { MedicalRecordType, Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AccessService } from '../permissions/access.service';

export interface RecordInput {
  recordType: MedicalRecordType;
  title: string;
  summary?: string;
  details?: string;
  occurredAt: string;
  clinicName?: string;
  veterinarianName?: string;
}

const OWNER_TYPES: MedicalRecordType[] = ['NOTE', 'PROCEDURE', 'SURGERY', 'IMAGING', 'TREATMENT', 'DIAGNOSIS', 'CONSULTATION_NOTE', 'OTHER'];

/**
 * Owner-side medical records. Owner-entered records are labelled OWNER_REPORTED and versioned;
 * clinic-signed records are never overwritten here (corrections happen as clinic amendments).
 */
@Injectable()
export class MedicalRecordsService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly audit: AuditService) {}

  async list(user: AuthUser, petId: string, filter: { type?: MedicalRecordType; source?: 'OWNER' | 'CLINIC' }) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.prisma.medicalRecord.findMany({
      where: { petId, deletedAt: null, recordType: filter.type, source: filter.source },
      orderBy: { occurredAt: 'desc' },
      include: { clinic: { select: { id: true, name: true } }, doctor: { select: { displayName: true } }, documents: { where: { deletedAt: null }, select: { id: true, title: true, status: true } }, _count: { select: { amendments: true, versions: true } } },
    });
  }

  async create(user: AuthUser, petId: string, dto: RecordInput, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    if (!OWNER_TYPES.includes(dto.recordType)) throw Errors.invalid('INVALID_RECORD_TYPE', 'Use the dedicated sections for vaccinations, prescriptions and lab results');
    const occurredAt = new Date(dto.occurredAt);
    if (occurredAt > new Date(Date.now() + 86_400_000)) throw Errors.invalid('INVALID_DATE', 'Record date cannot be in the future');
    const content = { summary: dto.summary ?? null, details: dto.details ?? null, clinicName: dto.clinicName ?? null, veterinarianName: dto.veterinarianName ?? null };
    const rec = await this.prisma.$transaction(async (tx) => {
      const r = await tx.medicalRecord.create({ data: { petId, authorId: user.id, recordType: dto.recordType, title: dto.title, content, occurredAt, source: 'OWNER', verificationStatus: 'OWNER_REPORTED' } });
      await tx.medicalRecordVersion.create({ data: { recordId: r.id, version: 1, title: r.title, content, changedById: user.id, changeReason: 'Created' } });
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'medical_record.create', entityType: 'medical_record', entityId: rec.id, meta });
    return this.get(user, rec.id);
  }

  async get(user: AuthUser, recordId: string) {
    const rec = await this.prisma.medicalRecord.findUnique({
      where: { id: recordId },
      include: {
        clinic: { select: { id: true, name: true } }, doctor: { select: { displayName: true } },
        versions: { orderBy: { version: 'desc' } }, amendments: { orderBy: { createdAt: 'desc' } },
        documents: { where: { deletedAt: null }, select: { id: true, title: true, status: true, category: true } },
        consultation: { select: { id: true, chiefComplaint: true, startedAt: true } },
      },
    });
    if (!rec || rec.deletedAt) throw Errors.notFound('Medical record');
    await this.access.assertPet(user, rec.petId, 'VIEW_MEDICAL_RECORDS');
    const authorIds = [...new Set([rec.authorId, ...rec.versions.map((v) => v.changedById), ...rec.amendments.map((a) => a.authorId)])];
    const people = await this.prisma.userProfile.findMany({ where: { userId: { in: authorIds } }, select: { userId: true, firstName: true, lastName: true } });
    const name = Object.fromEntries(people.map((p) => [p.userId, `${p.firstName} ${p.lastName}`]));
    return { ...rec, authorName: name[rec.authorId] ?? null, versions: rec.versions.map((v) => ({ ...v, changedByName: name[v.changedById] ?? null })), amendments: rec.amendments.map((a) => ({ ...a, authorName: name[a.authorId] ?? null })) };
  }

  async update(user: AuthUser, recordId: string, dto: Partial<RecordInput> & { changeReason?: string }, meta: RequestMeta) {
    const rec = await this.prisma.medicalRecord.findUnique({ where: { id: recordId } });
    if (!rec || rec.deletedAt) throw Errors.notFound('Medical record');
    await this.access.assertPet(user, rec.petId, 'OWNER');
    if (rec.source !== 'OWNER') throw Errors.conflict('RECORD_LOCKED', 'Clinic records cannot be edited by owners. Ask the clinic to add an amendment.');
    const prev = rec.content as Record<string, unknown>;
    const content = {
      summary: dto.summary !== undefined ? dto.summary : prev.summary ?? null,
      details: dto.details !== undefined ? dto.details : prev.details ?? null,
      clinicName: dto.clinicName !== undefined ? dto.clinicName : prev.clinicName ?? null,
      veterinarianName: dto.veterinarianName !== undefined ? dto.veterinarianName : prev.veterinarianName ?? null,
    };
    const version = rec.version + 1;
    await this.prisma.$transaction(async (tx) => {
      // Optimistic concurrency: only update the version we read.
      const r = await tx.medicalRecord.updateMany({ where: { id: recordId, version: rec.version }, data: { title: dto.title ?? rec.title, content: content as Prisma.InputJsonValue, occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined, recordType: dto.recordType, version } });
      if (!r.count) throw Errors.conflict('STALE_RECORD', 'This record was changed by someone else. Reload and try again.');
      await tx.medicalRecordVersion.create({ data: { recordId, version, title: dto.title ?? rec.title, content: content as Prisma.InputJsonValue, changedById: user.id, changeReason: dto.changeReason ?? 'Edited' } });
    });
    await this.audit.log({ actorId: user.id, action: 'medical_record.update', entityType: 'medical_record', entityId: recordId, before: rec.content, after: content, meta });
    return this.get(user, recordId);
  }

  async remove(user: AuthUser, recordId: string, meta: RequestMeta) {
    const rec = await this.prisma.medicalRecord.findUnique({ where: { id: recordId } });
    if (!rec || rec.deletedAt) throw Errors.notFound('Medical record');
    await this.access.assertPet(user, rec.petId, 'OWNER');
    if (rec.source !== 'OWNER') throw Errors.conflict('RECORD_LOCKED', 'Clinic records are retained permanently and cannot be deleted');
    await this.prisma.medicalRecord.update({ where: { id: recordId }, data: { deletedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'medical_record.delete', entityType: 'medical_record', entityId: recordId, meta });
    return { deleted: true };
  }
}

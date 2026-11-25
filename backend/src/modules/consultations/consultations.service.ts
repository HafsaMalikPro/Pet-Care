import { Injectable } from '@nestjs/common';
import { Prisma, TreatmentStatus, TreatmentType } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { OutboxService } from '../../infrastructure/queues/outbox.service';
import { AppointmentsService } from '../appointments/appointments.service';
import { AccessService } from '../permissions/access.service';
import { petTimezone } from '../pets/pet-utils';
import { followUpReminders } from '../reminders/reminder-rules';
import { ReminderService } from '../reminders/reminder.service';

/** Clinical text fields of a consultation (SOAP + structured history). */
export const NOTE_FIELDS = ['chiefComplaint', 'historyOfPresentIllness', 'previousHistory', 'physicalExamination', 'clinicalObservations', 'subjective', 'objective', 'assessment', 'plan', 'treatmentPlan', 'followUpInstructions'] as const;
export type NoteField = (typeof NOTE_FIELDS)[number];
export type ConsultationNotes = Partial<Record<NoteField, string | null>> & { followUpDate?: string | null };

const INCLUDE = {
  pet: { select: { id: true, name: true, species: { select: { name: true } }, breed: { select: { name: true } }, dateOfBirth: true, weightKg: true, allergies: { select: { allergen: true, severity: true } }, conditions: { where: { status: { not: 'RESOLVED' } }, select: { name: true } } } },
  doctor: { select: { id: true, displayName: true } },
  appointment: { select: { id: true, reference: true, reason: true, startAt: true, status: true } },
  observations: { orderBy: { recordedAt: 'desc' as const } },
  diagnoses: { orderBy: { diagnosedAt: 'asc' as const } },
  treatments: { orderBy: { createdAt: 'asc' as const } },
  prescriptions: { include: { items: true } },
  labOrders: { include: { items: true } },
  amendments: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.ConsultationInclude;

@Injectable()
export class ConsultationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly reminders: ReminderService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly appointments: AppointmentsService,
  ) {}

  private async load(ctx: ClinicContext, id: string) {
    const c = await this.prisma.consultation.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!c) throw Errors.notFound('Consultation');
    return c;
  }

  private requireDoctor(ctx: ClinicContext, doctorId?: string) {
    const id = doctorId ?? ctx.doctorId;
    if (!id) throw Errors.forbidden('A veterinarian profile is required to run consultations');
    if (ctx.doctorId && id !== ctx.doctorId && !ctx.roles.includes('CLINIC_ADMIN')) throw Errors.forbidden('You can only record consultations as yourself');
    return id;
  }

  /** Opens (or returns) the consultation for an appointment, moving the appointment IN_PROGRESS. */
  async start(user: AuthUser, ctx: ClinicContext, dto: { appointmentId?: string; petId?: string; doctorId?: string; type?: 'IN_PERSON' | 'VIRTUAL' | 'HOME_VISIT' }, meta: RequestMeta) {
    if (dto.appointmentId) {
      const existing = await this.prisma.consultation.findUnique({ where: { appointmentId: dto.appointmentId } });
      if (existing) {
        if (existing.clinicId !== ctx.clinicId) throw Errors.notFound('Appointment');
        return this.get(ctx, existing.id);
      }
      const a = await this.prisma.appointment.findFirst({ where: { id: dto.appointmentId, clinicId: ctx.clinicId } });
      if (!a) throw Errors.notFound('Appointment');
      if (!['CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'].includes(a.status)) throw Errors.conflict('INVALID_STATE', 'Consultations start from confirmed or checked-in appointments');
      const doctorId = this.requireDoctor(ctx, dto.doctorId ?? a.doctorId);
      if (a.status !== 'IN_PROGRESS') await this.appointments.transitionByClinic(user, ctx, a.id, 'start', {}, meta);
      const c = await this.prisma.consultation.create({ data: { appointmentId: a.id, petId: a.petId, clinicId: ctx.clinicId, branchId: a.branchId, doctorId, type: a.type, chiefComplaint: a.reason } });
      await this.audit.log({ actorId: user.id, action: 'consultation.start', entityType: 'consultation', entityId: c.id, clinicId: ctx.clinicId, meta });
      return this.get(ctx, c.id);
    }
    if (!dto.petId) throw Errors.invalid('PET_REQUIRED', 'Choose the patient');
    await this.access.assertClinicPet(ctx, dto.petId);
    const c = await this.prisma.consultation.create({ data: { petId: dto.petId, clinicId: ctx.clinicId, branchId: ctx.branchId, doctorId: this.requireDoctor(ctx, dto.doctorId), type: dto.type ?? 'IN_PERSON' } });
    await this.audit.log({ actorId: user.id, action: 'consultation.start', entityType: 'consultation', entityId: c.id, clinicId: ctx.clinicId, meta });
    return this.get(ctx, c.id);
  }

  async list(ctx: ClinicContext, q: { status?: 'IN_PROGRESS' | 'SIGNED'; doctorId?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.ConsultationWhereInput = { clinicId: ctx.clinicId, status: q.status, doctorId: q.doctorId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}), ...(q.q ? { pet: { name: { contains: q.q, mode: 'insensitive' } } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.consultation.findMany({ where, orderBy: { startedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true, species: { select: { name: true } } } }, doctor: { select: { displayName: true } }, diagnoses: { select: { name: true, isDifferential: true } } } }),
      this.prisma.consultation.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  async get(ctx: ClinicContext, id: string) {
    const c = await this.prisma.consultation.findFirst({ where: { id, clinicId: ctx.clinicId }, include: INCLUDE });
    if (!c) throw Errors.notFound('Consultation');
    const authors = await this.prisma.userProfile.findMany({ where: { userId: { in: c.amendments.map((a) => a.authorId) } }, select: { userId: true, firstName: true, lastName: true } });
    const name = new Map(authors.map((a) => [a.userId, `${a.firstName} ${a.lastName}`]));
    return { ...c, pet: { ...c.pet, weightKg: c.pet.weightKg?.toNumber() ?? null }, observations: c.observations.map((o) => ({ ...o, temperatureC: o.temperatureC?.toNumber() ?? null, weightKg: o.weightKg?.toNumber() ?? null })), amendments: c.amendments.map((a) => ({ ...a, authorName: name.get(a.authorId) ?? null })) };
  }

  /** Autosave target while the consultation is open. Signed records can only be amended. */
  async update(user: AuthUser, ctx: ClinicContext, id: string, dto: ConsultationNotes & { version: number }) {
    const c = await this.load(ctx, id);
    if (c.status !== 'IN_PROGRESS') throw Errors.conflict('RECORD_SIGNED', 'This consultation is signed. Add an amendment instead.');
    const data: Prisma.ConsultationUpdateManyMutationInput = { version: c.version + 1 };
    for (const f of NOTE_FIELDS) if (dto[f] !== undefined) data[f] = dto[f];
    if (dto.followUpDate !== undefined) data.followUpDate = dto.followUpDate ? new Date(dto.followUpDate) : null;
    const r = await this.prisma.consultation.updateMany({ where: { id, version: dto.version, status: 'IN_PROGRESS' }, data });
    if (!r.count) throw Errors.conflict('STALE_CONSULTATION', 'Someone else updated this consultation. Reload to see the latest version.');
    return { id, version: c.version + 1, savedAt: new Date() };
  }

  async addObservation(user: AuthUser, ctx: ClinicContext, id: string, dto: { temperatureC?: number; heartRateBpm?: number; respiratoryRate?: number; weightKg?: number; notes?: string }) {
    const c = await this.load(ctx, id);
    if (c.status !== 'IN_PROGRESS') throw Errors.conflict('RECORD_SIGNED', 'This consultation is signed');
    if (dto.temperatureC == null && dto.heartRateBpm == null && dto.respiratoryRate == null && dto.weightKg == null) throw Errors.invalid('EMPTY_OBSERVATION', 'Record at least one measurement');
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.clinicalObservation.create({ data: { consultationId: id, petId: c.petId, ...dto, recordedById: user.id } });
      if (dto.weightKg) {
        await tx.weightLog.create({ data: { petId: c.petId, weightKg: dto.weightKg, measuredAt: new Date(), source: 'CLINIC', recordedById: user.id, notes: 'Measured at clinic' } });
        await tx.pet.update({ where: { id: c.petId }, data: { weightKg: dto.weightKg } });
      }
      return o;
    });
  }

  async addDiagnosis(user: AuthUser, ctx: ClinicContext, id: string, dto: { name: string; code?: string; isDifferential?: boolean; notes?: string }) {
    const c = await this.load(ctx, id);
    if (c.status !== 'IN_PROGRESS') throw Errors.conflict('RECORD_SIGNED', 'This consultation is signed. Add an amendment instead.');
    return this.prisma.diagnosis.create({ data: { petId: c.petId, consultationId: id, clinicId: ctx.clinicId, doctorId: c.doctorId, ...dto } });
  }

  async removeDiagnosis(ctx: ClinicContext, id: string, diagnosisId: string) {
    const c = await this.load(ctx, id);
    if (c.status !== 'IN_PROGRESS') throw Errors.conflict('RECORD_SIGNED', 'Signed diagnoses are kept; add an amendment instead');
    const r = await this.prisma.diagnosis.deleteMany({ where: { id: diagnosisId, consultationId: id } });
    if (!r.count) throw Errors.notFound('Diagnosis');
    return { deleted: true };
  }

  async addTreatment(user: AuthUser, ctx: ClinicContext, id: string, dto: { type: TreatmentType; name: string; description?: string; status?: TreatmentStatus; startDate?: string; endDate?: string }) {
    const c = await this.load(ctx, id);
    if (c.status !== 'IN_PROGRESS') throw Errors.conflict('RECORD_SIGNED', 'This consultation is signed');
    return this.prisma.treatment.create({ data: { petId: c.petId, consultationId: id, clinicId: ctx.clinicId, doctorId: c.doctorId, type: dto.type, name: dto.name, description: dto.description, status: dto.status ?? 'PLANNED', startDate: dto.startDate ? new Date(dto.startDate) : null, endDate: dto.endDate ? new Date(dto.endDate) : null } });
  }

  async updateTreatment(ctx: ClinicContext, treatmentId: string, dto: { status: TreatmentStatus }) {
    const t = await this.prisma.treatment.findFirst({ where: { id: treatmentId, clinicId: ctx.clinicId } });
    if (!t) throw Errors.notFound('Treatment');
    return this.prisma.treatment.update({ where: { id: treatmentId }, data: { status: dto.status, endDate: dto.status === 'COMPLETED' ? new Date() : t.endDate } });
  }

  private snapshot(c: Prisma.ConsultationGetPayload<{ include: { diagnoses: true; treatments: true; observations: true } }>) {
    return {
      summary: c.assessment ?? c.chiefComplaint ?? null,
      ...Object.fromEntries(NOTE_FIELDS.map((f) => [f, c[f]])),
      followUpDate: c.followUpDate?.toISOString().slice(0, 10) ?? null,
      diagnoses: c.diagnoses.map((d) => ({ name: d.name, code: d.code, differential: d.isDifferential })),
      treatments: c.treatments.map((t) => ({ type: t.type, name: t.name, status: t.status })),
      vitals: c.observations.map((o) => ({ temperatureC: o.temperatureC?.toNumber() ?? null, heartRateBpm: o.heartRateBpm, respiratoryRate: o.respiratoryRate, weightKg: o.weightKg?.toNumber() ?? null, at: o.recordedAt })),
    };
  }

  /** Signs the consultation: locks it, writes the verified medical record, schedules follow-up reminders. */
  async sign(user: AuthUser, ctx: ClinicContext, id: string, meta: RequestMeta) {
    const c = await this.prisma.consultation.findFirst({ where: { id, clinicId: ctx.clinicId }, include: { diagnoses: true, treatments: true, observations: true } });
    if (!c) throw Errors.notFound('Consultation');
    if (c.status === 'SIGNED') throw Errors.conflict('ALREADY_SIGNED', 'This consultation is already signed');
    if (!c.assessment && !c.diagnoses.length && !c.plan) throw Errors.invalid('INCOMPLETE_RECORD', 'Add an assessment, diagnosis or plan before signing');
    const tz = await petTimezone(this.prisma, c.petId);
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.consultation.updateMany({ where: { id, status: 'IN_PROGRESS', version: c.version }, data: { status: 'SIGNED', signedAt: new Date(), signedById: user.id, version: c.version + 1 } });
      if (!r.count) throw Errors.conflict('STALE_CONSULTATION', 'This consultation changed. Reload and try again.');
      const content = this.snapshot(c) as Prisma.InputJsonValue;
      const rec = await tx.medicalRecord.create({ data: { petId: c.petId, clinicId: ctx.clinicId, doctorId: c.doctorId, consultationId: id, authorId: user.id, recordType: 'CONSULTATION_NOTE', title: c.chiefComplaint ? `Consultation: ${c.chiefComplaint}` : 'Veterinary consultation', content, occurredAt: c.startedAt, source: 'CLINIC', verificationStatus: 'VERIFIED', signedAt: new Date(), signedById: user.id } });
      await tx.medicalRecordVersion.create({ data: { recordId: rec.id, version: 1, title: rec.title, content, changedById: user.id, changeReason: 'Signed' } });
      for (const t of c.treatments.filter((t) => t.type === 'SURGERY' || t.type === 'PROCEDURE')) {
        await tx.medicalRecord.create({ data: { petId: c.petId, clinicId: ctx.clinicId, doctorId: c.doctorId, consultationId: id, authorId: user.id, recordType: t.type === 'SURGERY' ? 'SURGERY' : 'PROCEDURE', title: t.name, content: { summary: t.description ?? null }, occurredAt: t.startDate ?? c.startedAt, source: 'CLINIC', verificationStatus: 'VERIFIED', signedAt: new Date(), signedById: user.id } });
      }
      await this.reminders.sync(tx, 'FOLLOW_UP', id, c.version + 1, followUpReminders(c, tz));
      await this.outbox.add(tx, { type: 'consultation.signed', aggregateType: 'consultation', aggregateId: id, payload: { petId: c.petId, clinicId: ctx.clinicId } });
    });
    if (c.appointmentId) {
      const a = await this.prisma.appointment.findUnique({ where: { id: c.appointmentId } });
      if (a && (a.status === 'IN_PROGRESS' || a.status === 'CHECKED_IN')) await this.appointments.transitionByClinic(user, ctx, a.id, 'complete', {}, meta);
    }
    await this.audit.log({ actorId: user.id, action: 'consultation.sign', entityType: 'consultation', entityId: id, clinicId: ctx.clinicId, meta });
    return this.get(ctx, id);
  }

  /** Amends a signed consultation: the original value is preserved with author, reason and timestamp (Part 9.2). */
  async amend(user: AuthUser, ctx: ClinicContext, id: string, dto: { field: NoteField | 'followUpDate'; value: string | null; reason: string }, meta: RequestMeta) {
    const c = await this.prisma.consultation.findFirst({ where: { id, clinicId: ctx.clinicId }, include: { diagnoses: true, treatments: true, observations: true } });
    if (!c) throw Errors.notFound('Consultation');
    if (c.status !== 'SIGNED') throw Errors.conflict('NOT_SIGNED', 'Open consultations are edited directly');
    if (!dto.reason?.trim()) throw Errors.invalid('REASON_REQUIRED', 'Give a reason for the amendment');
    const previous = dto.field === 'followUpDate' ? c.followUpDate?.toISOString().slice(0, 10) ?? null : c[dto.field];
    if ((previous ?? null) === (dto.value ?? null)) throw new AppError('NO_CHANGE', 'The new value is the same as the current one', 422);
    const tz = await petTimezone(this.prisma, c.petId);
    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.ConsultationUpdateInput = { version: c.version + 1 };
      if (dto.field === 'followUpDate') data.followUpDate = dto.value ? new Date(dto.value) : null;
      else data[dto.field] = dto.value;
      const updated = await tx.consultation.update({ where: { id }, data, include: { diagnoses: true, treatments: true, observations: true } });
      await tx.clinicalAmendment.create({ data: { consultationId: id, authorId: user.id, reason: dto.reason, previousValue: { field: dto.field, value: previous ?? null }, newValue: { field: dto.field, value: dto.value } } });
      const rec = await tx.medicalRecord.findFirst({ where: { consultationId: id, recordType: 'CONSULTATION_NOTE' } });
      if (rec) {
        const content = this.snapshot(updated) as Prisma.InputJsonValue;
        await tx.medicalRecord.update({ where: { id: rec.id }, data: { content, version: rec.version + 1, verificationStatus: 'AMENDED' } });
        await tx.medicalRecordVersion.create({ data: { recordId: rec.id, version: rec.version + 1, title: rec.title, content, changedById: user.id, changeReason: `Amendment: ${dto.reason}` } });
        await tx.clinicalAmendment.create({ data: { medicalRecordId: rec.id, authorId: user.id, reason: dto.reason, previousValue: { field: dto.field, value: previous ?? null }, newValue: { field: dto.field, value: dto.value } } });
      }
      if (dto.field === 'followUpDate') await this.reminders.sync(tx, 'FOLLOW_UP', id, c.version + 1, followUpReminders(updated, tz));
    });
    await this.audit.log({ actorId: user.id, action: 'consultation.amend', entityType: 'consultation', entityId: id, clinicId: ctx.clinicId, before: { [dto.field]: previous }, after: { [dto.field]: dto.value, reason: dto.reason }, meta });
    return this.get(ctx, id);
  }
}

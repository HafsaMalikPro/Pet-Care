import { Injectable } from '@nestjs/common';
import { DataSource, DoseStatus, Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { HHMM, isValidTimeZone, zonedDateParts, zonedWallTimeToUtc, addDaysIso } from '../../common/utils/time';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { OutboxService } from '../../infrastructure/queues/outbox.service';
import { AccessService } from '../permissions/access.service';
import { asDate, petTimezone } from '../pets/pet-utils';
import { doseTimes, MEDICATION_HORIZON_HOURS } from '../reminders/reminder-rules';
import { ReminderService } from '../reminders/reminder.service';
import { DrugInteractionsService } from './drug-interactions.service';

export interface ItemInput {
  medicationId?: string;
  medicationName: string;
  activeIngredient?: string;
  strength?: string;
  dosage: string;
  route: string;
  frequency: string;
  timesOfDay: string[];
  intervalDays?: number;
  durationDays?: number;
  startDate: string;
  endDate?: string;
  quantity?: string;
  instructions?: string;
  refillsAllowed?: number;
}

export interface PrescriptionInput {
  items: ItemInput[];
  notes?: string;
  prescriberName?: string;
  consultationId?: string;
  doctorId?: string;
  /** Clinic prescribing: acknowledgement of serious interaction warnings. */
  interactionAcknowledgement?: { reason: string; interactionIds: string[] };
}

const RX_INCLUDE = {
  items: { include: { schedules: { orderBy: { version: 'desc' as const } } } },
  doctor: { select: { id: true, displayName: true } },
  clinic: { select: { id: true, name: true } },
  pet: { select: { id: true, name: true } },
} satisfies Prisma.PrescriptionInclude;

/**
 * Prescription-linked medication tracking (Part 10). Dosages are entered by the prescriber or owner
 * as written on the label; PetCare never generates or suggests dosages.
 */
@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly reminders: ReminderService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly interactions: DrugInteractionsService,
  ) {}

  private validateItems(items: ItemInput[]) {
    if (!items.length) throw Errors.invalid('ITEMS_REQUIRED', 'Add at least one medication');
    for (const it of items) {
      if (!it.timesOfDay.length) throw Errors.invalid('TIMES_REQUIRED', `Add at least one dose time for ${it.medicationName}`);
      if (it.timesOfDay.some((t) => !HHMM.test(t))) throw Errors.invalid('INVALID_TIME', 'Dose times must be HH:mm');
      if (new Set(it.timesOfDay).size !== it.timesOfDay.length) throw Errors.invalid('DUPLICATE_TIME', 'Dose times must be unique');
      const end = it.endDate ?? (it.durationDays ? addDaysIso(it.startDate.slice(0, 10), it.durationDays - 1) : undefined);
      if (end && end < it.startDate.slice(0, 10)) throw Errors.invalid('INVALID_END_DATE', 'End date must be on or after the start date');
    }
  }

  private endDateFor(it: ItemInput) {
    return asDate(it.endDate ?? (it.durationDays ? addDaysIso(it.startDate.slice(0, 10), it.durationDays - 1) : undefined)) ?? null;
  }

  /** Recompute a schedule's dose reminders for the rolling horizon (cancels obsolete ones). */
  async syncScheduleReminders(tx: Tx, scheduleId: string) {
    const s = await tx.medicationSchedule.findUniqueOrThrow({ where: { id: scheduleId }, include: { item: { select: { medicationName: true, dosage: true, prescription: { select: { status: true } } } } } });
    if (s.status !== 'ACTIVE' || s.item.prescription.status !== 'ACTIVE') {
      await this.reminders.cancelAll(tx, 'MEDICATION', s.id);
      return;
    }
    const horizon = new Date(Date.now() + MEDICATION_HORIZON_HOURS * 3_600_000);
    const logged = new Set((await tx.medicationLog.findMany({ where: { scheduleId, scheduledFor: { gte: new Date() } }, select: { scheduledFor: true } })).map((l) => l.scheduledFor.getTime()));
    const times = doseTimes(s, new Date(), horizon).filter((t) => !logged.has(t.getTime()));
    await this.reminders.sync(tx, 'MEDICATION', s.id, s.version, times.map((t) => ({ kind: 'medication.dose', scheduledFor: t, petId: s.petId, payload: { medicationName: s.item.medicationName, dosage: s.item.dosage } })), { horizon });
  }

  private async createItems(tx: Tx, prescriptionId: string, petId: string, items: ItemInput[], tz: string, version = 1) {
    for (const it of items) {
      const item = await tx.prescriptionItem.create({
        data: {
          prescriptionId, medicationId: it.medicationId, medicationName: it.medicationName, activeIngredient: it.activeIngredient, strength: it.strength,
          dosage: it.dosage, route: it.route, frequency: it.frequency, timesOfDay: [...it.timesOfDay].sort(), intervalDays: it.intervalDays ?? 1,
          durationDays: it.durationDays, startDate: asDate(it.startDate)!, endDate: this.endDateFor(it), quantity: it.quantity, instructions: it.instructions, refillsAllowed: it.refillsAllowed ?? 0,
        },
      });
      const s = await tx.medicationSchedule.create({ data: { prescriptionItemId: item.id, petId, timezone: tz, timesOfDay: item.timesOfDay, intervalDays: item.intervalDays, startDate: item.startDate, endDate: item.endDate, version } });
      await this.syncScheduleReminders(tx, s.id);
    }
  }

  async create(actor: { userId: string; source: DataSource; clinicId?: string; doctorId?: string | null }, petId: string, dto: PrescriptionInput, meta: RequestMeta, interactionCheck?: Prisma.InputJsonValue) {
    this.validateItems(dto.items);
    const tz = await petTimezone(this.prisma, petId);
    if (!isValidTimeZone(tz)) throw Errors.invalid('INVALID_TIMEZONE', 'Owner timezone is invalid');
    const rx = await this.prisma.$transaction(async (tx) => {
      const p = await tx.prescription.create({
        data: { petId, clinicId: actor.clinicId, doctorId: actor.doctorId ?? null, consultationId: dto.consultationId, prescribedById: actor.userId, prescriberName: dto.prescriberName, source: actor.source, status: 'ACTIVE', notes: dto.notes, interactionCheck },
      });
      await this.createItems(tx, p.id, petId, dto.items, tz);
      await tx.medicationChange.create({ data: { prescriptionId: p.id, changeType: 'CREATED', changedById: actor.userId, after: { ...dto, interactionAcknowledgement: undefined } as unknown as Prisma.InputJsonValue } });
      if (actor.source === 'CLINIC') await this.outbox.add(tx, { type: 'prescription.created', aggregateType: 'prescription', aggregateId: p.id, payload: { petId, clinicId: actor.clinicId } });
      return p;
    });
    await this.audit.log({ actorId: actor.userId, action: 'prescription.create', entityType: 'prescription', entityId: rx.id, clinicId: actor.clinicId, meta });
    return this.prisma.prescription.findUniqueOrThrow({ where: { id: rx.id }, include: RX_INCLUDE });
  }

  async createOwnerReported(user: AuthUser, petId: string, dto: PrescriptionInput, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.create({ userId: user.id, source: 'OWNER' }, petId, dto, meta);
  }

  async createForClinic(user: AuthUser, ctx: ClinicContext, petId: string, dto: PrescriptionInput, meta: RequestMeta) {
    await this.access.assertClinicPet(ctx, petId);
    const doctorId = dto.doctorId ?? ctx.doctorId;
    if (!doctorId) throw Errors.forbidden('Only veterinarians with a doctor profile can prescribe');
    if (ctx.doctorId && doctorId !== ctx.doctorId && !ctx.roles.includes('CLINIC_ADMIN')) throw Errors.forbidden('You can only prescribe as yourself');
    const doctor = await this.prisma.doctor.findFirst({ where: { id: doctorId, clinicId: ctx.clinicId, isActive: true } });
    if (!doctor) throw Errors.invalid('INVALID_DOCTOR', 'Prescribing doctor not found');
    if (dto.consultationId && !(await this.prisma.consultation.count({ where: { id: dto.consultationId, clinicId: ctx.clinicId, petId } }))) throw Errors.notFound('Consultation');
    this.validateItems(dto.items);
    const check = await this.interactions.enforce(petId, dto.items, dto.interactionAcknowledgement, user.id);
    const rx = await this.create({ userId: user.id, source: 'CLINIC', clinicId: ctx.clinicId, doctorId }, petId, { ...dto, prescriberName: doctor.displayName }, meta, check.record);
    if (check.overridden) await this.audit.log({ actorId: user.id, action: 'prescription.interaction_override', entityType: 'prescription', entityId: rx.id, clinicId: ctx.clinicId, metadata: { reason: dto.interactionAcknowledgement?.reason, interactionIds: dto.interactionAcknowledgement?.interactionIds }, meta });
    return rx;
  }

  /** Clinic: preview interaction warnings before prescribing (same lookup the create path enforces). */
  async checkInteractions(ctx: ClinicContext, petId: string, items: { medicationId?: string; medicationName: string; activeIngredient?: string }[]) {
    await this.access.assertClinicPet(ctx, petId);
    return this.interactions.check(petId, items);
  }

  private async load(id: string) {
    const rx = await this.prisma.prescription.findUnique({ where: { id }, include: RX_INCLUDE });
    if (!rx) throw Errors.notFound('Prescription');
    return rx;
  }

  private async assertWrite(user: AuthUser, rx: { petId: string; source: DataSource; clinicId: string | null }, ctx?: ClinicContext) {
    if (ctx) {
      if (rx.clinicId !== ctx.clinicId) throw Errors.forbidden('Only the prescribing clinic can change this prescription');
      return;
    }
    await this.access.assertPet(user, rx.petId, 'OWNER');
    if (rx.source === 'CLINIC') throw Errors.forbidden('Clinic prescriptions can only be changed by the prescribing clinic');
  }

  async get(user: AuthUser, id: string, ctx?: ClinicContext) {
    const rx = await this.load(id);
    if (ctx) {
      const acc = await this.access.assertClinicPet(ctx, rx.petId);
      if (!acc.fullHistory && rx.clinicId !== ctx.clinicId) throw Errors.notFound('Prescription');
    } else await this.access.assertPet(user, rx.petId, 'VIEW_MEDICAL_RECORDS');
    const changes = await this.prisma.medicationChange.findMany({ where: { prescriptionId: id }, orderBy: { createdAt: 'desc' } });
    return { ...rx, changes };
  }

  async listForPet(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.prisma.prescription.findMany({ where: { petId, status: { not: 'DRAFT' } }, orderBy: [{ status: 'asc' }, { issuedAt: 'desc' }], include: RX_INCLUDE });
  }

  /** A change replaces the previous schedule (SUPERSEDED, reminders cancelled) without duplicate notifications. */
  async update(user: AuthUser, id: string, dto: PrescriptionInput & { reason?: string }, meta: RequestMeta, ctx?: ClinicContext) {
    const rx = await this.load(id);
    await this.assertWrite(user, rx, ctx);
    if (rx.status !== 'ACTIVE') throw Errors.conflict('PRESCRIPTION_NOT_ACTIVE', 'Only active prescriptions can be changed');
    this.validateItems(dto.items);
    const tz = await petTimezone(this.prisma, rx.petId);
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.prescription.updateMany({ where: { id, version: rx.version }, data: { version: rx.version + 1, notes: dto.notes ?? rx.notes } });
      if (!r.count) throw Errors.conflict('STALE_PRESCRIPTION', 'This prescription was changed by someone else. Reload and try again.');
      const old = await tx.medicationSchedule.findMany({ where: { item: { prescriptionId: id }, status: 'ACTIVE' } });
      for (const s of old) {
        await tx.medicationSchedule.update({ where: { id: s.id }, data: { status: 'SUPERSEDED' } });
        await this.reminders.cancelAll(tx, 'MEDICATION', s.id);
      }
      const today = zonedDateParts(new Date(), tz).dateIso;
      await tx.prescriptionItem.updateMany({ where: { prescriptionId: id, OR: [{ endDate: null }, { endDate: { gt: new Date(today) } }] }, data: { endDate: new Date(addDaysIso(today, -1)) } });
      await this.createItems(tx, id, rx.petId, dto.items, tz, rx.version + 1);
      await tx.medicationChange.create({ data: { prescriptionId: id, changeType: 'UPDATED', changedById: user.id, before: rx.items.map(({ schedules: _s, ...i }) => i) as unknown as Prisma.InputJsonValue, after: dto.items as unknown as Prisma.InputJsonValue, reason: dto.reason } });
      if (rx.source === 'CLINIC') await this.outbox.add(tx, { type: 'prescription.updated', aggregateType: 'prescription', aggregateId: id, payload: { petId: rx.petId, clinicId: rx.clinicId } });
    });
    await this.audit.log({ actorId: user.id, action: 'prescription.update', entityType: 'prescription', entityId: id, clinicId: rx.clinicId, meta });
    return this.get(user, id, ctx);
  }

  /** Discontinuing stops all future dose reminders (Part 10.3). */
  async discontinue(user: AuthUser, id: string, reason: string | undefined, meta: RequestMeta, ctx?: ClinicContext) {
    const rx = await this.load(id);
    await this.assertWrite(user, rx, ctx);
    if (rx.status !== 'ACTIVE') throw Errors.conflict('PRESCRIPTION_NOT_ACTIVE', 'This prescription is not active');
    await this.prisma.$transaction(async (tx) => {
      await tx.prescription.update({ where: { id }, data: { status: 'DISCONTINUED', discontinuedAt: new Date(), discontinueReason: reason, version: rx.version + 1 } });
      const schedules = await tx.medicationSchedule.findMany({ where: { item: { prescriptionId: id }, status: 'ACTIVE' } });
      for (const s of schedules) {
        await tx.medicationSchedule.update({ where: { id: s.id }, data: { status: 'STOPPED' } });
        await this.reminders.cancelAll(tx, 'MEDICATION', s.id);
      }
      await tx.medicationChange.create({ data: { prescriptionId: id, changeType: 'DISCONTINUED', changedById: user.id, reason } });
      if (rx.source === 'CLINIC') await this.outbox.add(tx, { type: 'prescription.discontinued', aggregateType: 'prescription', aggregateId: id, payload: { petId: rx.petId, clinicId: rx.clinicId } });
    });
    await this.audit.log({ actorId: user.id, action: 'prescription.discontinue', entityType: 'prescription', entityId: id, clinicId: rx.clinicId, metadata: { reason }, meta });
    return this.get(user, id, ctx);
  }

  /** Daily checklist of doses (Part 10.2) for one date in the viewer's timezone. */
  async doses(user: AuthUser, dateIso: string, timezone: string, petId?: string) {
    const ids = petId ? [(await this.access.assertPet(user, petId, 'VIEW_PET_PROFILE')).pet.id] : await this.access.accessiblePetIds(user.id);
    const from = zonedWallTimeToUtc(dateIso, '00:00', timezone);
    const to = zonedWallTimeToUtc(addDaysIso(dateIso, 1), '00:00', timezone);
    const schedules = await this.prisma.medicationSchedule.findMany({
      // startDate/endDate are DATE columns: Prisma compares them by calendar date only, so use padded date bounds
      // (the schedule's own timezone may differ from the viewer's) and let doseTimes() filter exactly.
      where: { petId: { in: ids }, status: { in: ['ACTIVE', 'COMPLETED', 'SUPERSEDED', 'STOPPED'] }, startDate: { lte: new Date(addDaysIso(dateIso, 1)) }, OR: [{ endDate: null }, { endDate: { gte: new Date(addDaysIso(dateIso, -1)) } }], item: { prescription: { status: { in: ['ACTIVE', 'COMPLETED', 'DISCONTINUED'] } } } },
      include: { item: { include: { prescription: { select: { id: true, status: true, source: true, discontinuedAt: true, clinic: { select: { name: true } } } } } }, pet: { select: { id: true, name: true, status: true } }, logs: { where: { scheduledFor: { gte: from, lt: to } } } },
    });
    const canLog = new Set(await this.access.accessiblePetIds(user.id, 'MANAGE_MEDICATION_LOGS'));
    const out = [];
    for (const s of schedules) {
      if (s.pet.status !== 'ACTIVE') continue;
      for (const at of doseTimes(s, from, to)) {
        // Superseded/stopped schedules only show doses that were already due or logged before the change.
        const log = s.logs.find((l) => l.scheduledFor.getTime() === at.getTime());
        if (s.status !== 'ACTIVE' && !log && at > s.updatedAt) continue;
        out.push({
          // The schedule's own time zone: prescribed times are wall-clock times there (see docs/MEDICATION_TIME_ZONES.md).
          scheduleId: s.id, scheduledFor: at, timezone: s.timezone, pet: s.pet, prescriptionId: s.item.prescription.id, source: s.item.prescription.source, clinic: s.item.prescription.clinic?.name ?? null,
          medicationName: s.item.medicationName, strength: s.item.strength, dosage: s.item.dosage, route: s.item.route, instructions: s.item.instructions,
          log: log ? { id: log.id, status: log.status, administeredAt: log.administeredAt, notes: log.notes, sideEffects: log.sideEffects, loggedById: log.loggedById } : null,
          canLog: canLog.has(s.petId) && s.status === 'ACTIVE',
        });
      }
    }
    return out.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
  }

  /** Record a dose as given / missed / skipped. Idempotent per (schedule, scheduled time). */
  async logDose(user: AuthUser, scheduleId: string, dto: { scheduledFor: string; status: DoseStatus; administeredAt?: string; notes?: string; sideEffects?: string }) {
    const s = await this.prisma.medicationSchedule.findUnique({ where: { id: scheduleId } });
    if (!s) throw Errors.notFound('Medication schedule');
    await this.access.assertPet(user, s.petId, 'MANAGE_MEDICATION_LOGS');
    const at = new Date(dto.scheduledFor);
    const valid = doseTimes(s, new Date(at.getTime() - 1000), new Date(at.getTime() + 1000)).some((t) => t.getTime() === at.getTime());
    if (!valid) throw Errors.invalid('INVALID_DOSE_TIME', 'This time is not a scheduled dose');
    if (at.getTime() > Date.now() + 12 * 3_600_000) throw Errors.invalid('DOSE_IN_FUTURE', 'You can log doses up to 12 hours in advance');
    const data = { status: dto.status, administeredAt: dto.status === 'GIVEN' ? (dto.administeredAt ? new Date(dto.administeredAt) : new Date()) : null, notes: dto.notes, sideEffects: dto.sideEffects, loggedById: user.id };
    const log = await this.prisma.$transaction(async (tx) => {
      const l = await tx.medicationLog.upsert({ where: { scheduleId_scheduledFor: { scheduleId, scheduledFor: at } }, update: data, create: { scheduleId, petId: s.petId, scheduledFor: at, ...data } });
      await tx.reminder.updateMany({ where: { sourceType: 'MEDICATION', sourceId: scheduleId, status: 'SCHEDULED', scheduledFor: at }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      return l;
    });
    await this.audit.log({ actorId: user.id, action: 'medication.dose_logged', entityType: 'medication_log', entityId: log.id, metadata: { status: dto.status } });
    return log;
  }

  async logs(user: AuthUser, petId: string, limit = 100) {
    await this.access.assertPet(user, petId, 'VIEW_PET_PROFILE');
    const rows = await this.prisma.medicationLog.findMany({ where: { petId }, orderBy: { scheduledFor: 'desc' }, take: Math.min(limit, 500), include: { schedule: { select: { item: { select: { medicationName: true, dosage: true } } } } } });
    const people = await this.prisma.userProfile.findMany({ where: { userId: { in: [...new Set(rows.map((r) => r.loggedById))] } }, select: { userId: true, firstName: true, lastName: true } });
    const name = new Map(people.map((p) => [p.userId, `${p.firstName} ${p.lastName}`]));
    return rows.map((r) => ({ ...r, loggedByName: name.get(r.loggedById) ?? null }));
  }
}

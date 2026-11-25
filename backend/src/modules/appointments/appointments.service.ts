import { Inject, Injectable } from '@nestjs/common';
import { AppointmentStatus, Prisma } from '@prisma/client';
import Redis from 'ioredis';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { shortReference } from '../../common/utils/crypto';
import { zonedDateParts, zonedWallTimeToUtc, addDaysIso } from '../../common/utils/time';
import { isDeadlock, retryOnDeadlock } from '../../infrastructure/database/deadlock-retry';
import { IdempotencyService } from '../../infrastructure/database/idempotency.service';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { OutboxService } from '../../infrastructure/queues/outbox.service';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { publishRealtime } from '../notifications/realtime.gateway';
import { AccessService } from '../permissions/access.service';
import { appointmentReminders, DEFAULT_APPOINTMENT_LEADS } from '../reminders/reminder-rules';
import { ReminderService } from '../reminders/reminder.service';
import { AvailabilityService } from '../scheduling/availability.service';
import { clinicSettings } from '../scheduling/clinic-settings';

type Actor = 'OWNER' | 'CLINIC' | 'SYSTEM';
const ACTIVE: AppointmentStatus[] = ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'];

/** Allowed transitions (PROJECT_DOCUMENTATION §7.1). Anything else is rejected server-side. */
export const TRANSITIONS: Record<string, { from: AppointmentStatus[]; to: AppointmentStatus; by: Actor[] }> = {
  confirm: { from: ['PENDING'], to: 'CONFIRMED', by: ['CLINIC'] },
  requestReschedule: { from: ['PENDING', 'CONFIRMED'], to: 'RESCHEDULE_REQUESTED', by: ['CLINIC'] },
  checkIn: { from: ['CONFIRMED'], to: 'CHECKED_IN', by: ['CLINIC'] },
  start: { from: ['CHECKED_IN', 'CONFIRMED'], to: 'IN_PROGRESS', by: ['CLINIC'] },
  complete: { from: ['IN_PROGRESS', 'CHECKED_IN'], to: 'COMPLETED', by: ['CLINIC'] },
  noShow: { from: ['CONFIRMED', 'PENDING'], to: 'NO_SHOW', by: ['CLINIC'] },
  cancelByOwner: { from: ACTIVE, to: 'CANCELLED_BY_OWNER', by: ['OWNER'] },
  cancelByClinic: { from: ACTIVE, to: 'CANCELLED_BY_CLINIC', by: ['CLINIC'] },
};

const DETAIL_INCLUDE = {
  pet: { select: { id: true, name: true, species: { select: { code: true, name: true } }, breed: { select: { name: true } }, dateOfBirth: true, weightKg: true, isDemo: true, primaryOwnerId: true, allergies: { select: { allergen: true, severity: true } } } },
  clinic: { select: { id: true, name: true, slug: true, phone: true, currency: true, settings: true, policies: true } },
  branch: { select: { id: true, name: true, addressLine1: true, city: true, timezone: true, phone: true } },
  doctor: { select: { id: true, displayName: true } },
  service: { select: { id: true, name: true, durationMinutes: true, price: true, consultationType: true } },
  bookedBy: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true, phone: true } } } },
  statusHistory: { orderBy: { createdAt: 'asc' as const } },
  consultation: { select: { id: true, status: true } },
} satisfies Prisma.AppointmentInclude;

export interface BookInput {
  petId: string;
  clinicId: string;
  branchId: string;
  serviceId: string;
  doctorId?: string;
  startAt: string;
  reason?: string;
  ownerNotes?: string;
  documentIds?: string[];
  shareFullHistory?: boolean;
  holdId?: string;
}

/**
 * A write lost a race for an overlapping slot: the no-overlap exclusion constraint fired, or the transaction was still
 * a deadlock victim after retries (concurrent writers on the same doctor or pet). Either way the answer is 409.
 */
const isExclusion = (e: unknown) => (e instanceof Error && (e.message.includes('23P01') || e.message.includes('exclusion constraint'))) || isDeadlock(e);

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly availability: AvailabilityService,
    private readonly reminders: ReminderService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Reads through `db`: inside a write transaction it must be `tx`, or each transaction would need a second pooled connection. */
  private async leadTimes(db: Tx, petId: string) {
    const pet = await db.pet.findUnique({ where: { id: petId }, select: { primaryOwnerId: true } });
    const pref = pet ? await db.notificationPreference.findUnique({ where: { userId_category: { userId: pet.primaryOwnerId, category: 'APPOINTMENT' } } }) : null;
    return pref?.leadTimeMinutes ? [...new Set([pref.leadTimeMinutes, 120])] : DEFAULT_APPOINTMENT_LEADS;
  }

  private async afterChange(tx: Tx, a: { id: string; petId: string; clinicId: string; startAt: Date; status: AppointmentStatus; version: number }, event: string, extra: Record<string, unknown> = {}) {
    await this.reminders.sync(tx, 'APPOINTMENT', a.id, a.version, appointmentReminders(a, await this.leadTimes(tx, a.petId)));
    await this.outbox.add(tx, { type: `appointment.${event}`, aggregateType: 'appointment', aggregateId: a.id, payload: { clinicId: a.clinicId, petId: a.petId, status: a.status, version: a.version, ...extra } });
  }

  private realtime(clinicId: string, appointmentId: string) {
    void publishRealtime(this.redis, { event: 'appointment.changed', clinicId, data: { appointmentId } });
  }

  /** Picks the least-busy doctor among those free for the slot ("any available doctor"). */
  private async pickDoctor(candidates: string[], startAt: Date, tz: string) {
    if (candidates.length === 1) return candidates[0];
    const day = zonedDateParts(startAt, tz).dateIso;
    const from = zonedWallTimeToUtc(day, '00:00', tz), to = zonedWallTimeToUtc(addDaysIso(day, 1), '00:00', tz);
    const counts = await this.prisma.appointment.groupBy({ by: ['doctorId'], where: { doctorId: { in: candidates }, startAt: { gte: from, lt: to }, status: { in: ACTIVE } }, _count: true });
    const load = new Map(counts.map((c) => [c.doctorId, c._count]));
    return [...candidates].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
  }

  private async validateBooking(user: AuthUser, dto: BookInput) {
    const { pet } = await this.access.assertPet(user, dto.petId, 'BOOK_APPOINTMENTS');
    if (pet.status !== 'ACTIVE') throw Errors.invalid('PET_INACTIVE', 'This pet profile is archived');
    const clinic = await this.prisma.clinic.findUnique({ where: { id: dto.clinicId } });
    if (!clinic || clinic.closedAt) throw Errors.notFound('Clinic');
    if (clinic.verificationStatus !== 'VERIFIED') throw Errors.invalid('CLINIC_NOT_VERIFIED', 'This clinic is not accepting online bookings yet');
    const [branch, service, species] = await Promise.all([
      this.prisma.clinicBranch.findFirst({ where: { id: dto.branchId, clinicId: dto.clinicId, isActive: true } }),
      this.prisma.clinicService.findFirst({ where: { id: dto.serviceId, clinicId: dto.clinicId, isActive: true } }),
      this.prisma.species.findUniqueOrThrow({ where: { id: pet.speciesId } }),
    ]);
    if (!branch) throw Errors.notFound('Branch');
    if (!service || !service.onlineBookable) throw Errors.invalid('SERVICE_NOT_BOOKABLE', 'This service can’t be booked online. Please contact the clinic.');
    if (service.supportedSpecies.length && !service.supportedSpecies.includes(species.code)) throw Errors.invalid('SPECIES_NOT_SUPPORTED', `${service.name} is not offered for ${species.name.toLowerCase()}s`);
    if (dto.documentIds?.length) {
      const owned = await this.prisma.medicalDocument.count({ where: { id: { in: dto.documentIds }, petId: dto.petId, deletedAt: null, status: 'AVAILABLE' } });
      if (owned !== new Set(dto.documentIds).size) throw Errors.invalid('INVALID_DOCUMENTS', 'Attached documents must belong to this pet');
    }
    return { pet, clinic, branch, service, settings: clinicSettings(clinic.settings) };
  }

  private async resolveSlot(dto: BookInput, tz: string, excludeAppointmentId?: string) {
    const startAt = new Date(dto.startAt);
    if (Number.isNaN(startAt.getTime())) throw Errors.invalid('INVALID_TIME', 'Invalid start time');
    const day = zonedDateParts(startAt, tz).dateIso;
    const avail = await this.availability.compute({ clinicId: dto.clinicId, branchId: dto.branchId, serviceId: dto.serviceId, doctorId: dto.doctorId, from: day, days: 1, excludeAppointmentId });
    const slot = avail.days[0]?.slots.find((s) => s.startAt === startAt.toISOString());
    if (!slot) throw new AppError('SLOT_UNAVAILABLE', 'That time is no longer available. Please choose another slot.', 409);
    const doctorId = dto.doctorId ?? (await this.pickDoctor(slot.doctorIds, startAt, tz));
    return { startAt, endAt: new Date(slot.endAt), doctorId };
  }

  /** Temporary reservation while the owner completes the booking form (auto-expires). */
  async hold(user: AuthUser, dto: BookInput) {
    const { branch, settings } = await this.validateBooking(user, dto);
    const { startAt, endAt, doctorId } = await this.resolveSlot(dto, branch.timezone);
    await this.prisma.appointment.deleteMany({ where: { bookedById: user.id, status: 'DRAFT' } }); // one hold per user
    try {
      const a = await this.writeTx({ doctorId, petId: dto.petId }, (tx) => tx.appointment.create({
        data: { reference: shortReference('PC'), petId: dto.petId, bookedById: user.id, clinicId: dto.clinicId, branchId: dto.branchId, doctorId, serviceId: dto.serviceId, startAt, endAt, status: 'DRAFT', holdExpiresAt: new Date(Date.now() + settings.reservationHoldMinutes * 60_000) },
      }));
      return { holdId: a.id, doctorId, startAt, endAt, expiresAt: a.holdExpiresAt };
    } catch (e) {
      if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'Someone just reserved that time. Please choose another slot.', 409);
      throw e;
    }
  }

  async book(user: AuthUser, dto: BookInput, idempotencyKey: string | undefined, meta: RequestMeta) {
    return this.idempotency.run(user.id, 'appointment.book', idempotencyKey, dto, async () => {
      const { branch, service, settings } = await this.validateBooking(user, dto);
      const status: AppointmentStatus = settings.requireConfirmation ? 'PENDING' : 'CONFIRMED';
      let hold = null;
      if (dto.holdId) {
        hold = await this.prisma.appointment.findFirst({ where: { id: dto.holdId, bookedById: user.id, status: 'DRAFT' } });
        if (!hold || !hold.holdExpiresAt || hold.holdExpiresAt < new Date()) throw new AppError('HOLD_EXPIRED', 'Your reservation expired. Please choose the time again.', 409);
        if (hold.petId !== dto.petId || hold.serviceId !== dto.serviceId || hold.startAt.toISOString() !== new Date(dto.startAt).toISOString()) throw Errors.invalid('HOLD_MISMATCH', 'Booking details do not match your reservation');
      }
      const slot = hold ? { startAt: hold.startAt, endAt: hold.endAt, doctorId: hold.doctorId } : await this.resolveSlot(dto, branch.timezone);
      try {
        const a = await this.writeTx({ doctorId: slot.doctorId, petId: dto.petId }, async (tx) => {
          const data = {
            status, reason: dto.reason, ownerNotes: dto.ownerNotes, attachedDocumentIds: dto.documentIds ?? [], holdExpiresAt: null,
            confirmedAt: status === 'CONFIRMED' ? new Date() : null, type: service.consultationType,
          };
          const appt = hold
            ? await tx.appointment.update({ where: { id: hold.id }, data: { ...data, version: { increment: 1 } } })
            : await tx.appointment.create({ data: { ...data, reference: shortReference('PC'), petId: dto.petId, bookedById: user.id, clinicId: dto.clinicId, branchId: dto.branchId, doctorId: slot.doctorId, serviceId: dto.serviceId, startAt: slot.startAt, endAt: slot.endAt, source: 'ONLINE' } });
          await tx.appointmentService.create({ data: { appointmentId: appt.id, serviceId: service.id, price: service.price } });
          await tx.appointmentStatusHistory.create({ data: { appointmentId: appt.id, fromStatus: hold ? 'DRAFT' : null, toStatus: status, changedById: user.id, reason: 'Booked online' } });
          if (dto.shareFullHistory) {
            await tx.medicalRecordAccess.upsert({ where: { petId_clinicId: { petId: dto.petId, clinicId: dto.clinicId } }, update: { scope: 'FULL', revokedAt: null, grantedById: user.id }, create: { petId: dto.petId, clinicId: dto.clinicId, scope: 'FULL', grantedById: user.id } });
          }
          await this.afterChange(tx, appt, 'booked');
          return appt;
        });
        await this.audit.log({ actorId: user.id, action: 'appointment.book', entityType: 'appointment', entityId: a.id, clinicId: a.clinicId, meta });
        this.realtime(a.clinicId, a.id);
        return this.prisma.appointment.findUniqueOrThrow({ where: { id: a.id }, include: DETAIL_INCLUDE });
      } catch (e) {
        if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'That time was just booked by someone else. Please choose another slot.', 409);
        throw e;
      }
    });
  }

  /** Staff-created appointment (phone / walk-in). Confirmed immediately; lead time not enforced. */
  async createForClinic(user: AuthUser, ctx: ClinicContext, dto: Omit<BookInput, 'clinicId'>, meta: RequestMeta) {
    await this.access.assertClinicPet(ctx, dto.petId);
    this.access.assertBranch(ctx, dto.branchId);
    if (!dto.doctorId) throw Errors.invalid('DOCTOR_REQUIRED', 'Choose a doctor');
    const branch = await this.prisma.clinicBranch.findFirst({ where: { id: dto.branchId, clinicId: ctx.clinicId } });
    const service = await this.prisma.clinicService.findFirst({ where: { id: dto.serviceId, clinicId: ctx.clinicId, isActive: true } });
    if (!branch || !service) throw Errors.notFound('Branch or service');
    const startAt = new Date(dto.startAt);
    if (!(await this.availability.isOffered({ clinicId: ctx.clinicId, branchId: dto.branchId, serviceId: dto.serviceId, doctorId: dto.doctorId, startAt, ignoreLeadTime: true }))) {
      throw new AppError('SLOT_UNAVAILABLE', 'That time is not available for this doctor', 409);
    }
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: dto.petId } });
    try {
      const a = await this.writeTx({ doctorId: dto.doctorId, petId: dto.petId }, async (tx) => {
        const appt = await tx.appointment.create({ data: { reference: shortReference('PC'), petId: dto.petId, bookedById: pet.primaryOwnerId, clinicId: ctx.clinicId, branchId: dto.branchId, doctorId: dto.doctorId!, serviceId: dto.serviceId, startAt, endAt: new Date(startAt.getTime() + service.durationMinutes * 60_000), status: 'CONFIRMED', confirmedAt: new Date(), source: 'CLINIC', reason: dto.reason, type: service.consultationType } });
        await tx.appointmentService.create({ data: { appointmentId: appt.id, serviceId: service.id, price: service.price } });
        await tx.appointmentStatusHistory.create({ data: { appointmentId: appt.id, toStatus: 'CONFIRMED', changedById: user.id, reason: 'Created by clinic' } });
        await this.afterChange(tx, appt, 'confirmed', { createdByClinic: true });
        return appt;
      });
      await this.audit.log({ actorId: user.id, action: 'appointment.clinic_create', entityType: 'appointment', entityId: a.id, clinicId: ctx.clinicId, meta });
      this.realtime(ctx.clinicId, a.id);
      return this.detailForClinic(ctx, a.id);
    } catch (e) {
      if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'That time overlaps another appointment', 409);
      throw e;
    }
  }

  // ── Queries ──
  async listForOwner(user: AuthUser, q: { scope?: 'upcoming' | 'past'; petId?: string; status?: AppointmentStatus; page: number; pageSize: number }) {
    const ids = q.petId ? [(await this.access.assertPet(user, q.petId)).pet.id] : await this.access.accessiblePetIds(user.id);
    const now = new Date();
    const status: Prisma.AppointmentWhereInput['status'] = q.status ?? (q.scope === 'upcoming' ? { in: [...ACTIVE, 'CHECKED_IN', 'IN_PROGRESS'] } : { not: 'DRAFT' });
    const where: Prisma.AppointmentWhereInput = {
      petId: { in: ids }, status,
      ...(q.scope === 'upcoming' ? { endAt: { gte: now } } : q.scope === 'past' ? { OR: [{ endAt: { lt: now } }, { status: { in: ['COMPLETED', 'CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC', 'NO_SHOW'] } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.appointment.findMany({ where, orderBy: { startAt: q.scope === 'past' ? 'desc' : 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true } }, clinic: { select: { id: true, name: true, slug: true } }, branch: { select: { name: true, timezone: true } }, doctor: { select: { displayName: true } }, service: { select: { name: true } }, review: { select: { id: true } } } }),
      this.prisma.appointment.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  async detailForOwner(user: AuthUser, id: string) {
    const a = await this.prisma.appointment.findUnique({ where: { id }, include: { ...DETAIL_INCLUDE, review: { select: { id: true, rating: true } } } });
    if (!a || a.status === 'DRAFT') throw Errors.notFound('Appointment');
    const acc = await this.access.petAccess(user, a.petId);
    if (!acc) throw Errors.notFound('Appointment');
    const settings = clinicSettings(a.clinic.settings);
    const { settings: _s, ...clinic } = a.clinic;
    return { ...a, clinic, policy: { cancellationWindowHours: settings.cancellationWindowHours, allowOwnerReschedule: settings.allowOwnerReschedule, text: a.clinic.policies }, canManage: acc.permissions.has('BOOK_APPOINTMENTS') };
  }

  async listForClinic(ctx: ClinicContext, q: { from?: string; to?: string; status?: AppointmentStatus; doctorId?: string; branchId?: string; serviceId?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.AppointmentWhereInput = {
      clinicId: ctx.clinicId, status: q.status ?? { not: 'DRAFT' },
      ...(ctx.branchId ? { branchId: ctx.branchId } : q.branchId ? { branchId: q.branchId } : {}),
      ...(q.doctorId ? { doctorId: q.doctorId } : {}), ...(q.serviceId ? { serviceId: q.serviceId } : {}),
      ...(q.from || q.to ? { startAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } } : {}),
      ...(q.q ? { OR: [{ reference: { contains: q.q, mode: 'insensitive' } }, { pet: { name: { contains: q.q, mode: 'insensitive' } } }, { bookedBy: { email: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.appointment.findMany({ where, orderBy: { startAt: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true, species: { select: { name: true } }, isDemo: true } }, bookedBy: { select: { profile: { select: { firstName: true, lastName: true, phone: true } } } }, doctor: { select: { id: true, displayName: true } }, branch: { select: { id: true, name: true, timezone: true } }, service: { select: { id: true, name: true } } } }),
      this.prisma.appointment.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  async calendar(ctx: ClinicContext, from: Date, to: Date) {
    if (to.getTime() - from.getTime() > 62 * 86_400_000) throw Errors.invalid('RANGE_TOO_LARGE', 'Calendar range is limited to 62 days');
    return this.prisma.appointment.findMany({
      where: { clinicId: ctx.clinicId, status: { notIn: ['DRAFT'] }, startAt: { lt: to }, endAt: { gt: from }, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
      orderBy: { startAt: 'asc' },
      select: { id: true, reference: true, startAt: true, endAt: true, status: true, type: true, doctorId: true, branchId: true, serviceId: true, pet: { select: { name: true, species: { select: { name: true } } } }, service: { select: { name: true } }, doctor: { select: { displayName: true } }, branch: { select: { name: true } } },
    });
  }

  async detailForClinic(ctx: ClinicContext, id: string) {
    const a = await this.prisma.appointment.findFirst({ where: { id, clinicId: ctx.clinicId, status: { not: 'DRAFT' } }, include: { ...DETAIL_INCLUDE, notes: { orderBy: { createdAt: 'desc' } } } });
    if (!a) throw Errors.notFound('Appointment');
    this.access.assertBranch(ctx, a.branchId);
    const docs = a.attachedDocumentIds.length ? await this.prisma.medicalDocument.findMany({ where: { id: { in: a.attachedDocumentIds }, deletedAt: null }, select: { id: true, title: true, category: true } }) : [];
    const authors = await this.prisma.userProfile.findMany({ where: { userId: { in: a.notes.map((n) => n.authorId) } }, select: { userId: true, firstName: true, lastName: true } });
    const name = new Map(authors.map((p) => [p.userId, `${p.firstName} ${p.lastName}`]));
    const { settings: _s, ...clinic } = a.clinic;
    // Receptionists see logistics, not clinical details (Part 4.3).
    const clinical = ctx.permissions.has('clinic:clinical.read');
    return { ...a, clinic, pet: clinical ? a.pet : { ...a.pet, allergies: a.pet.allergies }, attachedDocuments: docs, notes: a.notes.map((n) => ({ ...n, authorName: name.get(n.authorId) ?? null })), canClinical: clinical };
  }

  // ── Transitions ──
  private async load(id: string) {
    const a = await this.prisma.appointment.findUnique({ where: { id } });
    if (!a || a.status === 'DRAFT') throw Errors.notFound('Appointment');
    return a;
  }

  /**
   * Appointment write transaction. It first takes transaction-scoped advisory locks on the doctor and the pet (always
   * in the same sorted order), so concurrent writers for the same doctor or pet queue for a few milliseconds instead
   * of deadlocking inside the no-overlap exclusion constraints: the loser then sees the committed winner and gets a
   * clean 409. The constraints stay the guarantee; the locks only order the contenders. A deadlock that still happens
   * (e.g. with a writer outside this service) is retried from the start.
   */
  private writeTx<T>(keys: { doctorId?: string | null; petId: string }, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const locks = [keys.doctorId && `appointment:doctor:${keys.doctorId}`, `appointment:pet:${keys.petId}`].filter((k): k is string => Boolean(k)).sort();
    return retryOnDeadlock(() => this.prisma.$transaction(async (tx) => {
      for (const k of locks) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${k}, 0))`;
      return fn(tx);
    }));
  }

  private async move(actorId: string, a: { id: string; version: number; status: AppointmentStatus; petId: string; doctorId: string | null }, to: AppointmentStatus, data: Prisma.AppointmentUncheckedUpdateManyInput, reason: string | undefined, event: string, metadata?: Record<string, unknown>) {
    const updated = await this.writeTx({ doctorId: typeof data.doctorId === 'string' ? data.doctorId : a.doctorId, petId: a.petId }, async (tx) => {
      const r = await tx.appointment.updateMany({ where: { id: a.id, version: a.version, status: a.status }, data: { ...data, status: to, version: a.version + 1 } });
      if (!r.count) throw Errors.conflict('STALE_APPOINTMENT', 'This appointment was just changed. Reload and try again.');
      await tx.appointmentStatusHistory.create({ data: { appointmentId: a.id, fromStatus: a.status, toStatus: to, changedById: actorId, reason, metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined } });
      const fresh = await tx.appointment.findUniqueOrThrow({ where: { id: a.id } });
      await this.afterChange(tx, fresh, event, { reason, ...metadata });
      return fresh;
    });
    this.realtime(updated.clinicId, updated.id);
    return updated;
  }

  async transitionByClinic(user: AuthUser, ctx: ClinicContext, id: string, action: keyof typeof TRANSITIONS, opts: { reason?: string; proposedStartAt?: string } = {}, meta?: RequestMeta) {
    const a = await this.load(id);
    if (a.clinicId !== ctx.clinicId) throw Errors.notFound('Appointment');
    this.access.assertBranch(ctx, a.branchId);
    const t = TRANSITIONS[action];
    if (!t || !t.by.includes('CLINIC')) throw Errors.forbidden();
    if (!t.from.includes(a.status)) throw Errors.conflict('INVALID_TRANSITION', `Can’t ${action.replace(/([A-Z])/g, ' $1').toLowerCase()} an appointment that is ${a.status.toLowerCase().replace(/_/g, ' ')}`);
    if (action === 'noShow' && a.startAt > new Date()) throw Errors.invalid('TOO_EARLY', 'An appointment can only be marked as a no-show after its start time');
    if (action === 'cancelByClinic' && !opts.reason) throw Errors.invalid('REASON_REQUIRED', 'Give the owner a reason for the cancellation');
    if (action === 'checkIn' && a.startAt.getTime() - Date.now() > 12 * 3_600_000) throw Errors.invalid('TOO_EARLY', 'Patients can be checked in on the day of the appointment');
    const data: Prisma.AppointmentUncheckedUpdateManyInput = {};
    if (action === 'confirm') data.confirmedAt = new Date();
    if (action === 'checkIn') data.checkedInAt = new Date();
    if (action === 'start') { data.startedAt = new Date(); if (a.status === 'CONFIRMED') data.checkedInAt = new Date(); }
    if (action === 'complete') data.completedAt = new Date();
    if (action === 'cancelByClinic') { data.cancellationReason = opts.reason; data.cancelledById = user.id; }
    if (action === 'requestReschedule') {
      if (opts.proposedStartAt) {
        const p = new Date(opts.proposedStartAt);
        if (!(await this.availability.isOffered({ clinicId: a.clinicId, branchId: a.branchId, serviceId: a.serviceId!, doctorId: a.doctorId, startAt: p, excludeAppointmentId: a.id, ignoreLeadTime: true }))) throw new AppError('SLOT_UNAVAILABLE', 'The proposed time is not available', 409);
        data.proposedStartAt = p;
      } else data.proposedStartAt = null;
    }
    const updated = await this.move(user.id, a, t.to, data, opts.reason, action === 'cancelByClinic' ? 'cancelled_by_clinic' : action.replace(/([A-Z])/g, '_$1').toLowerCase(), opts.proposedStartAt ? { proposedStartAt: opts.proposedStartAt } : undefined);
    await this.audit.log({ actorId: user.id, action: `appointment.${action}`, entityType: 'appointment', entityId: id, clinicId: ctx.clinicId, metadata: opts, meta });
    return updated;
  }

  async cancelByOwner(user: AuthUser, id: string, reason: string | undefined, meta: RequestMeta) {
    const a = await this.load(id);
    await this.access.assertPet(user, a.petId, 'BOOK_APPOINTMENTS');
    if (!TRANSITIONS.cancelByOwner.from.includes(a.status)) throw Errors.conflict('INVALID_TRANSITION', 'This appointment can no longer be cancelled online. Please contact the clinic.');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: a.clinicId } });
    const late = a.startAt.getTime() - Date.now() < clinicSettings(clinic.settings).cancellationWindowHours * 3_600_000;
    const updated = await this.move(user.id, a, 'CANCELLED_BY_OWNER', { cancellationReason: reason, cancelledById: user.id, lateCancellation: late }, reason, 'cancelled_by_owner', { late });
    await this.audit.log({ actorId: user.id, action: 'appointment.cancel_by_owner', entityType: 'appointment', entityId: id, clinicId: a.clinicId, metadata: { late }, meta });
    return updated;
  }

  /** Owner reschedule: moves the same appointment atomically; DB constraint guarantees the new slot is exclusive. */
  async rescheduleByOwner(user: AuthUser, id: string, dto: { startAt: string; doctorId?: string; reason?: string }, meta: RequestMeta) {
    const a = await this.load(id);
    await this.access.assertPet(user, a.petId, 'BOOK_APPOINTMENTS');
    if (!ACTIVE.includes(a.status)) throw Errors.conflict('INVALID_TRANSITION', 'This appointment can no longer be rescheduled online');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: a.clinicId } });
    const settings = clinicSettings(clinic.settings);
    if (!settings.allowOwnerReschedule) throw Errors.forbidden('This clinic handles rescheduling by phone');
    const branch = await this.prisma.clinicBranch.findUniqueOrThrow({ where: { id: a.branchId } });
    const slot = await this.resolveSlot({ petId: a.petId, clinicId: a.clinicId, branchId: a.branchId, serviceId: a.serviceId!, doctorId: dto.doctorId, startAt: dto.startAt }, branch.timezone, a.id);
    const to: AppointmentStatus = settings.requireConfirmation ? 'PENDING' : 'CONFIRMED';
    try {
      const updated = await this.move(user.id, a, to, { startAt: slot.startAt, endAt: slot.endAt, doctorId: slot.doctorId, proposedStartAt: null, confirmedAt: to === 'CONFIRMED' ? new Date() : null }, dto.reason ?? 'Rescheduled by owner', 'rescheduled', { previousStartAt: a.startAt.toISOString(), by: 'OWNER' });
      await this.audit.log({ actorId: user.id, action: 'appointment.reschedule_by_owner', entityType: 'appointment', entityId: id, clinicId: a.clinicId, before: { startAt: a.startAt }, after: { startAt: slot.startAt }, meta });
      return updated;
    } catch (e) {
      if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'That time was just booked. Please choose another slot.', 409);
      throw e;
    }
  }

  async acceptProposal(user: AuthUser, id: string, meta: RequestMeta) {
    const a = await this.load(id);
    await this.access.assertPet(user, a.petId, 'BOOK_APPOINTMENTS');
    if (a.status !== 'RESCHEDULE_REQUESTED' || !a.proposedStartAt) throw Errors.conflict('NO_PROPOSAL', 'There is no proposed time to accept');
    const duration = a.endAt.getTime() - a.startAt.getTime();
    try {
      const updated = await this.move(user.id, a, 'CONFIRMED', { startAt: a.proposedStartAt, endAt: new Date(a.proposedStartAt.getTime() + duration), proposedStartAt: null, confirmedAt: new Date() }, 'Owner accepted proposed time', 'rescheduled', { previousStartAt: a.startAt.toISOString(), by: 'OWNER_ACCEPTED' });
      await this.audit.log({ actorId: user.id, action: 'appointment.accept_proposal', entityType: 'appointment', entityId: id, clinicId: a.clinicId, meta });
      return updated;
    } catch (e) {
      if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'The proposed time is no longer free. Please pick another time.', 409);
      throw e;
    }
  }

  /** Clinic moves an appointment directly (e.g. agreed by phone). Stays/becomes CONFIRMED. */
  async rescheduleByClinic(user: AuthUser, ctx: ClinicContext, id: string, dto: { startAt: string; doctorId?: string; reason?: string }, meta: RequestMeta) {
    const a = await this.load(id);
    if (a.clinicId !== ctx.clinicId) throw Errors.notFound('Appointment');
    if (!ACTIVE.includes(a.status)) throw Errors.conflict('INVALID_TRANSITION', 'Only pending or confirmed appointments can be rescheduled');
    const startAt = new Date(dto.startAt);
    const doctorId = dto.doctorId ?? a.doctorId;
    if (!(await this.availability.isOffered({ clinicId: a.clinicId, branchId: a.branchId, serviceId: a.serviceId!, doctorId, startAt, excludeAppointmentId: a.id, ignoreLeadTime: true }))) throw new AppError('SLOT_UNAVAILABLE', 'That time is not available', 409);
    try {
      const updated = await this.move(user.id, a, 'CONFIRMED', { startAt, endAt: new Date(startAt.getTime() + (a.endAt.getTime() - a.startAt.getTime())), doctorId, proposedStartAt: null, confirmedAt: new Date() }, dto.reason ?? 'Rescheduled by clinic', 'rescheduled', { previousStartAt: a.startAt.toISOString(), by: 'CLINIC' });
      await this.audit.log({ actorId: user.id, action: 'appointment.reschedule_by_clinic', entityType: 'appointment', entityId: id, clinicId: ctx.clinicId, meta });
      return updated;
    } catch (e) {
      if (isExclusion(e)) throw new AppError('SLOT_UNAVAILABLE', 'That time overlaps another appointment', 409);
      throw e;
    }
  }

  async updateOwnerNotes(user: AuthUser, id: string, dto: { reason?: string; ownerNotes?: string }) {
    const a = await this.load(id);
    await this.access.assertPet(user, a.petId, 'BOOK_APPOINTMENTS');
    if (!ACTIVE.includes(a.status)) throw Errors.conflict('INVALID_TRANSITION', 'This appointment can no longer be edited');
    return this.prisma.appointment.update({ where: { id }, data: { reason: dto.reason, ownerNotes: dto.ownerNotes } });
  }

  async addNote(user: AuthUser, ctx: ClinicContext, id: string, content: string) {
    const a = await this.load(id);
    if (a.clinicId !== ctx.clinicId) throw Errors.notFound('Appointment');
    return this.prisma.appointmentNote.create({ data: { appointmentId: id, authorId: user.id, content } });
  }

  async setVideoUrl(ctx: ClinicContext, id: string, url: string | null) {
    const a = await this.load(id);
    if (a.clinicId !== ctx.clinicId) throw Errors.notFound('Appointment');
    if (a.type !== 'VIRTUAL') throw Errors.invalid('NOT_VIRTUAL', 'Video links are only for virtual consultations');
    if (url && !/^https:\/\//.test(url)) throw Errors.invalid('INVALID_URL', 'Use a secure https:// link');
    return this.prisma.appointment.update({ where: { id }, data: { videoUrl: url } });
  }
}

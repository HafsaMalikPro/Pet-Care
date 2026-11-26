import { Injectable } from '@nestjs/common';
import { PreventiveDose, PreventivePlan } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { addDaysIso, zonedDateParts } from '../../common/utils/time';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AccessService } from '../permissions/access.service';
import { petTimezone } from '../pets/pet-utils';
import { morningOf } from '../reminders/reminder-rules';
import { DesiredReminder, ReminderService } from '../reminders/reminder.service';
import { PreventiveDoseDto, PreventivePlanDto, UpdatePreventivePlanDto } from './preventive.dto';

const DAY = 86_400_000;
export type PreventiveStatus = 'OVERDUE' | 'DUE_SOON' | 'UP_TO_DATE' | 'COMPLETED' | 'STOPPED';

/** Days before the due date of the early reminder (a reminder is also sent on the day). */
export const PREVENTIVE_EARLY_REMINDER_DAYS = 3;

/**
 * The next due date is always derived from the latest dose (latest given + interval). Recording a dose therefore
 * clears "overdue" and moves the reminders, a late-recorded older dose never moves it backwards, and a course
 * with an end date stops scheduling once the next dose would fall after it.
 */
export function nextDue(latestGivenAt: Date | null, intervalDays: number, endsOn: Date | null, fallback: Date | null): Date | null {
  const next = latestGivenAt ? new Date(latestGivenAt.getTime() + intervalDays * DAY) : fallback;
  if (next && endsOn && next.getTime() > endsOn.getTime() + DAY - 1) return null;
  return next;
}

export function preventiveStatus(p: Pick<PreventivePlan, 'active' | 'nextDueAt' | 'endsOn'>, now = new Date()): PreventiveStatus {
  if (!p.active) return 'STOPPED';
  if (!p.nextDueAt) return 'COMPLETED';
  if (p.nextDueAt.getTime() < now.getTime() - DAY) return 'OVERDUE';
  if (p.nextDueAt.getTime() <= now.getTime() + 7 * DAY) return 'DUE_SOON';
  return 'UP_TO_DATE';
}

export function preventiveReminders(p: Pick<PreventivePlan, 'id' | 'petId' | 'active' | 'nextDueAt'>, tz: string): DesiredReminder[] {
  if (!p.active || !p.nextDueAt) return [];
  const due = zonedDateParts(p.nextDueAt, tz).dateIso;
  return [
    { kind: 'preventive.soon', scheduledFor: morningOf(addDaysIso(due, -PREVENTIVE_EARLY_REMINDER_DAYS), tz), petId: p.petId },
    { kind: 'preventive.due', scheduledFor: morningOf(due, tz), petId: p.petId },
  ];
}

/** Recurring preventive care: deworming, flea & tick, heartworm (owner portal). */
@Injectable()
export class PreventiveService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly reminders: ReminderService, private readonly audit: AuditService) {}

  private view(plan: PreventivePlan & { doses: PreventiveDose[] }) {
    return { ...plan, status: preventiveStatus(plan), lastGivenAt: plan.doses[0]?.givenAt ?? null };
  }

  async list(u: AuthUser, petId: string) {
    await this.access.assertPet(u, petId, 'VIEW_PET_PROFILE');
    const plans = await this.prisma.preventivePlan.findMany({ where: { petId }, orderBy: [{ active: 'desc' }, { nextDueAt: 'asc' }, { createdAt: 'asc' }], include: { doses: { orderBy: { givenAt: 'desc' }, take: 12 } } });
    return plans.map((p) => this.view(p));
  }

  private async load(id: string) {
    const plan = await this.prisma.preventivePlan.findUnique({ where: { id } });
    if (!plan) throw Errors.notFound('Preventive care plan');
    return plan;
  }

  /** Reschedules the plan's reminders inside the same transaction as the change (never a second connection). */
  private async sync(tx: Tx, plan: PreventivePlan) {
    const tz = await petTimezone(tx, plan.petId);
    await this.reminders.sync(tx, 'PREVENTIVE', plan.id, plan.version, preventiveReminders(plan, tz));
  }

  private notFuture(iso: string) {
    if (new Date(iso).getTime() > Date.now() + 10 * 60_000) throw Errors.invalid('DATE_IN_FUTURE', 'A dose cannot be recorded in the future');
  }

  async create(u: AuthUser, petId: string, d: PreventivePlanDto, meta: RequestMeta) {
    await this.access.assertPet(u, petId, 'OWNER');
    if (d.lastGivenAt) this.notFuture(d.lastGivenAt);
    const endsOn = d.endsOn ? new Date(d.endsOn) : null;
    const lastGivenAt = d.lastGivenAt ? new Date(d.lastGivenAt) : null;
    if (endsOn && lastGivenAt && endsOn < lastGivenAt) throw Errors.invalid('INVALID_END_DATE', 'The course cannot end before the last dose');
    const plan = await this.prisma.$transaction(async (tx) => {
      const created = await tx.preventivePlan.create({
        data: { petId, kind: d.kind, productName: d.productName.trim(), intervalDays: d.intervalDays, endsOn, notes: d.notes, createdById: u.id, nextDueAt: nextDue(lastGivenAt, d.intervalDays, endsOn, d.nextDueAt ? new Date(d.nextDueAt) : new Date()) },
      });
      if (lastGivenAt) await tx.preventiveDose.create({ data: { planId: created.id, givenAt: lastGivenAt, givenById: u.id, notes: 'Last dose before the plan was added' } });
      await this.sync(tx, created);
      return created;
    });
    await this.audit.log({ actorId: u.id, action: 'preventive.create', entityType: 'preventive_plan', entityId: plan.id, after: { kind: plan.kind, productName: plan.productName, intervalDays: plan.intervalDays }, meta });
    return this.view({ ...plan, doses: await this.prisma.preventiveDose.findMany({ where: { planId: plan.id }, orderBy: { givenAt: 'desc' } }) });
  }

  async update(u: AuthUser, id: string, d: UpdatePreventivePlanDto, meta: RequestMeta) {
    const before = await this.load(id);
    await this.access.assertPet(u, before.petId, 'OWNER');
    const plan = await this.prisma.$transaction(async (tx) => {
      const latest = await tx.preventiveDose.findFirst({ where: { planId: id }, orderBy: { givenAt: 'desc' } });
      const intervalDays = d.intervalDays ?? before.intervalDays;
      const endsOn = d.endsOn === undefined ? before.endsOn : d.endsOn ? new Date(d.endsOn) : null;
      // A hand-set due date wins; otherwise interval or end-date changes re-derive it from the latest dose.
      const due = d.nextDueAt ? new Date(d.nextDueAt) : d.intervalDays !== undefined || d.endsOn !== undefined ? nextDue(latest?.givenAt ?? null, intervalDays, endsOn, before.nextDueAt ?? new Date()) : before.nextDueAt;
      const updated = await tx.preventivePlan.update({
        where: { id },
        data: { productName: d.productName?.trim(), intervalDays, endsOn, notes: d.notes, active: d.active, nextDueAt: due && endsOn && due.getTime() > endsOn.getTime() + DAY - 1 ? null : due, version: { increment: 1 } },
      });
      await this.sync(tx, updated);
      return updated;
    });
    await this.audit.log({ actorId: u.id, action: 'preventive.update', entityType: 'preventive_plan', entityId: id, before: { intervalDays: before.intervalDays, nextDueAt: before.nextDueAt, endsOn: before.endsOn, active: before.active }, after: d, meta });
    return this.view({ ...plan, doses: await this.prisma.preventiveDose.findMany({ where: { planId: id }, orderBy: { givenAt: 'desc' }, take: 12 }) });
  }

  /**
   * Records a dose actually given. A second dose soon after the last one is refused unless confirmed, so two
   * people in a household cannot double-dose by accident (window: half the interval, at least 12 hours).
   */
  async recordDose(u: AuthUser, id: string, d: PreventiveDoseDto, meta: RequestMeta) {
    const plan = await this.load(id);
    await this.access.assertPet(u, plan.petId, 'MANAGE_MEDICATION_LOGS');
    if (!plan.active) throw Errors.conflict('PLAN_STOPPED', 'This plan is stopped. Restart it to record doses.');
    this.notFuture(d.givenAt);
    const givenAt = new Date(d.givenAt);
    const updated = await this.prisma.$transaction(async (tx) => {
      // Serialize dose recording per plan so two simultaneous submissions cannot both pass the duplicate check.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`preventive:${id}`}, 0))`;
      const window = Math.max(12 * 3_600_000, (plan.intervalDays * DAY) / 2);
      const near = await tx.preventiveDose.findFirst({ where: { planId: id, givenAt: { gte: new Date(givenAt.getTime() - window), lte: new Date(givenAt.getTime() + window) } }, orderBy: { givenAt: 'desc' } });
      if (near && !d.confirmDuplicate) {
        const who = near.givenById === u.id ? 'you' : 'someone in the household';
        throw new AppError('RECENT_DOSE', `A dose was already recorded by ${who} on ${near.givenAt.toISOString().slice(0, 10)}. Confirm if this is a separate dose.`, 409, { doseId: near.id, givenAt: near.givenAt });
      }
      await tx.preventiveDose.create({ data: { planId: id, givenAt, givenById: u.id, notes: d.notes } });
      const latest = await tx.preventiveDose.findFirstOrThrow({ where: { planId: id }, orderBy: { givenAt: 'desc' } });
      const row = await tx.preventivePlan.update({ where: { id }, data: { nextDueAt: nextDue(latest.givenAt, plan.intervalDays, plan.endsOn, plan.nextDueAt), version: { increment: 1 } } });
      await this.sync(tx, row);
      return row;
    });
    await this.audit.log({ actorId: u.id, action: 'preventive.dose', entityType: 'preventive_plan', entityId: id, after: { givenAt }, meta });
    return this.view({ ...updated, doses: await this.prisma.preventiveDose.findMany({ where: { planId: id }, orderBy: { givenAt: 'desc' }, take: 12 }) });
  }

  /** Removes a dose recorded by mistake (audited); the due date is re-derived from the remaining history. */
  async removeDose(u: AuthUser, doseId: string, meta: RequestMeta) {
    const dose = await this.prisma.preventiveDose.findUnique({ where: { id: doseId }, include: { plan: true } });
    if (!dose) throw Errors.notFound('Dose');
    await this.access.assertPet(u, dose.plan.petId, 'MANAGE_MEDICATION_LOGS');
    if (dose.givenById !== u.id) await this.access.assertPet(u, dose.plan.petId, 'OWNER');
    const plan = await this.prisma.$transaction(async (tx) => {
      await tx.preventiveDose.delete({ where: { id: doseId } });
      const latest = await tx.preventiveDose.findFirst({ where: { planId: dose.planId }, orderBy: { givenAt: 'desc' } });
      const fallback = latest ? null : dose.givenAt; // no history left: due again from the removed dose's date
      const row = await tx.preventivePlan.update({ where: { id: dose.planId }, data: { nextDueAt: nextDue(latest?.givenAt ?? null, dose.plan.intervalDays, dose.plan.endsOn, fallback), version: { increment: 1 } } });
      await this.sync(tx, row);
      return row;
    });
    await this.audit.log({ actorId: u.id, action: 'preventive.dose_remove', entityType: 'preventive_plan', entityId: dose.planId, before: { givenAt: dose.givenAt, givenById: dose.givenById }, meta });
    return this.view({ ...plan, doses: await this.prisma.preventiveDose.findMany({ where: { planId: plan.id }, orderBy: { givenAt: 'desc' }, take: 12 }) });
  }
}

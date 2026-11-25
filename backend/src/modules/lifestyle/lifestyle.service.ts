import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/authz/auth-user';
import { Errors } from '../../common/errors';
import { addDaysIso, zonedDateParts, zonedWallTimeToUtc } from '../../common/utils/time';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AccessService } from '../permissions/access.service';
import { petTimezone } from '../pets/pet-utils';
import { dueDateReminder, MEDICATION_HORIZON_HOURS } from '../reminders/reminder-rules';
import { ReminderService } from '../reminders/reminder.service';
import { ActivityLogDto, DentalLogDto, FeedingLogDto, FeedingPlanDto, GroomingLogDto, NutritionLogDto, UpdateFeedingPlanDto, WeightLogDto } from './lifestyle.dto';

const take = (n?: number) => Math.min(Math.max(n ?? 100, 1), 500);

/** Nutrition, feeding, weight, activity, grooming and dental care (Part 13). */
@Injectable()
export class LifestyleService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly reminders: ReminderService) {}

  private read = (u: AuthUser, petId: string) => this.access.assertPet(u, petId, 'VIEW_PET_PROFILE');
  private write = (u: AuthUser, petId: string) => this.access.assertPet(u, petId, 'EDIT_CARE_LOGS');

  private notFuture(iso: string) {
    if (new Date(iso).getTime() > Date.now() + 10 * 60_000) throw Errors.invalid('DATE_IN_FUTURE', 'Log entries cannot be in the future');
  }

  // Weight
  async weights(u: AuthUser, petId: string, limit?: number) {
    await this.read(u, petId);
    const rows = await this.prisma.weightLog.findMany({ where: { petId }, orderBy: { measuredAt: 'desc' }, take: take(limit) });
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, select: { targetWeightKg: true } });
    const asc = [...rows].reverse();
    const first = asc[0], last = asc[asc.length - 1];
    const changeKg = first && last ? last.weightKg.toNumber() - first.weightKg.toNumber() : null;
    return {
      logs: rows.map((r) => ({ ...r, weightKg: r.weightKg.toNumber(), heightCm: r.heightCm?.toNumber() ?? null })),
      trend: { points: asc.length, changeKg, changePercent: first && changeKg != null ? (changeKg / first.weightKg.toNumber()) * 100 : null, since: first?.measuredAt ?? null },
      targetWeightKg: pet.targetWeightKg?.toNumber() ?? null,
    };
  }
  async addWeight(u: AuthUser, petId: string, d: WeightLogDto) {
    await this.write(u, petId);
    this.notFuture(d.measuredAt);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.weightLog.create({ data: { petId, weightKg: d.weightKg, heightCm: d.heightCm, measuredAt: new Date(d.measuredAt), notes: d.notes, recordedById: u.id } });
      const latest = await tx.weightLog.findFirst({ where: { petId }, orderBy: { measuredAt: 'desc' } });
      if (latest?.id === row.id) await tx.pet.update({ where: { id: petId }, data: { weightKg: d.weightKg, ...(d.heightCm ? { heightCm: d.heightCm } : {}) } });
      return row;
    });
  }
  async removeWeight(u: AuthUser, id: string) {
    const row = await this.prisma.weightLog.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Weight log');
    await this.write(u, row.petId);
    if (row.source === 'CLINIC') throw Errors.forbidden('Clinic measurements cannot be removed');
    await this.prisma.weightLog.delete({ where: { id } });
    return { deleted: true };
  }

  // Activity
  async activities(u: AuthUser, petId: string, limit?: number) {
    await this.read(u, petId);
    return this.prisma.activityLog.findMany({ where: { petId }, orderBy: { startedAt: 'desc' }, take: take(limit) });
  }
  async activitySummary(u: AuthUser, petId: string, days = 14, timezone = 'UTC') {
    await this.read(u, petId);
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, select: { dailyActivityGoalMin: true } });
    const today = zonedDateParts(new Date(), timezone).dateIso;
    const start = addDaysIso(today, -(days - 1));
    const rows = await this.prisma.activityLog.findMany({ where: { petId, startedAt: { gte: zonedWallTimeToUtc(start, '00:00', timezone) } } });
    const byDay = new Map<string, { minutes: number; distanceKm: number; sessions: number }>();
    for (let i = 0; i < days; i++) byDay.set(addDaysIso(start, i), { minutes: 0, distanceKm: 0, sessions: 0 });
    for (const r of rows) {
      const k = zonedDateParts(r.startedAt, timezone).dateIso;
      const d = byDay.get(k);
      if (d) { d.minutes += r.durationMinutes; d.distanceKm += r.distanceKm?.toNumber() ?? 0; d.sessions++; }
    }
    return { goalMinutes: pet.dailyActivityGoalMin, days: [...byDay.entries()].map(([date, v]) => ({ date, ...v, distanceKm: Math.round(v.distanceKm * 100) / 100, goalMet: pet.dailyActivityGoalMin ? v.minutes >= pet.dailyActivityGoalMin : null })) };
  }
  async addActivity(u: AuthUser, petId: string, d: ActivityLogDto) {
    await this.write(u, petId);
    this.notFuture(d.startedAt);
    return this.prisma.activityLog.create({ data: { petId, type: d.type, startedAt: new Date(d.startedAt), durationMinutes: d.durationMinutes, distanceKm: d.distanceKm, notes: d.notes, loggedById: u.id } });
  }
  async removeActivity(u: AuthUser, id: string) {
    const row = await this.prisma.activityLog.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Activity');
    await this.write(u, row.petId);
    await this.prisma.activityLog.delete({ where: { id } });
    return { deleted: true };
  }

  // Grooming & dental (next-due dates create reminders)
  private async syncDue(tx: Tx, source: 'GROOMING' | 'DENTAL', id: string, petId: string, nextDueAt: Date | null, version: number) {
    const tz = await petTimezone(this.prisma, petId);
    await this.reminders.sync(tx, source, id, version, dueDateReminder(`${source.toLowerCase()}.due`, nextDueAt, petId, tz));
  }
  async grooming(u: AuthUser, petId: string, limit?: number) {
    await this.read(u, petId);
    return this.prisma.groomingLog.findMany({ where: { petId }, orderBy: { performedAt: 'desc' }, take: take(limit) });
  }
  async addGrooming(u: AuthUser, petId: string, d: GroomingLogDto) {
    await this.write(u, petId);
    this.notFuture(d.performedAt);
    if (d.nextDueAt && new Date(d.nextDueAt) <= new Date(d.performedAt)) throw Errors.invalid('INVALID_DUE_DATE', 'Next date must be after this session');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.groomingLog.create({ data: { petId, type: d.type, performedAt: new Date(d.performedAt), performedBy: d.performedBy, notes: d.notes, nextDueAt: d.nextDueAt ? new Date(d.nextDueAt) : null, loggedById: u.id } });
      // A new session of the same type supersedes earlier pending reminders of that type.
      const earlier = await tx.groomingLog.findMany({ where: { petId, type: d.type, id: { not: row.id } }, select: { id: true } });
      for (const e of earlier) await this.reminders.cancelAll(tx, 'GROOMING', e.id);
      await this.syncDue(tx, 'GROOMING', row.id, petId, row.nextDueAt, 1);
      return row;
    });
  }
  async removeGrooming(u: AuthUser, id: string) {
    const row = await this.prisma.groomingLog.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Grooming entry');
    await this.write(u, row.petId);
    await this.prisma.$transaction(async (tx) => { await this.reminders.cancelAll(tx, 'GROOMING', id); await tx.groomingLog.delete({ where: { id } }); });
    return { deleted: true };
  }
  async dental(u: AuthUser, petId: string, limit?: number) {
    await this.read(u, petId);
    return this.prisma.dentalLog.findMany({ where: { petId }, orderBy: { performedAt: 'desc' }, take: take(limit) });
  }
  async addDental(u: AuthUser, petId: string, d: DentalLogDto) {
    await this.write(u, petId);
    this.notFuture(d.performedAt);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.dentalLog.create({ data: { petId, type: d.type, performedAt: new Date(d.performedAt), notes: d.notes, nextDueAt: d.nextDueAt ? new Date(d.nextDueAt) : null, loggedById: u.id } });
      const earlier = await tx.dentalLog.findMany({ where: { petId, type: d.type, id: { not: row.id } }, select: { id: true } });
      for (const e of earlier) await this.reminders.cancelAll(tx, 'DENTAL', e.id);
      await this.syncDue(tx, 'DENTAL', row.id, petId, row.nextDueAt, 1);
      return row;
    });
  }
  async removeDental(u: AuthUser, id: string) {
    const row = await this.prisma.dentalLog.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Dental entry');
    await this.write(u, row.petId);
    await this.prisma.$transaction(async (tx) => { await this.reminders.cancelAll(tx, 'DENTAL', id); await tx.dentalLog.delete({ where: { id } }); });
    return { deleted: true };
  }

  // Feeding plans & logs
  async syncFeedingReminders(tx: Tx, planId: string) {
    const plan = await tx.feedingPlan.findUniqueOrThrow({ where: { id: planId } });
    if (!plan.active || !plan.remindersEnabled) { await this.reminders.cancelAll(tx, 'FEEDING', planId); return; }
    const tz = await petTimezone(this.prisma, plan.petId);
    const horizon = new Date(Date.now() + MEDICATION_HORIZON_HOURS * 3_600_000);
    const out: Date[] = [];
    let day = zonedDateParts(new Date(), tz).dateIso;
    for (let i = 0; i < 3; i++, day = addDaysIso(day, 1)) for (const t of plan.timesOfDay) out.push(zonedWallTimeToUtc(day, t, tz));
    const version = Math.floor(plan.updatedAt.getTime() / 1000);
    await this.reminders.sync(tx, 'FEEDING', planId, version, out.map((at) => ({ kind: 'feeding.due', scheduledFor: at, petId: plan.petId, payload: { foodName: plan.foodName, portion: `${plan.portionAmount} ${plan.portionUnit}` } })), { horizon });
  }
  async feedingPlans(u: AuthUser, petId: string) {
    await this.read(u, petId);
    return this.prisma.feedingPlan.findMany({ where: { petId }, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] });
  }
  async addFeedingPlan(u: AuthUser, petId: string, d: FeedingPlanDto) {
    await this.write(u, petId);
    return this.prisma.$transaction(async (tx) => {
      const plan = await tx.feedingPlan.create({ data: { petId, foodId: d.foodId, foodName: d.foodName, foodType: d.foodType, portionAmount: d.portionAmount, portionUnit: d.portionUnit, timesOfDay: [...d.timesOfDay].sort(), notes: d.notes, remindersEnabled: d.remindersEnabled ?? false, active: d.active ?? true, createdById: u.id } });
      await this.syncFeedingReminders(tx, plan.id);
      return plan;
    });
  }
  async updateFeedingPlan(u: AuthUser, id: string, d: UpdateFeedingPlanDto) {
    const plan = await this.prisma.feedingPlan.findUnique({ where: { id } });
    if (!plan) throw Errors.notFound('Feeding plan');
    await this.write(u, plan.petId);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.feedingPlan.update({ where: { id }, data: { ...d, timesOfDay: d.timesOfDay ? [...d.timesOfDay].sort() : undefined } });
      await this.syncFeedingReminders(tx, id);
      return p;
    });
  }
  async removeFeedingPlan(u: AuthUser, id: string) {
    const plan = await this.prisma.feedingPlan.findUnique({ where: { id } });
    if (!plan) throw Errors.notFound('Feeding plan');
    await this.write(u, plan.petId);
    await this.prisma.$transaction(async (tx) => {
      await this.reminders.cancelAll(tx, 'FEEDING', id);
      await tx.feedingPlan.update({ where: { id }, data: { active: false, remindersEnabled: false } });
    });
    return { deactivated: true };
  }
  async feedingLogs(u: AuthUser, petId: string, limit?: number) {
    await this.read(u, petId);
    return this.prisma.feedingLog.findMany({ where: { petId }, orderBy: { fedAt: 'desc' }, take: take(limit) });
  }
  async addFeedingLog(u: AuthUser, petId: string, d: FeedingLogDto) {
    await this.write(u, petId);
    this.notFuture(d.fedAt);
    if (d.planId && !(await this.prisma.feedingPlan.count({ where: { id: d.planId, petId } }))) throw Errors.notFound('Feeding plan');
    return this.prisma.feedingLog.create({ data: { petId, planId: d.planId, fedAt: new Date(d.fedAt), foodName: d.foodName, amount: d.amount, unit: d.unit, consumed: d.consumed ?? 'ALL', notes: d.notes, loggedById: u.id } });
  }
  async nutritionLogs(u: AuthUser, petId: string) {
    await this.read(u, petId);
    return this.prisma.nutritionLog.findMany({ where: { petId }, orderBy: { date: 'desc' }, take: 200 });
  }
  async addNutritionLog(u: AuthUser, petId: string, d: NutritionLogDto) {
    await this.write(u, petId);
    return this.prisma.nutritionLog.create({ data: { petId, date: new Date(d.date), kind: d.kind, description: d.description, loggedById: u.id } });
  }
}

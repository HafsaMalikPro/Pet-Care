import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/authz/auth-user';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AccessService } from '../permissions/access.service';

/** Dashboard aggregates for the owner's pets (all values computed from live data). */
@Injectable()
export class PetSummaryService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService) {}

  async dashboard(user: AuthUser) {
    const petIds = await this.access.accessiblePetIds(user.id);
    const active = await this.prisma.pet.findMany({ where: { id: { in: petIds }, status: 'ACTIVE' }, select: { id: true } });
    const ids = active.map((p) => p.id);
    const now = new Date();
    const in60 = new Date(Date.now() + 60 * 86_400_000);
    const recordIds = await this.access.accessiblePetIds(user.id, 'VIEW_MEDICAL_RECORDS');
    const medIds = ids.filter((id) => recordIds.includes(id));
    const [upcomingAppointments, vaccinesDue, overdueVaccines, activeMeds, pendingLab, recentRecords, weights, unread, upcomingReminders, preventive] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { petId: { in: ids }, status: { in: ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'CHECKED_IN', 'IN_PROGRESS'] }, endAt: { gt: now } },
        orderBy: { startAt: 'asc' }, take: 5,
        include: { pet: { select: { id: true, name: true } }, clinic: { select: { id: true, name: true, slug: true } }, branch: { select: { name: true, timezone: true } }, doctor: { select: { displayName: true } }, service: { select: { name: true } } },
      }),
      this.prisma.vaccination.findMany({ where: { petId: { in: medIds }, nextDueAt: { gte: now, lte: in60 } }, orderBy: { nextDueAt: 'asc' }, take: 10, include: { pet: { select: { id: true, name: true } } } }),
      this.overdueVaccinations(medIds),
      this.prisma.prescription.count({ where: { petId: { in: medIds }, status: 'ACTIVE' } }),
      this.prisma.labOrder.findMany({ where: { petId: { in: medIds }, status: { in: ['REQUESTED', 'SCHEDULED', 'SAMPLE_COLLECTED', 'PROCESSING'] } }, take: 5, include: { pet: { select: { id: true, name: true } }, items: { select: { testName: true } }, clinic: { select: { name: true } } } }),
      this.prisma.medicalRecord.findMany({ where: { petId: { in: medIds }, deletedAt: null }, orderBy: { occurredAt: 'desc' }, take: 5, select: { id: true, title: true, occurredAt: true, source: true, verificationStatus: true, recordType: true, pet: { select: { id: true, name: true } } } }),
      this.prisma.weightLog.findMany({ where: { petId: { in: ids } }, orderBy: { measuredAt: 'desc' }, take: 60, select: { petId: true, weightKg: true, measuredAt: true } }),
      this.prisma.notification.count({ where: { userId: user.id, readAt: null, inAppVisible: true } }),
      // Scheduled care reminders (medication doses are shown separately as today's doses).
      this.prisma.reminder.findMany({ where: { petId: { in: medIds }, status: 'SCHEDULED', sourceType: { not: 'MEDICATION' }, scheduledFor: { gte: now, lte: in60 } }, orderBy: { scheduledFor: 'asc' }, take: 8, select: { id: true, sourceType: true, kind: true, scheduledFor: true, pet: { select: { id: true, name: true } } } }),
      // Preventive care that is overdue or due within 14 days: overdue plans have no future reminder left to show.
      this.prisma.preventivePlan.findMany({ where: { petId: { in: ids }, active: true, nextDueAt: { lte: new Date(Date.now() + 14 * 86_400_000) } }, orderBy: { nextDueAt: 'asc' }, take: 10, select: { id: true, kind: true, productName: true, nextDueAt: true, pet: { select: { id: true, name: true } } } }),
    ]);
    const weightByPet: Record<string, { weightKg: number; measuredAt: Date }[]> = {};
    for (const w of weights) (weightByPet[w.petId] ??= []).push({ weightKg: w.weightKg.toNumber(), measuredAt: w.measuredAt });
    return {
      petCount: ids.length,
      upcomingAppointments,
      vaccinesDue,
      overdueVaccines,
      activeMedicationCount: activeMeds,
      pendingLab,
      recentRecords,
      weightTrends: Object.fromEntries(Object.entries(weightByPet).map(([k, v]) => [k, v.reverse().slice(-8)])),
      unreadNotifications: unread,
      upcomingReminders,
      preventiveDue: preventive.map((p) => ({ ...p, overdue: Boolean(p.nextDueAt && p.nextDueAt.getTime() < now.getTime() - 86_400_000) })),
    };
  }

  /** Latest vaccination per (pet, vaccine) whose next due date has passed. */
  async overdueVaccinations(petIds: string[]) {
    if (!petIds.length) return [];
    const rows = await this.prisma.vaccination.findMany({ where: { petId: { in: petIds } }, orderBy: { administeredAt: 'desc' }, include: { pet: { select: { id: true, name: true } } } });
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const k = `${r.petId}:${r.vaccineId ?? r.vaccineName.toLowerCase()}`;
      if (!latest.has(k)) latest.set(k, r);
    }
    return [...latest.values()].filter((v) => v.nextDueAt && v.nextDueAt < new Date());
  }
}

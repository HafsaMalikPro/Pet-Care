import { Injectable } from '@nestjs/common';
import type { ClinicContext } from '../../common/authz/auth-user';
import { addDaysIso, zonedDateParts, zonedWallTimeToUtc } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';

/** Clinic dashboard widgets (Part 8.1). Every figure is computed from live, tenant-scoped data. */
@Injectable()
export class ClinicDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(ctx: ClinicContext) {
    const branch = await this.prisma.clinicBranch.findFirst({ where: { clinicId: ctx.clinicId, ...(ctx.branchId ? { id: ctx.branchId } : { isMain: true }) } });
    const tz = branch?.timezone ?? 'UTC';
    const today = zonedDateParts(new Date(), tz).dateIso;
    const from = zonedWallTimeToUtc(today, '00:00', tz), to = zonedWallTimeToUtc(addDaysIso(today, 1), '00:00', tz);
    const scope = { clinicId: ctx.clinicId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) };
    const canBilling = ctx.permissions.has('clinic:billing.view');
    const canInventory = ctx.permissions.has('clinic:inventory.manage');
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    const [todayRows, pendingTotal, doctors, followUps, recentPatients, invoices, revenue, lowStock] = await Promise.all([
      this.prisma.appointment.findMany({ where: { ...scope, startAt: { gte: from, lt: to }, status: { not: 'DRAFT' } }, orderBy: { startAt: 'asc' }, include: { pet: { select: { id: true, name: true, species: { select: { name: true } } } }, doctor: { select: { id: true, displayName: true } }, service: { select: { name: true } } } }),
      this.prisma.appointment.count({ where: { ...scope, status: { in: ['PENDING', 'RESCHEDULE_REQUESTED'] }, startAt: { gte: new Date() } } }),
      this.prisma.doctor.findMany({ where: { clinicId: ctx.clinicId, isActive: true }, select: { id: true, displayName: true, schedules: { where: { dayOfWeek: zonedDateParts(new Date(), tz).dayOfWeek }, select: { startTime: true, endTime: true } }, leaves: { where: { startAt: { lt: to }, endAt: { gt: from } }, select: { id: true } } } }),
      this.prisma.consultation.findMany({ where: { clinicId: ctx.clinicId, followUpDate: { gte: new Date(today), lte: new Date(addDaysIso(today, 14)) } }, orderBy: { followUpDate: 'asc' }, take: 8, select: { id: true, followUpDate: true, followUpInstructions: true, pet: { select: { id: true, name: true } } } }),
      this.prisma.appointment.findMany({ where: { ...scope, status: 'COMPLETED' }, orderBy: { completedAt: 'desc' }, take: 6, distinct: ['petId'], select: { completedAt: true, pet: { select: { id: true, name: true, species: { select: { name: true } } } } } }),
      canBilling ? this.prisma.invoice.groupBy({ by: ['status'], where: { clinicId: ctx.clinicId, status: 'ISSUED' }, _count: true, _sum: { total: true } }) : [],
      canBilling ? this.prisma.invoice.aggregate({ where: { clinicId: ctx.clinicId, status: 'ISSUED', issuedAt: { gte: monthStart } }, _sum: { total: true } }) : null,
      canInventory ? this.prisma.$queryRaw<{ id: string; name: string; quantityOnHand: number; reorderLevel: number }[]>`SELECT id, name, "quantityOnHand", "reorderLevel" FROM inventory_items WHERE "clinicId" = ${ctx.clinicId}::uuid AND "isActive" = true AND "quantityOnHand" <= "reorderLevel" ORDER BY "quantityOnHand" ASC LIMIT 10` : [],
    ]);
    const count = (s: string[]) => todayRows.filter((a) => s.includes(a.status)).length;
    const issuedTotal = invoices.reduce((sum, i) => sum + Number(i._sum.total ?? 0), 0);
    return {
      timezone: tz, date: today,
      today: { total: todayRows.length, pending: count(['PENDING']), confirmed: count(['CONFIRMED']), checkedIn: count(['CHECKED_IN']), inProgress: count(['IN_PROGRESS']), completed: count(['COMPLETED']), cancelled: count(['CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC']), noShow: count(['NO_SHOW']) },
      schedule: todayRows,
      pendingTotal,
      doctorAvailability: doctors.map((d) => ({ id: d.id, displayName: d.displayName, working: d.schedules.length > 0 && d.leaves.length === 0, onLeave: d.leaves.length > 0, hours: d.schedules.map((s) => `${s.startTime}–${s.endTime}`), appointmentsToday: todayRows.filter((a) => a.doctor.id === d.id && !a.status.startsWith('CANCELLED')).length })),
      followUps,
      recentPatients,
      billing: canBilling ? { issuedInvoices: invoices.reduce((n, i) => n + i._count, 0), issuedTotal, invoicedThisMonth: Number(revenue?._sum.total ?? 0) } : null,
      lowStock: canInventory ? lowStock : null,
    };
  }
}

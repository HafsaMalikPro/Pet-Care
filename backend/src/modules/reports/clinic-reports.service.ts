import { Injectable } from '@nestjs/common';
import type { ClinicContext } from '../../common/authz/auth-user';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';

/** Clinic analytics (Part 8.1/8.3). Advanced breakdowns are part of Professional/Enterprise plans. */
@Injectable()
export class ClinicReportsService {
  constructor(private readonly prisma: PrismaService, private readonly entitlements: EntitlementsService) {}

  async report(ctx: ClinicContext, from: Date, to: Date) {
    if (to <= from) throw Errors.invalid('INVALID_RANGE', 'End must be after start');
    if (to.getTime() - from.getTime() > 366 * 86_400_000) throw Errors.invalid('RANGE_TOO_LARGE', 'Reports cover up to one year');
    const ent = await this.entitlements.clinic(ctx.clinicId);
    const base = { clinicId: ctx.clinicId, startAt: { gte: from, lt: to }, status: { not: 'DRAFT' as const } };
    const [byStatus, byDoctor, byService, newPatients, invoicedRows, consults] = await Promise.all([
      this.prisma.appointment.groupBy({ by: ['status'], where: base, _count: true }),
      this.prisma.appointment.groupBy({ by: ['doctorId', 'status'], where: base, _count: true }),
      this.prisma.appointment.groupBy({ by: ['serviceId'], where: { ...base, status: 'COMPLETED' }, _count: true }),
      this.prisma.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*)::bigint AS count FROM (SELECT "petId", MIN("startAt") AS first FROM appointments WHERE "clinicId" = ${ctx.clinicId}::uuid AND status <> 'DRAFT' GROUP BY "petId") f WHERE f.first >= ${from} AND f.first < ${to}`,
      // Invoiced amounts (issued, not voided). PetCare does not process payments in this release.
      ctx.permissions.has('clinic:billing.view') ? this.prisma.$queryRaw<{ day: Date; amount: number; count: bigint }[]>`SELECT date_trunc('day', "issuedAt") AS day, SUM(total)::float AS amount, COUNT(*)::bigint AS count FROM invoices WHERE "clinicId" = ${ctx.clinicId}::uuid AND status <> 'DRAFT' AND status <> 'VOID' AND "issuedAt" >= ${from} AND "issuedAt" < ${to} GROUP BY 1 ORDER BY 1` : [],
      this.prisma.consultation.groupBy({ by: ['doctorId'], where: { clinicId: ctx.clinicId, startedAt: { gte: from, lt: to }, status: 'SIGNED' }, _count: true }),
    ]);
    const [doctors, services] = await Promise.all([
      this.prisma.doctor.findMany({ where: { clinicId: ctx.clinicId }, select: { id: true, displayName: true } }),
      this.prisma.clinicService.findMany({ where: { clinicId: ctx.clinicId }, select: { id: true, name: true } }),
    ]);
    const total = byStatus.reduce((n, r) => n + r._count, 0);
    const count = (s: string[]) => byStatus.filter((r) => s.includes(r.status)).reduce((n, r) => n + r._count, 0);
    const doctorStats = doctors.map((d) => {
      const rows = byDoctor.filter((r) => r.doctorId === d.id);
      const all = rows.reduce((n, r) => n + r._count, 0);
      return { doctorId: d.id, name: d.displayName, appointments: all, completed: rows.filter((r) => r.status === 'COMPLETED').reduce((n, r) => n + r._count, 0), noShows: rows.filter((r) => r.status === 'NO_SHOW').reduce((n, r) => n + r._count, 0), signedConsultations: consults.find((c) => c.doctorId === d.id)?._count ?? 0 };
    }).filter((d) => d.appointments || d.signedConsultations);
    return {
      range: { from, to },
      advanced: ent.advancedReports,
      appointments: { total, completed: count(['COMPLETED']), cancelled: count(['CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC']), noShow: count(['NO_SHOW']), cancellationRate: total ? count(['CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC']) / total : 0, noShowRate: total ? count(['NO_SHOW']) / total : 0, byStatus: byStatus.map((r) => ({ status: r.status, count: r._count })) },
      newPatients: Number(newPatients[0]?.count ?? 0),
      doctors: ent.advancedReports ? doctorStats : null,
      services: ent.advancedReports ? byService.map((s) => ({ serviceId: s.serviceId, name: services.find((x) => x.id === s.serviceId)?.name ?? 'Unspecified', completed: s._count })).sort((a, b) => b.completed - a.completed) : null,
      invoiced: ctx.permissions.has('clinic:billing.view') ? { total: invoicedRows.reduce((n, r) => n + Number(r.amount), 0), count: invoicedRows.reduce((n, r) => n + Number(r.count), 0), byDay: invoicedRows.map((r) => ({ day: r.day, amount: Number(r.amount) })) } : null,
    };
  }
}

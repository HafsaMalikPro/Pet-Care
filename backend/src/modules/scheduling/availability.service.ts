import { Injectable } from '@nestjs/common';
import { ConsultationType } from '@prisma/client';
import { Errors } from '../../common/errors';
import { addDaysIso, toMinutes, zonedDateParts, zonedWallTimeToUtc } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { clinicSettings } from './clinic-settings';

export const BLOCKING_STATUSES = ['DRAFT', 'PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'RESCHEDULE_REQUESTED'] as const;

export interface Slot {
  startAt: string;
  endAt: string;
  doctorIds: string[];
}
export interface DayAvailability {
  date: string;
  closed: boolean;
  reason?: string;
  slots: Slot[];
}

interface Interval { s: number; e: number }

/**
 * Availability engine. A slot is offered only when ALL hold: branch open that weekday, not a clinic/branch
 * holiday, inside the doctor's schedule for that branch (minus breaks and leave), no overlapping active
 * appointment or unexpired reservation, respects lead time and booking horizon. Times are computed in the
 * branch's timezone and returned in UTC. Final exclusivity is still enforced by the database constraint.
 */
@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async compute(params: { clinicId: string; branchId: string; serviceId: string; doctorId?: string; from?: string; days?: number; excludeAppointmentId?: string; ignoreLeadTime?: boolean }): Promise<{ timezone: string; durationMinutes: number; days: DayAvailability[] }> {
    const [branch, service, clinic] = await Promise.all([
      this.prisma.clinicBranch.findFirst({ where: { id: params.branchId, clinicId: params.clinicId, isActive: true }, include: { openingHours: true } }),
      this.prisma.clinicService.findFirst({ where: { id: params.serviceId, clinicId: params.clinicId, isActive: true } }),
      this.prisma.clinic.findUnique({ where: { id: params.clinicId }, select: { settings: true, verificationStatus: true, closedAt: true } }),
    ]);
    if (!branch) throw Errors.notFound('Branch');
    if (!service) throw Errors.notFound('Service');
    if (!clinic || clinic.closedAt) throw Errors.notFound('Clinic');
    const settings = clinicSettings(clinic.settings);
    const tz = branch.timezone;
    const todayIso = zonedDateParts(new Date(), tz).dateIso;
    const fromIso = params.from && params.from > todayIso ? params.from : todayIso;
    const days = Math.min(Math.max(params.days ?? 7, 1), 31);
    const lastAllowed = addDaysIso(todayIso, settings.maxAdvanceDays);
    const earliest = params.ignoreLeadTime ? Date.now() : Date.now() + settings.minLeadTimeMinutes * 60_000;

    const doctors = await this.prisma.doctor.findMany({
      where: {
        clinicId: params.clinicId, isActive: true, ...(params.ignoreLeadTime ? {} : { acceptsOnlineBooking: true }),
        ...(params.doctorId ? { id: params.doctorId } : {}),
        consultationTypes: { has: service.consultationType as ConsultationType },
        schedules: { some: { branchId: branch.id } },
      },
      include: { schedules: { where: { branchId: branch.id } } },
    });
    if (params.doctorId && !doctors.length) throw Errors.invalid('DOCTOR_UNAVAILABLE', 'This doctor does not offer this service at this branch');

    const rangeStart = zonedWallTimeToUtc(fromIso, '00:00', tz);
    const rangeEnd = zonedWallTimeToUtc(addDaysIso(fromIso, days), '00:00', tz);
    const doctorIds = doctors.map((d) => d.id);
    const [holidays, leaves, appts] = await Promise.all([
      this.prisma.clinicHoliday.findMany({ where: { clinicId: params.clinicId, OR: [{ branchId: null }, { branchId: branch.id }], date: { gte: new Date(fromIso), lt: new Date(addDaysIso(fromIso, days)) } } }),
      this.prisma.doctorLeave.findMany({ where: { doctorId: { in: doctorIds }, startAt: { lt: rangeEnd }, endAt: { gt: rangeStart } } }),
      this.prisma.appointment.findMany({
        where: {
          doctorId: { in: doctorIds }, startAt: { lt: rangeEnd }, endAt: { gt: rangeStart }, status: { in: [...BLOCKING_STATUSES] },
          ...(params.excludeAppointmentId ? { id: { not: params.excludeAppointmentId } } : {}),
          OR: [{ status: { not: 'DRAFT' } }, { holdExpiresAt: { gt: new Date() } }],
        },
        select: { doctorId: true, startAt: true, endAt: true },
      }),
    ]);
    const holidaySet = new Map(holidays.map((h) => [h.date.toISOString().slice(0, 10), h.name]));
    const busy = new Map<string, Interval[]>();
    for (const a of appts) (busy.get(a.doctorId) ?? busy.set(a.doctorId, []).get(a.doctorId)!).push({ s: a.startAt.getTime(), e: a.endAt.getTime() });
    for (const l of leaves) (busy.get(l.doctorId) ?? busy.set(l.doctorId, []).get(l.doctorId)!).push({ s: l.startAt.getTime(), e: l.endAt.getTime() });

    const out: DayAvailability[] = [];
    const duration = service.durationMinutes;
    for (let i = 0; i < days; i++) {
      const date = addDaysIso(fromIso, i);
      const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
      if (date > lastAllowed) { out.push({ date, closed: true, reason: 'Beyond booking window', slots: [] }); continue; }
      if (holidaySet.has(date)) { out.push({ date, closed: true, reason: holidaySet.get(date), slots: [] }); continue; }
      const hours = branch.openingHours.find((h) => h.dayOfWeek === dow);
      if (!hours || hours.isClosed || !hours.opensAt || !hours.closesAt) { out.push({ date, closed: true, reason: 'Closed', slots: [] }); continue; }
      const open = toMinutes(hours.opensAt), close = toMinutes(hours.closesAt);
      const bySlot = new Map<string, Slot>();
      for (const d of doctors) {
        for (const sch of d.schedules.filter((s) => s.dayOfWeek === dow && (!s.validFrom || s.validFrom.toISOString().slice(0, 10) <= date) && (!s.validTo || s.validTo.toISOString().slice(0, 10) >= date))) {
          const start = Math.max(toMinutes(sch.startTime), open);
          const end = Math.min(toMinutes(sch.endTime), close);
          const brk = sch.breakStart && sch.breakEnd ? { s: toMinutes(sch.breakStart), e: toMinutes(sch.breakEnd) } : null;
          for (let m = start; m + duration <= end; m += sch.slotMinutes) {
            if (brk && m < brk.e && m + duration > brk.s) continue;
            const hh = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
            const s = zonedWallTimeToUtc(date, hh, tz).getTime();
            const e = s + duration * 60_000;
            if (s < earliest) continue;
            if ((busy.get(d.id) ?? []).some((b) => s < b.e && e > b.s)) continue;
            const key = new Date(s).toISOString();
            const slot = bySlot.get(key) ?? { startAt: key, endAt: new Date(e).toISOString(), doctorIds: [] };
            if (!slot.doctorIds.includes(d.id)) slot.doctorIds.push(d.id);
            bySlot.set(key, slot);
          }
        }
      }
      out.push({ date, closed: false, slots: [...bySlot.values()].sort((a, b) => a.startAt.localeCompare(b.startAt)) });
    }
    return { timezone: tz, durationMinutes: duration, days: out };
  }

  /** True if [start, end) is a currently offered slot for the doctor (used when booking). */
  async isOffered(p: { clinicId: string; branchId: string; serviceId: string; doctorId: string; startAt: Date; excludeAppointmentId?: string; ignoreLeadTime?: boolean }) {
    const tz = (await this.prisma.clinicBranch.findUniqueOrThrow({ where: { id: p.branchId } })).timezone;
    const date = zonedDateParts(p.startAt, tz).dateIso;
    const res = await this.compute({ clinicId: p.clinicId, branchId: p.branchId, serviceId: p.serviceId, doctorId: p.doctorId, from: date, days: 1, excludeAppointmentId: p.excludeAppointmentId, ignoreLeadTime: p.ignoreLeadTime });
    return res.days[0]?.slots.some((s) => s.startAt === p.startAt.toISOString() && s.doctorIds.includes(p.doctorId)) ?? false;
  }

  /** First available slot within the next N days (for directory cards). */
  async nextAvailable(clinicId: string, days = 14): Promise<string | null> {
    const branch = await this.prisma.clinicBranch.findFirst({ where: { clinicId, isActive: true }, orderBy: { isMain: 'desc' } });
    const service = await this.prisma.clinicService.findFirst({ where: { clinicId, isActive: true, onlineBookable: true, consultationType: 'IN_PERSON' }, orderBy: { durationMinutes: 'asc' } });
    if (!branch || !service) return null;
    try {
      const r = await this.compute({ clinicId, branchId: branch.id, serviceId: service.id, days });
      return r.days.flatMap((d) => d.slots)[0]?.startAt ?? null;
    } catch {
      return null;
    }
  }
}

import { addDaysIso, zonedDateParts, zonedWallTimeToUtc } from '../../common/utils/time';
import type { DesiredReminder } from './reminder.service';

/** Default appointment reminder lead times (minutes): 1 day and 2 hours before. Users can customize per category. */
export const DEFAULT_APPOINTMENT_LEADS = [1440, 120];

export function appointmentReminders(a: { startAt: Date; petId: string; status: string }, leads: number[] = DEFAULT_APPOINTMENT_LEADS): DesiredReminder[] {
  if (a.status !== 'CONFIRMED') return [];
  return leads.map((m) => ({ kind: `appointment.upcoming.${m}`, scheduledFor: new Date(a.startAt.getTime() - m * 60_000), petId: a.petId }));
}

/** 09:00 in the owner's timezone on a given calendar date. */
export const morningOf = (dateIso: string, tz: string) => zonedWallTimeToUtc(dateIso, '09:00', tz);

export function vaccinationReminders(v: { nextDueAt: Date | null; petId: string }, tz: string): DesiredReminder[] {
  if (!v.nextDueAt) return [];
  const due = v.nextDueAt.toISOString().slice(0, 10);
  return [
    { kind: 'vaccination.due_soon', scheduledFor: morningOf(addDaysIso(due, -14), tz), petId: v.petId },
    { kind: 'vaccination.due_today', scheduledFor: morningOf(due, tz), petId: v.petId },
    { kind: 'vaccination.overdue', scheduledFor: morningOf(addDaysIso(due, 7), tz), petId: v.petId },
  ];
}

export function dueDateReminder(kind: string, nextDueAt: Date | null, petId: string, tz: string): DesiredReminder[] {
  if (!nextDueAt) return [];
  return [{ kind, scheduledFor: morningOf(zonedDateParts(nextDueAt, tz).dateIso, tz), petId }];
}

export function followUpReminders(c: { followUpDate: Date | null; petId: string }, tz: string): DesiredReminder[] {
  if (!c.followUpDate) return [];
  const d = c.followUpDate.toISOString().slice(0, 10);
  return [
    { kind: 'follow_up.tomorrow', scheduledFor: morningOf(addDaysIso(d, -1), tz), petId: c.petId },
    { kind: 'follow_up.today', scheduledFor: morningOf(d, tz), petId: c.petId },
  ];
}

/**
 * Dose instants for a schedule between [from, to): every `intervalDays` days from startDate at each
 * wall-clock time in the schedule's timezone, until endDate (inclusive).
 */
export function doseTimes(s: { startDate: Date; endDate: Date | null; timesOfDay: string[]; intervalDays: number; timezone: string }, from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const start = s.startDate.toISOString().slice(0, 10);
  const end = s.endDate ? s.endDate.toISOString().slice(0, 10) : null;
  let day = zonedDateParts(new Date(Math.max(from.getTime() - 86_400_000, s.startDate.getTime())), s.timezone).dateIso;
  if (day < start) day = start;
  for (let guard = 0; guard < 400; guard++) {
    if (end && day > end) break;
    const diffDays = Math.round((Date.parse(day) - Date.parse(start)) / 86_400_000);
    if (diffDays % Math.max(1, s.intervalDays) === 0) {
      for (const t of [...s.timesOfDay].sort()) {
        const at = zonedWallTimeToUtc(day, t, s.timezone);
        if (at >= from && at < to) out.push(at);
      }
    }
    const first = zonedWallTimeToUtc(day, '00:00', s.timezone);
    if (first >= to) break;
    day = addDaysIso(day, 1);
  }
  return out;
}

export const MEDICATION_HORIZON_HOURS = 48;

import { addDaysIso, tzOffsetMs, zonedDateParts, zonedWallTimeToUtc } from '../../src/common/utils/time';
import { appointmentReminders, doseTimes, vaccinationReminders } from '../../src/modules/reminders/reminder-rules';
import { NotificationService } from '../../src/modules/notifications/notification.service';

describe('timezone helpers', () => {
  it('converts wall-clock times to UTC across DST (Europe/London)', () => {
    expect(zonedWallTimeToUtc('2026-01-15', '09:00', 'Europe/London').toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(zonedWallTimeToUtc('2026-07-15', '09:00', 'Europe/London').toISOString()).toBe('2026-07-15T08:00:00.000Z');
  });
  it('handles positive offsets and day boundaries (Asia/Karachi, Pacific/Auckland)', () => {
    expect(zonedWallTimeToUtc('2026-03-01', '00:30', 'Asia/Karachi').toISOString()).toBe('2026-02-28T19:30:00.000Z');
    expect(zonedDateParts(new Date('2026-06-30T20:00:00Z'), 'Pacific/Auckland').dateIso).toBe('2026-07-01');
  });
  it('computes offsets and adds days', () => {
    expect(tzOffsetMs(Date.parse('2026-07-01T00:00:00Z'), 'America/New_York')).toBe(-4 * 3_600_000);
    expect(addDaysIso('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('dose schedule generation', () => {
  const base = { startDate: new Date('2026-03-01'), endDate: new Date('2026-03-03'), timesOfDay: ['20:00', '08:00'], intervalDays: 1, timezone: 'Europe/London' };
  it('yields every dose time within the course, sorted, in the schedule timezone', () => {
    const t = doseTimes(base, new Date('2026-02-01'), new Date('2026-04-01')).map((d) => d.toISOString());
    expect(t).toEqual([
      '2026-03-01T08:00:00.000Z', '2026-03-01T20:00:00.000Z', '2026-03-02T08:00:00.000Z',
      '2026-03-02T20:00:00.000Z', '2026-03-03T08:00:00.000Z', '2026-03-03T20:00:00.000Z',
    ]);
  });
  it('respects interval days and the query window', () => {
    const t = doseTimes({ ...base, endDate: new Date('2026-03-10'), timesOfDay: ['09:00'], intervalDays: 3 }, new Date('2026-03-02T00:00:00Z'), new Date('2026-03-11T00:00:00Z'));
    expect(t.map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-03-04', '2026-03-07', '2026-03-10']);
  });
});

describe('reminder rules', () => {
  it('only confirmed appointments get upcoming reminders', () => {
    const a = { startAt: new Date('2030-01-10T10:00:00Z'), petId: 'p', status: 'CONFIRMED' };
    expect(appointmentReminders(a).map((r) => r.scheduledFor.toISOString())).toEqual(['2030-01-09T10:00:00.000Z', '2030-01-10T08:00:00.000Z']);
    expect(appointmentReminders({ ...a, status: 'PENDING' })).toEqual([]);
    expect(appointmentReminders({ ...a, status: 'CANCELLED_BY_OWNER' })).toEqual([]);
  });
  it('vaccination reminders: due soon, due today, overdue at 09:00 local', () => {
    const r = vaccinationReminders({ nextDueAt: new Date('2030-05-20'), petId: 'p' }, 'UTC');
    expect(r.map((x) => [x.kind, x.scheduledFor.toISOString()])).toEqual([
      ['vaccination.due_soon', '2030-05-06T09:00:00.000Z'],
      ['vaccination.due_today', '2030-05-20T09:00:00.000Z'],
      ['vaccination.overdue', '2030-05-27T09:00:00.000Z'],
    ]);
    expect(vaccinationReminders({ nextDueAt: null, petId: 'p' }, 'UTC')).toEqual([]);
  });
});

describe('quiet hours', () => {
  const svc = new NotificationService({} as never, {} as never, {} as never);
  it('defers messages inside overnight quiet hours to the end of quiet hours', () => {
    const at = new Date('2026-01-10T23:30:00Z');
    expect(svc.afterQuietHours(at, 'UTC', '22:00', '07:00').toISOString()).toBe('2026-01-11T07:00:00.000Z');
    expect(svc.afterQuietHours(new Date('2026-01-11T05:00:00Z'), 'UTC', '22:00', '07:00').toISOString()).toBe('2026-01-11T07:00:00.000Z');
  });
  it('sends immediately outside quiet hours or when unset', () => {
    const at = new Date('2026-01-10T12:00:00Z');
    expect(svc.afterQuietHours(at, 'UTC', '22:00', '07:00')).toBe(at);
    expect(svc.afterQuietHours(at, 'UTC', null, null)).toBe(at);
  });
});

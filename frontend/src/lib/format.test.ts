import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytes, fmtDate, fmtDateTime, fmtDay, fromKg, money, petAge, toKg, weight } from './format';

describe('formatting', () => {
  afterEach(() => vi.useRealTimers());

  it('date-only values never shift a day across timezones', () => {
    expect(fmtDay('2026-03-01T00:00:00.000Z')).toBe('1 Mar 2026');
    expect(fmtDay('2026-03-01')).toBe('1 Mar 2026');
    expect(fmtDay(null)).toBe('—');
    expect(fmtDate('not a date')).toBe('—');
  });
  it('formats instants in the clinic’s timezone, including DST', () => {
    expect(fmtDateTime('2026-07-01T14:00:00Z', 'Europe/London', 'HH:mm')).toBe('15:00');
    expect(fmtDateTime('2026-01-15T14:00:00Z', 'Europe/London', 'HH:mm')).toBe('14:00');
    expect(fmtDateTime('2026-01-15T14:00:00Z', 'Asia/Karachi', 'HH:mm')).toBe('19:00');
  });
  it('describes pet age, marking estimates', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
    expect(petAge('2026-11-10')).toBe('Under 1 month');
    expect(petAge('2026-05-24')).toBe('6 months');
    expect(petAge('2025-10-24')).toBe('13 months');
    expect(petAge('2020-01-01')).toBe('6 years');
    expect(petAge(null, 30)).toBe('~2 years');
    expect(petAge(null, null)).toBe('Age unknown');
  });
  it('converts weights both ways without drift', () => {
    expect(weight(4.5)).toBe('4.50 kg');
    expect(weight(32.25)).toBe('32.3 kg');
    expect(weight(10, 'IMPERIAL')).toBe('22.0 lb');
    expect(fromKg(toKg(22, 'IMPERIAL'), 'IMPERIAL')).toBeCloseTo(22, 10);
    expect(weight(null)).toBe('—');
  });
  it('formats money in the clinic currency and sizes in binary units', () => {
    expect(money('12.5', 'GBP')).toMatch(/£\s?12\.50/);
    expect(money(null, 'USD')).toMatch(/\$\s?0\.00/);
    expect(bytes(512)).toBe('512 B');
    expect(bytes(2048)).toBe('2 KB');
    expect(bytes(25 * 1024 * 1024)).toBe('25.0 MB');
  });
});

describe('doseTimeLabel (medication time zones)', () => {
  // 08:00 in London in winter is 08:00 UTC; in summer (BST) 07:00 UTC.
  const winter = '2026-11-25T08:00:00.000Z';
  const summer = '2026-07-01T07:00:00.000Z';

  it('shows the prescribed wall-clock time in the schedule’s own zone, whatever the viewer’s zone', async () => {
    const { doseTimeLabel } = await import('./format');
    expect(doseTimeLabel(winter, 'Europe/London', 'Europe/London')).toEqual({ time: '08:00', local: null, zone: null });
    expect(doseTimeLabel(winter, 'Europe/London', 'Asia/Karachi')).toEqual({ time: '08:00', local: '13:00', zone: 'London' });
    expect(doseTimeLabel(summer, 'Europe/London', 'Asia/Karachi')).toEqual({ time: '08:00', local: '12:00', zone: 'London' });
    expect(doseTimeLabel(winter, 'Europe/London', 'America/New_York')).toEqual({ time: '08:00', local: '03:00', zone: 'London' });
  });

  it('does not add a local time when the clocks agree, and falls back to the viewer zone for legacy data', async () => {
    const { doseTimeLabel } = await import('./format');
    expect(doseTimeLabel(winter, 'Europe/Dublin', 'Europe/London').local).toBeNull();
    expect(doseTimeLabel(winter, 'America/Los_Angeles', 'Asia/Karachi').zone).toBe('Los Angeles');
    expect(doseTimeLabel(winter, undefined, 'Asia/Karachi')).toEqual({ time: '13:00', local: null, zone: null });
  });
});

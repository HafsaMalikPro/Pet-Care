import { differenceInMonths, format, formatDistanceToNowStrict, isValid, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';

const toDate = (d: string | Date | null | undefined) => (d ? (typeof d === 'string' ? parseISO(d) : d) : null);

export function fmtDate(d: string | Date | null | undefined, pattern = 'd MMM yyyy') {
  const x = toDate(d);
  return x && isValid(x) ? format(x, pattern) : '—';
}

/** Date-only values (stored as UTC midnight) must not shift across timezones. */
export function fmtDay(d: string | null | undefined, pattern = 'd MMM yyyy') {
  if (!d) return '—';
  const x = parseISO(d.slice(0, 10));
  return isValid(x) ? format(x, pattern) : '—';
}

export function fmtDateTime(d: string | Date | null | undefined, tz?: string, pattern = 'EEE d MMM yyyy, HH:mm') {
  const x = toDate(d);
  if (!x || !isValid(x)) return '—';
  return tz ? formatInTimeZone(x, tz, pattern) : format(x, pattern);
}

export function fmtTime(d: string | Date, tz?: string) {
  const x = toDate(d)!;
  return tz ? formatInTimeZone(x, tz, 'HH:mm') : format(x, 'HH:mm');
}

export function tzAbbrev(d: string | Date, tz: string) {
  return formatInTimeZone(toDate(d)!, tz, 'zzz');
}

export function fromNow(d: string | Date | null | undefined) {
  const x = toDate(d);
  return x && isValid(x) ? formatDistanceToNowStrict(x, { addSuffix: true }) : '—';
}

export function petAge(dob?: string | null, estimatedMonths?: number | null): string {
  let months: number | null = null;
  if (dob) months = differenceInMonths(new Date(), parseISO(dob.slice(0, 10)));
  else if (estimatedMonths != null) months = estimatedMonths;
  if (months == null) return 'Age unknown';
  const prefix = dob ? '' : '~';
  if (months < 1) return `${prefix}Under 1 month`;
  if (months < 24) return `${prefix}${months} month${months === 1 ? '' : 's'}`;
  return `${prefix}${Math.floor(months / 12)} years`;
}

export function money(amount: number | string | null | undefined, currency = 'USD') {
  const n = typeof amount === 'string' ? Number(amount) : (amount ?? 0);
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
}

export const KG_PER_LB = 0.45359237;
export function weight(kg: number | string | null | undefined, units: 'METRIC' | 'IMPERIAL' = 'METRIC') {
  if (kg == null || kg === '') return '—';
  const n = Number(kg);
  return units === 'IMPERIAL' ? `${(n / KG_PER_LB).toFixed(1)} lb` : `${n.toFixed(n < 10 ? 2 : 1)} kg`;
}
export const toKg = (value: number, units: 'METRIC' | 'IMPERIAL') => (units === 'IMPERIAL' ? value * KG_PER_LB : value);
export const fromKg = (kg: number, units: 'METRIC' | 'IMPERIAL') => (units === 'IMPERIAL' ? kg / KG_PER_LB : kg);

export function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Dose time label. Medication schedules are anchored to the time zone they were prescribed in (the owner's zone at the
 * time), so a dose stays at its prescribed wall-clock time there even when someone views it from elsewhere.
 * Shows the prescribed time; adds the viewer's local equivalent when the zones give a different clock time.
 */
export function doseTimeLabel(scheduledFor: string | Date, scheduleTz: string | undefined, viewerTz: string): { time: string; local: string | null; zone: string | null } {
  if (!scheduleTz) return { time: fmtTime(scheduledFor, viewerTz), local: null, zone: null };
  const time = fmtTime(scheduledFor, scheduleTz);
  const local = fmtTime(scheduledFor, viewerTz);
  if (local === time) return { time, local: null, zone: null };
  return { time, local, zone: scheduleTz.split('/').pop()!.replace(/_/g, ' ') };
}

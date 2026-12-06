import type { LabResult } from '@/types/ops';

export interface ComparisonCell { value: string; numeric: number | null; flag: 'LOW' | 'HIGH' | null; unit: string | null }
export interface ComparisonRow { analyte: string; unit: string | null; referenceLow: number | null; referenceHigh: number | null; cells: (ComparisonCell | null)[]; trend: 'UP' | 'DOWN' | 'SAME' | null }
export interface Comparison { dates: { id: string; date: string; source: string }[]; rows: ComparisonRow[] }

const num = (v: string) => { const n = Number(String(v).replace(',', '.').replace(/[^0-9.+-eE]/g, '')); return Number.isFinite(n) && /\d/.test(v) ? n : null; };
const key = (a: string) => a.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Lines up results from different visits by analyte (case and spacing ignored), oldest visit first, so values can
 * be compared across visits. A value is flagged against its own result's reference range; the trend compares the
 * two most recent numeric values. Different units for the same analyte are never compared (trend left empty).
 */
export function buildLabComparison(results: LabResult[]): Comparison {
  const visits = [...results].sort((a, b) => new Date(a.resultDate).getTime() - new Date(b.resultDate).getTime());
  const rows = new Map<string, ComparisonRow>();
  visits.forEach((r, col) => {
    for (const v of r.values) {
      const k = key(v.analyte);
      if (!rows.has(k)) rows.set(k, { analyte: v.analyte.trim(), unit: v.unit, referenceLow: v.referenceLow, referenceHigh: v.referenceHigh, cells: visits.map(() => null), trend: null });
      const row = rows.get(k)!;
      const n = num(v.value);
      const flag = n == null ? null : v.referenceLow != null && n < v.referenceLow ? 'LOW' : v.referenceHigh != null && n > v.referenceHigh ? 'HIGH' : null;
      row.cells[col] = { value: v.value, numeric: n, flag, unit: v.unit };
      if (v.referenceLow != null) row.referenceLow = v.referenceLow;
      if (v.referenceHigh != null) row.referenceHigh = v.referenceHigh;
    }
  });
  for (const row of rows.values()) {
    const filled = row.cells.filter((c): c is ComparisonCell => c != null && c.numeric != null);
    const [prev, last] = filled.slice(-2);
    if (prev && last && (prev.unit ?? '') === (last.unit ?? '')) row.trend = last.numeric! > prev.numeric! ? 'UP' : last.numeric! < prev.numeric! ? 'DOWN' : 'SAME';
  }
  return { dates: visits.map((r) => ({ id: r.id, date: r.resultDate, source: r.source })), rows: [...rows.values()].sort((a, b) => a.analyte.localeCompare(b.analyte)) };
}

/** Tests with at least two numeric values in one unit: the ones a trend chart can show honestly. */
export function chartableRows(c: Comparison): ComparisonRow[] {
  return c.rows.filter((r) => {
    const cells = r.cells.filter((x): x is ComparisonCell => x != null && x.numeric != null);
    return cells.length >= 2 && new Set(cells.map((x) => x.unit ?? '')).size === 1;
  });
}

/** Chart points for one test: one per visit that measured it, oldest first. */
export function seriesFor(c: Comparison, row: ComparisonRow, label: (iso: string) => string) {
  return row.cells.flatMap((cell, i) => (cell?.numeric != null ? [{ x: label(c.dates[i].date), y: cell.numeric }] : []));
}

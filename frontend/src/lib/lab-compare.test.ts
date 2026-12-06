import { describe, expect, it } from 'vitest';
import type { LabResult } from '@/types/ops';
import { buildLabComparison, chartableRows, seriesFor } from './lab-compare';

const v = (analyte: string, value: string, unit: string | null, lo: number | null, hi: number | null) => ({ id: `${analyte}${value}`, analyte, value, unit, referenceLow: lo, referenceHigh: hi, referenceText: null, referenceSource: null, flag: null }) as unknown as LabResult['values'][number];
const r = (id: string, date: string, values: LabResult['values']) => ({ id, resultDate: date, source: 'CLINIC', values }) as unknown as LabResult;

describe('buildLabComparison', () => {
  it('orders visits oldest first and aligns analytes regardless of case or spacing', () => {
    const c = buildLabComparison([
      r('b', '2026-06-01', [v('ALT ', '95', 'U/L', 10, 100), v('Creatinine', '1.9', 'mg/dL', 0.5, 1.8)]),
      r('a', '2026-01-01', [v('alt', '60', 'U/L', 10, 100)]),
    ]);
    expect(c.dates.map((d) => d.id)).toEqual(['a', 'b']);
    const alt = c.rows.find((x) => x.analyte.toLowerCase() === 'alt')!;
    expect(alt.cells.map((x) => x?.value)).toEqual(['60', '95']);
    expect(alt.trend).toBe('UP');
    const crea = c.rows.find((x) => x.analyte === 'Creatinine')!;
    expect(crea.cells[0]).toBeNull(); // not measured at the first visit
    expect(crea.cells[1]!.flag).toBe('HIGH');
  });

  it('flags low values and never compares different units', () => {
    const c = buildLabComparison([
      r('a', '2026-01-01', [v('Glucose', '5.0', 'mmol/L', 3.9, 7.8)]),
      r('b', '2026-02-01', [v('Glucose', '60', 'mg/dL', 70, 140)]),
    ]);
    const g = c.rows[0];
    expect(g.cells[1]!.flag).toBe('LOW');
    expect(g.trend).toBeNull();
  });

  it('handles non-numeric results without a flag or trend', () => {
    const c = buildLabComparison([r('a', '2026-01-01', [v('Parvo antigen', 'Negative', null, null, null)]), r('b', '2026-03-01', [v('Parvo antigen', 'Negative', null, null, null)])]);
    expect(c.rows[0].cells.map((x) => x?.flag)).toEqual([null, null]);
    expect(c.rows[0].trend).toBeNull();
  });

  it('charts only tests with two or more numeric values in a single unit', () => {
    const c = buildLabComparison([
      r('a', '2026-01-01', [v('ALT', '60', 'U/L', 10, 100), v('Glucose', '5', 'mmol/L', 3.9, 7.8), v('Parvo', 'Negative', null, null, null)]),
      r('b', '2026-03-01', [v('ALT', '80', 'U/L', 10, 100), v('Glucose', '95', 'mg/dL', 70, 140), v('Parvo', 'Negative', null, null, null)]),
    ]);
    const rows = chartableRows(c);
    expect(rows.map((x) => x.analyte)).toEqual(['ALT']);
    expect(seriesFor(c, rows[0], (d) => d.slice(0, 7))).toEqual([{ x: '2026-01', y: 60 }, { x: '2026-03', y: 80 }]);
  });
});

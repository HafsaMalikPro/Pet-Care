/** Preventive care (deworming, flea & tick, heartworm): API shapes and labels. */
export type PreventiveKind = 'DEWORMING' | 'FLEA_TICK' | 'HEARTWORM' | 'OTHER';
export type PreventiveStatus = 'OVERDUE' | 'DUE_SOON' | 'UP_TO_DATE' | 'COMPLETED' | 'STOPPED';
export interface PreventivePlan {
  id: string; kind: PreventiveKind; productName: string; intervalDays: number; nextDueAt: string | null; endsOn: string | null; active: boolean; notes: string | null;
  status: PreventiveStatus; lastGivenAt: string | null; doses: { id: string; givenAt: string; notes: string | null }[];
}

export const KIND_LABEL: Record<PreventiveKind, string> = { DEWORMING: 'Deworming', FLEA_TICK: 'Flea & tick', HEARTWORM: 'Heartworm', OTHER: 'Other preventive' };

export const INTERVALS: [string, string][] = [['30', 'Monthly'], ['90', 'Every 3 months'], ['182', 'Every 6 months'], ['365', 'Yearly'], ['7', 'Weekly'], ['14', 'Every 2 weeks']];
export const everyLabel = (d: number) => INTERVALS.find(([v]) => Number(v) === d)?.[1] ?? `Every ${d} days`;

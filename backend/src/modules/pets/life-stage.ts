import { differenceInMonthsUtc } from './pet-utils';

export interface LifeStageDef {
  stage: string;
  label: string;
  minAgeMonths: number;
  maxAgeMonths: number | null;
  description: string;
  careFocus: string[];
  source: string;
}

/** Pet Life-Stage Engine: picks the admin-managed, source-cited definition for the pet's species and age. */
export function computeLifeStage(defs: LifeStageDef[], dob: Date | null, estimatedAgeMonths: number | null): (LifeStageDef & { ageMonths: number }) | null {
  const ageMonths = dob ? differenceInMonthsUtc(new Date(), dob) : estimatedAgeMonths;
  if (ageMonths == null) return null;
  const sorted = [...defs].sort((a, b) => a.minAgeMonths - b.minAgeMonths);
  const match = sorted.find((d) => ageMonths >= d.minAgeMonths && (d.maxAgeMonths == null || ageMonths < d.maxAgeMonths));
  return match ? { ...match, ageMonths } : null;
}

/** Per-clinic appointment rules (GAP-16 decision: configurable with documented defaults). */
export interface ClinicSettings {
  reservationHoldMinutes: number;
  cancellationWindowHours: number;
  minLeadTimeMinutes: number;
  maxAdvanceDays: number;
  requireConfirmation: boolean;
  allowOwnerReschedule: boolean;
}

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  reservationHoldMinutes: 10,
  cancellationWindowHours: 24,
  minLeadTimeMinutes: 60,
  maxAdvanceDays: 90,
  requireConfirmation: true,
  allowOwnerReschedule: true,
};

export function clinicSettings(raw: unknown): ClinicSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<ClinicSettings>;
  return { ...DEFAULT_CLINIC_SETTINGS, ...Object.fromEntries(Object.entries(s).filter(([k]) => k in DEFAULT_CLINIC_SETTINGS)) } as ClinicSettings;
}

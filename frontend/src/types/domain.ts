export type Source = 'OWNER' | 'CLINIC' | 'SYSTEM';
export interface Species { id: string; code: string; name: string }
export interface Pet {
  id: string; name: string; speciesId: string; breedId: string | null; breedText: string | null; gender: 'MALE' | 'FEMALE' | 'UNKNOWN';
  dateOfBirth: string | null; estimatedAgeMonths: number | null; weightKg: number | null; heightCm: number | null; color: string | null; adoptionDate: string | null;
  neuterStatus: 'NEUTERED' | 'INTACT' | 'UNKNOWN'; previousVeterinarian: string | null; specialCareInstructions: string | null; foodPreferences: string | null;
  dietaryRestrictions: string | null; targetWeightKg: number | null; dailyActivityGoalMin: number | null; status: 'ACTIVE' | 'ARCHIVED' | 'DECEASED'; isDemo: boolean;
  photoUrl: string | null; householdId: string; primaryOwnerId: string;
  species: Species; breed: { id: string; name: string } | null; household: { id: string; name: string };
  isOwner?: boolean;
}
export interface PetDetail extends Pet {
  identifiers: { id: string; type: string; value: string }[];
  allergies: { id: string; allergen: string; reaction: string | null; severity: string; source: Source; verificationStatus: string }[];
  conditions: { id: string; name: string; diagnosedAt: string | null; status: string; notes: string | null; source: Source; verificationStatus: string }[];
  insurance: { id: string; provider: string; policyNumber: string; coverage: string | null; validFrom: string | null; validTo: string | null; contactPhone: string | null }[];
  emergencyContacts: { id: string; name: string; relationship: string | null; phone: string; email: string | null }[];
  primaryOwner: { id: string; profile: { firstName: string; lastName: string } };
  lifeStage: { stage: string; label: string; description: string; careFocus: string[]; source: string; ageMonths: number } | null;
  access: { isOwner: boolean; permissions: string[] };
}
export interface TimelineEntry {
  id: string; type: string; title: string; detail?: string | null; occurredAt: string; source: Source; author: string | null;
  clinic: { id: string; name: string } | null; verificationStatus: string; attachments: { id: string; title: string }[]; edited: boolean; link?: string;
}
export interface Vaccination {
  id: string; petId: string; vaccineId: string | null; vaccineName: string; administeredAt: string; nextDueAt: string | null; manufacturer: string | null; batchNumber: string | null;
  administeredByName: string | null; clinicName: string | null; source: Source; verificationStatus: string; notes: string | null; pet?: { id: string; name: string };
}
export interface PrescriptionItem {
  id: string; medicationName: string; activeIngredient: string | null; strength: string | null; dosage: string; route: string; frequency: string; timesOfDay: string[];
  intervalDays: number; durationDays: number | null; startDate: string; endDate: string | null; quantity: string | null; instructions: string | null; refillsAllowed: number;
  schedules: { id: string; status: string; version: number }[];
}
export interface Prescription {
  id: string; petId: string; source: Source; status: string; issuedAt: string; discontinuedAt: string | null; discontinueReason: string | null; notes: string | null;
  prescriberName: string | null; version: number; items: PrescriptionItem[]; doctor: { id: string; displayName: string } | null; clinic: { id: string; name: string } | null; pet: { id: string; name: string };
  changes?: { id: string; changeType: string; reason: string | null; createdAt: string }[];
}
export interface Dose {
  scheduleId: string; scheduledFor: string; /** IANA zone the schedule is anchored to (prescribed times are wall-clock times there). */ timezone?: string; pet: { id: string; name: string }; prescriptionId: string; source: Source; clinic: string | null; medicationName: string;
  strength: string | null; dosage: string; route: string; instructions: string | null; canLog: boolean;
  log: { id: string; status: 'GIVEN' | 'MISSED' | 'SKIPPED'; administeredAt: string | null; notes: string | null; sideEffects: string | null } | null;
}
export interface MedicalDocument {
  id: string; title: string; category: string; status: string; source: Source; verificationStatus: string; createdAt: string; currentVersion: number; description: string | null;
  clinic: { id: string; name: string } | null;
  versions: { version: number; fileName: string; mimeType: string; sizeBytes: number; createdAt: string; checksumSha256: string | null }[];
}
export interface MedicalRecord {
  id: string; petId: string; recordType: string; title: string; content: { summary?: string | null; details?: string | null; clinicName?: string | null; veterinarianName?: string | null };
  occurredAt: string; source: Source; verificationStatus: string; version: number; clinic: { id: string; name: string } | null; doctor: { displayName: string } | null;
  documents: { id: string; title: string; status: string }[]; _count?: { amendments: number; versions: number };
}

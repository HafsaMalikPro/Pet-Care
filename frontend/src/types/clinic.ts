export interface ClinicCard {
  id: string; slug: string; name: string; description: string | null; country: string; currency: string; verified: boolean; verificationStatus: string; isDemo: boolean;
  logoUrl: string | null; emergencyServices: boolean; ratingAverage: number; ratingCount: number; priceRange: { min: number; max: number } | null;
  city: string | null; address: string | null; branchCount: number; openNow: boolean; distanceKm: number | null; specialties: string[]; serviceCategories: string[]; species: string[]; nextAvailable: string | null;
}
export interface OpeningHours { dayOfWeek: number; opensAt: string | null; closesAt: string | null; isClosed: boolean }
export interface Branch { id: string; name: string; addressLine1: string; addressLine2: string | null; city: string; region: string | null; postalCode: string | null; country: string; latitude: number | null; longitude: number | null; timezone: string; phone: string | null; email: string | null; isMain: boolean; emergencyAvailable: boolean; isActive: boolean; openingHours: OpeningHours[]; openNow?: boolean }
export interface ClinicService { id: string; name: string; category: string; description: string | null; durationMinutes: number; price: number; supportedSpecies: string[]; consultationType: 'IN_PERSON' | 'VIRTUAL' | 'HOME_VISIT'; onlineBookable: boolean; isActive?: boolean }
export interface DoctorCard { id: string; displayName: string; photoUrl: string | null; bio: string | null; qualifications: string[]; experienceYears: number | null; languages: string[]; consultationTypes: string[]; speciesTreated: string[]; acceptsOnlineBooking: boolean; ratingAverage: number; ratingCount: number; specializations: string[]; verifiedCredentials: { type: string; title: string; country: string | null }[]; licenseVerified: boolean; clinic?: { id: string; name: string; slug: string; city: string | null; isDemo?: boolean } }
export interface ClinicProfile {
  id: string; slug: string; name: string; description: string | null; country: string; currency: string; email: string; phone: string; website: string | null; verified: boolean; verificationStatus: string; isDemo: boolean;
  facilities: string[]; emergencyServices: boolean; policies: string | null; ratingAverage: number; ratingCount: number; departments: { id: string; name: string }[]; logoUrl: string | null; coverUrl: string | null;
  branches: Branch[]; services: ClinicService[]; doctors: DoctorCard[];
  reviews: { id: string; rating: number; title: string | null; body: string; createdAt: string; verified: boolean; author: string; doctor: string | null; service: string | null; clinicResponse: string | null; clinicRespondedAt: string | null }[];
}
export interface Availability { timezone: string; durationMinutes: number; days: { date: string; closed: boolean; reason?: string; slots: { startAt: string; endAt: string; doctorIds: string[] }[] }[] }
export interface Appointment {
  id: string; reference: string; startAt: string; endAt: string; status: string; type: string; reason: string | null; ownerNotes: string | null; videoUrl: string | null; cancellationReason: string | null; lateCancellation: boolean; proposedStartAt: string | null; source: string;
  pet: { id: string; name: string; species?: { name: string }; isDemo?: boolean; allergies?: { allergen: string; severity: string }[] };
  clinic: { id: string; name: string; slug: string; phone?: string; currency?: string };
  branch: { id?: string; name: string; addressLine1?: string; city?: string; timezone: string; phone?: string | null };
  doctor: { id?: string; displayName: string }; service: { id?: string; name: string; durationMinutes?: number; price?: string | number } | null;
  statusHistory?: { id: string; fromStatus: string | null; toStatus: string; reason: string | null; createdAt: string }[];
  bookedBy?: { email: string; profile: { firstName: string; lastName: string; phone: string | null } | null };
  consultation?: { id: string; status: string } | null; review?: { id: string } | null;
  policy?: { cancellationWindowHours: number; allowOwnerReschedule: boolean; text: string | null }; canManage?: boolean;
  notes?: { id: string; content: string; authorName: string | null; createdAt: string }[]; attachedDocuments?: { id: string; title: string; category: string }[];
}
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const PET_PERMISSIONS: [string, string][] = [
  ['VIEW_PET_PROFILE', 'View profile'],
  ['VIEW_MEDICAL_RECORDS', 'View medical records'],
  ['EDIT_CARE_LOGS', 'Log feeding, walks & grooming'],
  ['MANAGE_MEDICATION_LOGS', 'Log medication doses'],
  ['BOOK_APPOINTMENTS', 'Book appointments'],
  ['VIEW_BILLING', 'View invoices'],
  ['INVITE_CAREGIVERS', 'Invite caregivers'],
];
export const HOUSEHOLD_ROLES: [string, string][] = [['HOUSEHOLD_MEMBER', 'Family member'], ['CAREGIVER', 'Caregiver'], ['PET_SITTER', 'Pet sitter'], ['GROOMER', 'Groomer'], ['PET_OWNER', 'Co-owner (full access)']];
export const TASKS: [string, string][] = [['FEEDING', 'Feeding'], ['MEDICATION', 'Medication'], ['WALKING', 'Walking'], ['APPOINTMENTS', 'Appointments'], ['GROOMING', 'Grooming'], ['OTHER', 'Other']];

export interface Household {
  id: string; name: string; myRole: string;
  members: { userId: string; role: string; status: string; email: string; name: string; since: string }[];
  invitations: { id: string; email: string; role: string; petIds: string[]; permissions: string[]; accessExpiresAt: string | null; expiresAt: string; createdAt: string }[];
  pets: { id: string; name: string; species: { name: string; code: string }; accessGrants: { id: string; userId: string; permissions: string[]; expiresAt: string | null; expired: boolean }[]; careAssignments: { id: string; userId: string; taskType: string; schedule: string | null; notes: string | null }[] }[];
}
export interface CareCalendar { events: { at: string; petId: string; pet: string; kind: string; title: string; assignee: string | null }[]; feeding: { petId: string; pet: string; food: string; portion: string; times: string[]; assignee: string | null }[] }

import { RoleCode, RoleScope } from '@prisma/client';

/**
 * Permission catalog: the single source of truth for RBAC seeding and checks.
 * Platform permissions come from user_roles; clinic permissions from clinic_members.roles;
 * pet-level household permissions from pet_access_permissions (see PET_PERMISSIONS).
 */
export const PERMISSIONS = {
  // Platform administration
  'platform:users.manage': 'Manage user accounts',
  'platform:admins.manage': 'Grant or revoke platform administrator roles',
  'platform:clinics.manage': 'Manage clinic listings',
  'platform:clinics.verify': 'Approve, reject or suspend clinic verification',
  'platform:doctors.verify': 'Verify veterinarian credentials',
  'platform:catalog.manage': 'Manage species, breeds, medication, vaccine and food catalogs',
  'platform:clinical.review': 'Review imported drug-interaction data (veterinarians only)',
  'platform:reviews.moderate': 'Moderate reviews and review reports',
  'platform:content.manage': 'Manage blog, help and pet care library content',
  'platform:subscriptions.manage': 'Manage subscription plans and subscriptions',
  'platform:settings.manage': 'Manage platform settings and feature flags',
  'platform:audit.view': 'View audit logs',
  'platform:support.manage': 'Handle support tickets',
  'platform:analytics.view': 'View platform analytics',
  // Clinic (tenant-scoped)
  'clinic:settings.manage': 'Manage clinic profile, branches, hours, holidays, rules and policies',
  'clinic:staff.manage': 'Manage clinic staff and their roles',
  'clinic:doctors.manage': 'Manage doctor profiles, schedules and leave',
  'clinic:services.manage': 'Manage services and consultation prices',
  'clinic:appointments.view': 'View appointments and calendar',
  'clinic:appointments.manage': 'Create, confirm, reschedule, cancel and check in appointments',
  'clinic:patients.view': 'View the patient directory (non-clinical details)',
  'clinic:clinical.read': 'Read authorized clinical records',
  'clinic:clinical.write': 'Write consultations, observations, diagnoses and treatments',
  'clinic:clinical.sign': 'Sign and amend clinical records',
  'clinic:prescriptions.read': 'Read prescriptions',
  'clinic:prescriptions.write': 'Create, change and discontinue prescriptions',
  'clinic:lab.order': 'Create laboratory orders',
  'clinic:lab.process': 'Process laboratory work and enter results',
  'clinic:lab.review': 'Review laboratory results',
  'clinic:pharmacy.manage': 'Dispense medication',
  'clinic:inventory.manage': 'Manage inventory',
  'clinic:billing.view': 'View invoices',
  'clinic:billing.manage': 'Create, issue and void invoices',
  'clinic:reports.view': 'View clinic analytics and reports',
  'clinic:messages.manage': 'Communicate with clients',
  'clinic:reviews.respond': 'Respond to reviews',
} as const;

export type PermissionCode = keyof typeof PERMISSIONS;

const all = (prefix: string) => (Object.keys(PERMISSIONS) as PermissionCode[]).filter((p) => p.startsWith(prefix));

export const ROLE_DEFINITIONS: Record<RoleCode, { name: string; scope: RoleScope; description: string; permissions: PermissionCode[] }> = {
  SUPER_ADMIN: { name: 'Super administrator', scope: 'PLATFORM', description: 'Full platform control', permissions: all('platform:') },
  PLATFORM_ADMIN: {
    name: 'Platform administrator',
    scope: 'PLATFORM',
    description: 'Operates the platform',
    permissions: all('platform:').filter((p) => p !== 'platform:admins.manage' && p !== 'platform:settings.manage' && p !== 'platform:clinical.review'),
  },
  CLINICAL_REVIEWER: { name: 'Clinical reviewer', scope: 'PLATFORM', description: 'Veterinarian who approves or rejects imported drug-interaction data', permissions: ['platform:clinical.review'] },
  PET_OWNER: { name: 'Pet owner', scope: 'PLATFORM', description: 'Manages their own pets', permissions: [] },
  HOUSEHOLD_MEMBER: { name: 'Household member', scope: 'HOUSEHOLD', description: 'Accesses explicitly shared pet information', permissions: [] },
  CAREGIVER: { name: 'Caregiver', scope: 'HOUSEHOLD', description: 'Coordinates feeding, medication, exercise and appointments', permissions: [] },
  GROOMER: { name: 'Groomer', scope: 'HOUSEHOLD', description: 'Caregiver focused on grooming (permissions granted per pet)', permissions: [] },
  PET_SITTER: { name: 'Pet sitter', scope: 'HOUSEHOLD', description: 'Caregiver with temporary access (permissions granted per pet)', permissions: [] },
  CLINIC_ADMIN: {
    name: 'Clinic administrator',
    scope: 'CLINIC',
    description: 'Manages the clinic',
    permissions: [
      'clinic:settings.manage', 'clinic:staff.manage', 'clinic:doctors.manage', 'clinic:services.manage',
      'clinic:appointments.view', 'clinic:appointments.manage', 'clinic:patients.view', 'clinic:billing.view',
      'clinic:billing.manage', 'clinic:reports.view', 'clinic:messages.manage', 'clinic:reviews.respond',
      'clinic:inventory.manage', 'clinic:prescriptions.read',
    ],
  },
  VETERINARIAN: {
    name: 'Veterinarian',
    scope: 'CLINIC',
    description: 'Conducts consultations, writes EMR, prescriptions and lab orders',
    permissions: [
      'clinic:appointments.view', 'clinic:appointments.manage', 'clinic:patients.view', 'clinic:clinical.read',
      'clinic:clinical.write', 'clinic:clinical.sign', 'clinic:prescriptions.read', 'clinic:prescriptions.write',
      'clinic:lab.order', 'clinic:lab.review', 'clinic:messages.manage', 'clinic:billing.view',
    ],
  },
  RECEPTIONIST: {
    name: 'Receptionist',
    scope: 'CLINIC',
    description: 'Manages appointments without unnecessary clinical access',
    permissions: [
      'clinic:appointments.view', 'clinic:appointments.manage', 'clinic:patients.view', 'clinic:billing.view',
      'clinic:billing.manage', 'clinic:messages.manage',
    ],
  },
  VETERINARY_NURSE: {
    name: 'Veterinary nurse',
    scope: 'CLINIC',
    description: 'Clinical support: vitals, observations, check-in, sample collection',
    permissions: [
      'clinic:appointments.view', 'clinic:appointments.manage', 'clinic:patients.view', 'clinic:clinical.read',
      'clinic:clinical.write', 'clinic:prescriptions.read', 'clinic:lab.process',
    ],
  },
  LAB_TECHNICIAN: {
    name: 'Lab technician',
    scope: 'CLINIC',
    description: 'Manages assigned laboratory work',
    permissions: ['clinic:patients.view', 'clinic:lab.process'],
  },
  PHARMACIST: {
    name: 'Pharmacist',
    scope: 'CLINIC',
    description: 'Dispenses medication and manages pharmacy stock',
    permissions: ['clinic:patients.view', 'clinic:prescriptions.read', 'clinic:pharmacy.manage', 'clinic:inventory.manage'],
  },
};

export const CLINIC_ROLES: RoleCode[] = ['CLINIC_ADMIN', 'VETERINARIAN', 'RECEPTIONIST', 'VETERINARY_NURSE', 'LAB_TECHNICIAN', 'PHARMACIST'];
export const HOUSEHOLD_ROLES: RoleCode[] = ['HOUSEHOLD_MEMBER', 'CAREGIVER', 'GROOMER', 'PET_SITTER'];

/** Pet-level permission codes an owner can grant (Part 14). */
export const PET_PERMISSIONS = [
  'VIEW_PET_PROFILE',
  'VIEW_MEDICAL_RECORDS',
  'EDIT_CARE_LOGS',
  'MANAGE_MEDICATION_LOGS',
  'BOOK_APPOINTMENTS',
  'VIEW_BILLING',
  'INVITE_CAREGIVERS',
] as const;
export type PetPermission = (typeof PET_PERMISSIONS)[number];

export function permissionsForRoles(roles: RoleCode[]): Set<PermissionCode> {
  const set = new Set<PermissionCode>();
  for (const r of roles) for (const p of ROLE_DEFINITIONS[r].permissions) set.add(p);
  return set;
}

export type RoleCode =
  | 'SUPER_ADMIN' | 'PLATFORM_ADMIN' | 'CLINICAL_REVIEWER' | 'PET_OWNER' | 'HOUSEHOLD_MEMBER' | 'VETERINARIAN' | 'CLINIC_ADMIN' | 'RECEPTIONIST'
  | 'VETERINARY_NURSE' | 'LAB_TECHNICIAN' | 'PHARMACIST' | 'CAREGIVER' | 'GROOMER' | 'PET_SITTER';
export type UnitSystem = 'METRIC' | 'IMPERIAL';

export interface ClinicMembership {
  clinicId: string;
  name: string;
  slug: string;
  currency: string;
  verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  roles: RoleCode[];
  branchId: string | null;
  doctorId: string | null;
  permissions: string[];
}

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  hasPassword: boolean;
  oauthProviders: string[];
  isDemo: boolean;
  createdAt: string;
  profile: { firstName: string; lastName: string; phone: string | null; timezone: string; locale: string; unitSystem: UnitSystem; avatarKey: string | null };
  platformRoles: RoleCode[];
  permissions: string[];
  clinics: ClinicMembership[];
  households: { householdId: string; name: string; role: RoleCode }[];
}

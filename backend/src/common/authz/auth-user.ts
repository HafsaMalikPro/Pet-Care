import { RoleCode } from '@prisma/client';
import type { PermissionCode } from './permissions';

export interface AuthUser {
  id: string;
  email: string;
  sessionId: string;
  emailVerified: boolean;
  platformRoles: RoleCode[];
  permissions: Set<PermissionCode>;
  isDemo: boolean;
  mfaEnabled: boolean;
}

export interface ClinicContext {
  clinicId: string;
  memberId: string;
  roles: RoleCode[];
  permissions: Set<PermissionCode>;
  /** null = all branches */
  branchId: string | null;
  doctorId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      clinic?: ClinicContext;
    }
  }
}

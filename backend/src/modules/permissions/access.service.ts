import { Injectable } from '@nestjs/common';
import { Pet, RoleCode } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { PermissionCode, PetPermission, permissionsForRoles, PET_PERMISSIONS } from '../../common/authz/permissions';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuthCacheService } from './auth-cache.service';

export interface PetAccess {
  pet: Pet;
  isOwner: boolean;
  permissions: Set<PetPermission>;
}

/**
 * Central authorization decisions. Controllers never decide access themselves:
 * - platform permissions: user_roles → role_permissions (catalog in permissions.ts)
 * - clinic permissions: clinic_members.roles (tenant-scoped)
 * - pet access: primary owner / co-owner (household PET_OWNER) / explicit per-pet grants
 * - clinic access to a pet: an appointment relationship (basic) or an owner consent grant (full history)
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService, private readonly cache: AuthCacheService) {}

  async platformRoles(userId: string): Promise<RoleCode[]> {
    const rows = await this.prisma.userRole.findMany({ where: { userId }, select: { role: { select: { code: true } } } });
    return rows.map((r) => r.role.code);
  }

  /** Active clinic membership. Cached briefly per (user, clinic); invalidated on any membership change (AuthCacheService). */
  async clinicContext(userId: string, clinicId: string): Promise<ClinicContext | null> {
    const m = await this.cache.cached(userId, `c:${clinicId}`, async () => {
      const row = await this.prisma.clinicMember.findUnique({
        where: { clinicId_userId: { clinicId, userId } },
        select: { id: true, roles: true, branchId: true, status: true, doctor: { select: { id: true } }, clinic: { select: { closedAt: true } } },
      });
      if (!row || row.status !== 'ACTIVE' || row.clinic.closedAt) return null;
      return { memberId: row.id, roles: row.roles, branchId: row.branchId, doctorId: row.doctor?.id ?? null };
    });
    if (!m) return null;
    return { clinicId, memberId: m.memberId, roles: m.roles, permissions: permissionsForRoles(m.roles), branchId: m.branchId, doctorId: m.doctorId };
  }

  requireClinicPermission(ctx: ClinicContext, ...perms: PermissionCode[]) {
    if (!perms.some((p) => ctx.permissions.has(p))) throw Errors.forbidden();
  }

  /** Branch-level permission check: members restricted to one branch cannot act on others. */
  assertBranch(ctx: ClinicContext, branchId: string | null | undefined) {
    if (ctx.branchId && branchId && ctx.branchId !== branchId) throw Errors.forbidden('You do not have access to this branch');
  }

  async petAccess(user: Pick<AuthUser, 'id'>, petId: string): Promise<PetAccess | null> {
    const pet = await this.prisma.pet.findUnique({ where: { id: petId } });
    if (!pet) return null;
    if (pet.primaryOwnerId === user.id) return { pet, isOwner: true, permissions: new Set(PET_PERMISSIONS) };
    const member = await this.prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId: pet.householdId, userId: user.id } },
    });
    if (member?.status === 'ACTIVE' && member.role === 'PET_OWNER') return { pet, isOwner: true, permissions: new Set(PET_PERMISSIONS) };
    const grant = await this.prisma.petAccessPermission.findUnique({ where: { petId_userId: { petId, userId: user.id } } });
    if (!grant || grant.revokedAt || (grant.expiresAt && grant.expiresAt < new Date())) return null;
    if (member && member.status !== 'ACTIVE') return null;
    const perms = new Set(grant.permissions.filter((p): p is PetPermission => (PET_PERMISSIONS as readonly string[]).includes(p)));
    if (perms.size === 0) return null;
    return { pet, isOwner: false, permissions: perms };
  }

  /** Throws 404 when the user has no relationship with the pet (avoids leaking existence) and 403 when the permission is missing. */
  async assertPet(user: Pick<AuthUser, 'id'>, petId: string, permission: PetPermission | 'OWNER' = 'VIEW_PET_PROFILE'): Promise<PetAccess> {
    const access = await this.petAccess(user, petId);
    if (!access) throw Errors.notFound('Pet');
    if (permission === 'OWNER' ? !access.isOwner : !access.permissions.has(permission)) throw Errors.forbidden();
    return access;
  }

  /** IDs of all pets the user can see with the given permission. */
  async accessiblePetIds(userId: string, permission: PetPermission = 'VIEW_PET_PROFILE'): Promise<string[]> {
    const [owned, coOwned, grants] = await Promise.all([
      this.prisma.pet.findMany({ where: { primaryOwnerId: userId }, select: { id: true } }),
      this.prisma.pet.findMany({ where: { household: { members: { some: { userId, role: 'PET_OWNER', status: 'ACTIVE' } } } }, select: { id: true } }),
      this.prisma.petAccessPermission.findMany({
        where: { userId, revokedAt: null, permissions: { has: permission }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { petId: true },
      }),
    ]);
    return [...new Set([...owned, ...coOwned].map((p) => p.id).concat(grants.map((g) => g.petId)))];
  }

  /**
   * What a clinic may see about a pet.
   * relationship: the pet has (or had) a real appointment with the clinic (not a draft and not cancelled, SEC-18),
   * the clinic authored a record for it, or an active owner consent grant exists.
   * fullHistory: the owner granted FULL access; otherwise the clinic only sees records it authored plus
   * the basic safety profile (allergies, conditions, vaccinations).
   */
  async clinicPetAccess(clinicId: string, petId: string): Promise<{ relationship: boolean; fullHistory: boolean }> {
    const [grant, appt] = await Promise.all([
      this.prisma.medicalRecordAccess.findUnique({ where: { petId_clinicId: { petId, clinicId } } }),
      this.prisma.appointment.findFirst({ where: { clinicId, petId, status: { notIn: ['DRAFT', 'CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC'] } }, select: { id: true } }),
    ]);
    const activeGrant = grant && !grant.revokedAt && (!grant.expiresAt || grant.expiresAt > new Date()) ? grant : null;
    const authored = appt ? null : await this.prisma.medicalRecord.findFirst({ where: { clinicId, petId }, select: { id: true } });
    return { relationship: Boolean(activeGrant || appt || authored), fullHistory: activeGrant?.scope === 'FULL' };
  }

  async assertClinicPet(ctx: ClinicContext, petId: string) {
    const access = await this.clinicPetAccess(ctx.clinicId, petId);
    if (!access.relationship) throw Errors.notFound('Patient');
    return access;
  }
}

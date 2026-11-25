import { Global, Injectable, Module } from '@nestjs/common';
import { AppError } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';

export interface OwnerEntitlements {
  planCode: string;
  maxPets: number;
  storageMb: number;
  maxHouseholdMembers: number;
  advancedAnalytics: boolean;
  advancedReports: boolean;
  reminderCustomization: boolean;
}
export interface ClinicEntitlements {
  planCode: string;
  maxBranches: number;
  maxDoctors: number;
  billing: boolean;
  inventory: boolean;
  advancedReports: boolean;
  automatedReminders: boolean;
  apiIntegrations: boolean;
}

/**
 * Plan entitlements. Essential medical records, exports and reminders are never gated
 * (Part 15.3); limits apply only to the number of pets, storage and premium features.
 */
@Injectable()
export class EntitlementsService {
  constructor(private readonly prisma: PrismaService) {}

  private async activePlan(where: { userId?: string; clinicId?: string }, fallbackCode: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { ...where, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] }, currentPeriodEnd: { gt: new Date() } },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    if (sub) return sub.plan;
    return this.prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: fallbackCode } });
  }

  /**
   * Accounts without an admin-assigned tier get the standard tier (payments are out of scope, so there is
   * no purchase path). Configure with DEFAULT_OWNER_TIER / DEFAULT_CLINIC_TIER (plan codes).
   */
  async owner(userId: string): Promise<OwnerEntitlements> {
    const plan = await this.activePlan({ userId }, process.env.DEFAULT_OWNER_TIER || 'PREMIUM');
    return { planCode: plan.code, ...(plan.entitlements as Omit<OwnerEntitlements, 'planCode'>) };
  }

  async clinic(clinicId: string): Promise<ClinicEntitlements> {
    const plan = await this.activePlan({ clinicId }, process.env.DEFAULT_CLINIC_TIER || 'CLINIC_PROFESSIONAL');
    return { planCode: plan.code, ...(plan.entitlements as Omit<ClinicEntitlements, 'planCode'>) };
  }

  async assertCanAddPet(userId: string) {
    const ent = await this.owner(userId);
    const count = await this.prisma.pet.count({ where: { primaryOwnerId: userId, status: 'ACTIVE' } });
    if (count >= ent.maxPets) {
      throw new AppError('PLAN_LIMIT_PETS', `Your account can have up to ${ent.maxPets} active pets. Archive a pet to add another, or contact support if you need more.`, 402, { limit: ent.maxPets });
    }
  }

  async storageUsedBytes(ownerId: string): Promise<number> {
    const r = await this.prisma.$queryRaw<{ total: bigint | null }[]>`
      SELECT COALESCE(SUM(v."sizeBytes"), 0)::bigint AS total
      FROM document_versions v JOIN medical_documents d ON d.id = v."documentId" JOIN pets p ON p.id = d."petId"
      WHERE p."primaryOwnerId" = ${ownerId}::uuid AND d."deletedAt" IS NULL AND d.source = 'OWNER'`;
    return Number(r[0]?.total ?? 0);
  }

  async assertStorage(ownerId: string, addBytes: number) {
    const ent = await this.owner(ownerId);
    const used = await this.storageUsedBytes(ownerId);
    if (used + addBytes > ent.storageMb * 1024 * 1024) {
      throw new AppError('PLAN_LIMIT_STORAGE', `This upload would exceed your ${ent.storageMb >= 1024 ? `${ent.storageMb / 1024} GB` : `${ent.storageMb} MB`} document storage. Remove unused documents or contact support. Existing records stay accessible.`, 402);
    }
  }

  async assertClinicFeature(clinicId: string, feature: 'billing' | 'inventory' | 'advancedReports' | 'automatedReminders' | 'apiIntegrations') {
    const ent = await this.clinic(clinicId);
    if (!ent[feature]) throw new AppError('PLAN_FEATURE_UNAVAILABLE', 'This feature is not enabled for your clinic. Contact PetCare support to enable it.', 402, { feature });
  }
}

@Global()
@Module({ providers: [EntitlementsService], exports: [EntitlementsService] })
export class EntitlementsModule {}

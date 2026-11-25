import { Injectable } from '@nestjs/common';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { EntitlementsService } from './entitlements.service';

/**
 * Access tiers (formerly paid subscriptions). Payment processing is out of scope for this release:
 * there is no checkout, renewal or cancellation. Every account gets the configured standard tier;
 * platform administrators may assign a different tier (e.g. more branches) to a user or clinic.
 */
@Injectable()
export class SubscriptionsService {
  constructor(private readonly prisma: PrismaService, private readonly entitlements: EntitlementsService, private readonly audit: AuditService) {}

  private current(where: { userId?: string; clinicId?: string }) {
    return this.prisma.subscription.findFirst({ where: { ...where, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] }, currentPeriodEnd: { gt: new Date() } }, select: { id: true, status: true, currentPeriodEnd: true, plan: { select: { code: true, name: true } } }, orderBy: { createdAt: 'desc' } });
  }

  async mine(user: AuthUser) {
    const [ent, tier, pets, storage] = await Promise.all([this.entitlements.owner(user.id), this.current({ userId: user.id }), this.prisma.pet.count({ where: { primaryOwnerId: user.id, status: 'ACTIVE' } }), this.entitlements.storageUsedBytes(user.id)]);
    return { entitlements: ent, assignedTier: tier, usage: { activePets: pets, storageBytes: storage } };
  }

  async clinic(ctx: ClinicContext) {
    const [ent, tier, branches, doctors] = await Promise.all([this.entitlements.clinic(ctx.clinicId), this.current({ clinicId: ctx.clinicId }), this.prisma.clinicBranch.count({ where: { clinicId: ctx.clinicId, isActive: true } }), this.prisma.doctor.count({ where: { clinicId: ctx.clinicId, isActive: true } })]);
    return { entitlements: ent, assignedTier: tier, usage: { branches, doctors } };
  }

  /** Admin: assign a tier to a user or clinic (no payment involved). Replaces any current assignment. */
  async assign(actor: AuthUser, dto: { planCode: string; userId?: string; clinicId?: string; months?: number }, meta: RequestMeta) {
    if (Boolean(dto.userId) === Boolean(dto.clinicId)) throw Errors.invalid('TARGET_REQUIRED', 'Assign the tier to exactly one user or clinic');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { code: dto.planCode } });
    if (!plan || !plan.isActive) throw Errors.notFound('Tier');
    if ((plan.audience === 'CLINIC') !== Boolean(dto.clinicId)) throw Errors.invalid('AUDIENCE_MISMATCH', plan.audience === 'CLINIC' ? 'This tier is for clinics' : 'This tier is for pet owners');
    if (dto.userId && !(await this.prisma.user.count({ where: { id: dto.userId, status: { not: 'DELETED' } } }))) throw Errors.notFound('User');
    if (dto.clinicId && !(await this.prisma.clinic.count({ where: { id: dto.clinicId } }))) throw Errors.notFound('Clinic');
    const end = new Date(Date.now() + (dto.months ?? 1200) * 30 * 86_400_000);
    const target = dto.clinicId ? { clinicId: dto.clinicId } : { userId: dto.userId };
    const sub = await this.prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({ where: { ...target, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      const s = await tx.subscription.create({ data: { planId: plan.id, ...target, status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: end, provider: 'admin' } });
      await tx.subscriptionEvent.create({ data: { subscriptionId: s.id, type: 'ASSIGNED_BY_ADMIN', actorId: actor.id } });
      return s;
    });
    await this.audit.log({ actorId: actor.id, action: 'admin.tier_assign', entityType: dto.clinicId ? 'clinic' : 'user', entityId: dto.clinicId ?? dto.userId, metadata: { planCode: plan.code, until: end }, meta });
    return sub;
  }

  /** Admin: remove an assigned tier (the account returns to the standard tier). */
  async revoke(actor: AuthUser, id: string, meta: RequestMeta) {
    const sub = await this.prisma.subscription.findUnique({ where: { id } });
    if (!sub) throw Errors.notFound('Assignment');
    await this.prisma.subscription.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    await this.audit.log({ actorId: actor.id, action: 'admin.tier_revoke', entityType: 'subscription', entityId: id, meta });
    return { revoked: true };
  }

  /** Maintenance: time-limited assignments lapse at the end of their period. */
  async expire() {
    const r = await this.prisma.subscription.updateMany({ where: { status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] }, currentPeriodEnd: { lt: new Date() } }, data: { status: 'EXPIRED' } });
    return r.count;
  }
}

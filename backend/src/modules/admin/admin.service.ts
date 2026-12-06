import { Injectable } from '@nestjs/common';
import { Prisma, RoleCode, UserStatus } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { Paginated, afterCursor, cursorPage, decodeCursor, nextCursorAfter, paginate, skipTake } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AuthCacheService } from '../permissions/auth-cache.service';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { PublicCacheService } from '../../infrastructure/redis/public-cache.service';
import { CATALOG_NS } from '../species/species.controller';
import { ALL_QUEUES } from '../../infrastructure/queues/queue-names';

const PLATFORM_ROLES: RoleCode[] = ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'CLINICAL_REVIEWER'];
type Page = { page: number; pageSize: number };

/** Platform administration (Part 19). Every mutating action is audit-logged (FR-ADM-01). */
@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly authCache: AuthCacheService, private readonly queues: QueueService, private readonly publicCache: PublicCacheService) {}

  /** Queue depth and the dead-letter set (failed jobs, bounded by FAILED_JOB_RETENTION) for operators (PERF-09, SEC-10). */
  async queueStats() {
    return Promise.all(ALL_QUEUES.map(async (name) => {
      const q = this.queues.queue(name);
      const counts = await q.getJobCounts('waiting', 'active', 'delayed', 'failed', 'paused', 'completed');
      const recentFailures = (await q.getFailed(0, 4)).map((j) => ({ id: j.id, name: j.name, attemptsMade: j.attemptsMade, failedAt: j.finishedOn ? new Date(j.finishedOn).toISOString() : null, reason: (j.failedReason ?? '').slice(0, 200) }));
      return { queue: name, counts, recentFailures };
    }));
  }

  // ───────────── analytics ─────────────
  async analytics(range: { from: Date; to: Date }) {
    const inRange = { gte: range.from, lte: range.to };
    const [users, newUsers, pets, clinics, verified, pendingVerification, appts, completed, cancelled, noShow, failedNotifications, openTickets, reportedReviews] = await Promise.all([
      this.prisma.user.count({ where: { status: { not: 'DELETED' } } }),
      this.prisma.user.count({ where: { createdAt: inRange } }),
      this.prisma.pet.count({ where: { status: 'ACTIVE', isDemo: false } }),
      this.prisma.clinic.count({ where: { closedAt: null } }),
      this.prisma.clinic.count({ where: { verificationStatus: 'VERIFIED', closedAt: null } }),
      this.prisma.clinic.count({ where: { verificationStatus: { in: ['PENDING', 'UNDER_REVIEW'] } } }),
      this.prisma.appointment.count({ where: { startAt: inRange, status: { not: 'DRAFT' } } }),
      this.prisma.appointment.count({ where: { startAt: inRange, status: 'COMPLETED' } }),
      this.prisma.appointment.count({ where: { startAt: inRange, status: { in: ['CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC'] } } }),
      this.prisma.appointment.count({ where: { startAt: inRange, status: 'NO_SHOW' } }),
      this.prisma.notificationDelivery.count({ where: { status: 'FAILED', createdAt: inRange } }),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.reviewReport.count({ where: { status: 'OPEN' } }),
    ]);
    const signups = await this.prisma.$queryRaw<{ day: Date; n: bigint }[]>`SELECT date_trunc('day', "createdAt") AS day, count(*) AS n FROM users WHERE "createdAt" BETWEEN ${range.from} AND ${range.to} GROUP BY 1 ORDER BY 1`;
    const apptsByDay = await this.prisma.$queryRaw<{ day: Date; n: bigint }[]>`SELECT date_trunc('day', "startAt") AS day, count(*) AS n FROM appointments WHERE status <> 'DRAFT' AND "startAt" BETWEEN ${range.from} AND ${range.to} GROUP BY 1 ORDER BY 1`;
    return {
      totals: { users, pets, clinics, verifiedClinics: verified, pendingVerification, openTickets, reportedReviews },
      period: { newUsers, appointments: appts, completed, cancelled, noShow, cancellationRate: appts ? cancelled / appts : 0, failedNotifications },
      series: { signups: signups.map((r) => ({ day: r.day, count: Number(r.n) })), appointments: apptsByDay.map((r) => ({ day: r.day, count: Number(r.n) })) },
    };
  }

  // ───────────── users ─────────────
  async users(q: Page & { q?: string; status?: UserStatus; role?: RoleCode }) {
    const where: Prisma.UserWhereInput = {
      status: q.status ?? { not: 'DELETED' },
      ...(q.q ? { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { profile: { OR: [{ firstName: { contains: q.q, mode: 'insensitive' } }, { lastName: { contains: q.q, mode: 'insensitive' } }] } }] } : {}),
      ...(q.role ? { roles: { some: { role: { code: q.role } } } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q), select: { id: true, email: true, status: true, emailVerifiedAt: true, createdAt: true, lastLoginAt: true, profile: { select: { firstName: true, lastName: true } }, roles: { select: { role: { select: { code: true } } } }, _count: { select: { ownedPets: true, clinicMemberships: true } } } }),
      this.prisma.user.count({ where }),
    ]);
    return paginate(rows.map(({ roles, _count, ...u }) => ({ ...u, platformRoles: roles.map((r) => r.role.code), pets: _count.ownedPets, clinicMemberships: _count.clinicMemberships })), total, q);
  }

  async user(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: { id: true, email: true, status: true, emailVerifiedAt: true, mfaEnabled: true, createdAt: true, lastLoginAt: true, profile: true, roles: { select: { role: { select: { code: true } } } }, clinicMemberships: { select: { roles: true, status: true, clinic: { select: { id: true, name: true } } } }, ownedPets: { select: { id: true, name: true, status: true, species: { select: { name: true } } } }, loginEvents: { orderBy: { createdAt: 'desc' }, take: 15, select: { success: true, method: true, ipAddress: true, reason: true, createdAt: true } } } });
    if (!u) throw Errors.notFound('User');
    const subscription = await this.prisma.subscription.findFirst({ where: { userId: id, status: 'ACTIVE' }, include: { plan: { select: { name: true } } } });
    return { ...u, platformRoles: u.roles.map((r) => r.role.code), subscription };
  }

  async setUserStatus(actor: AuthUser, id: string, status: 'ACTIVE' | 'SUSPENDED', reason: string, meta: RequestMeta) {
    if (id === actor.id) throw Errors.conflict('SELF_ACTION', 'You cannot change your own account status');
    const u = await this.prisma.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
    if (!u || u.status === 'DELETED') throw Errors.notFound('User');
    if (u.roles.some((r) => r.role.code === 'SUPER_ADMIN') && !actor.platformRoles.includes('SUPER_ADMIN')) throw Errors.forbidden('Only a super admin can suspend a super admin');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { status } }),
      ...(status === 'SUSPENDED' ? [this.prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'SUSPENDED' } })] : []),
    ]);
    await this.authCache.invalidateUser(id);
    await this.audit.log({ actorId: actor.id, action: status === 'SUSPENDED' ? 'admin.user_suspend' : 'admin.user_reactivate', entityType: 'user', entityId: id, before: { status: u.status }, after: { status }, metadata: { reason }, meta });
    return { id, status };
  }

  async setPlatformRole(actor: AuthUser, id: string, role: RoleCode, grant: boolean, meta: RequestMeta) {
    if (!PLATFORM_ROLES.includes(role)) throw Errors.invalid('INVALID_ROLE', 'Only platform roles can be managed here');
    if (role === 'SUPER_ADMIN' && !actor.platformRoles.includes('SUPER_ADMIN')) throw Errors.forbidden('Only a super admin can grant or revoke super admin');
    if (id === actor.id && !grant) throw Errors.conflict('SELF_ACTION', 'You cannot remove your own administrator role');
    const r = await this.prisma.role.findUniqueOrThrow({ where: { code: role } });
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.status === 'DELETED') throw Errors.notFound('User');
    if (grant) await this.prisma.userRole.upsert({ where: { userId_roleId: { userId: id, roleId: r.id } }, update: {}, create: { userId: id, roleId: r.id } });
    else {
      if (role === 'SUPER_ADMIN' && (await this.prisma.userRole.count({ where: { roleId: r.id } })) <= 1) throw Errors.conflict('LAST_SUPER_ADMIN', 'At least one super admin must remain');
      await this.prisma.userRole.deleteMany({ where: { userId: id, roleId: r.id } });
    }
    await this.authCache.invalidateUser(id);
    await this.audit.log({ actorId: actor.id, action: grant ? 'admin.role_grant' : 'admin.role_revoke', entityType: 'user', entityId: id, metadata: { role }, meta });
    return this.user(id);
  }

  // ───────────── catalogs ─────────────
  catalog(kind: CatalogKind, q: Page & { q?: string; speciesCode?: string }) {
    const search = q.q ? { contains: q.q, mode: 'insensitive' as const } : undefined;
    switch (kind) {
      case 'species': return this.prisma.species.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { breeds: true, pets: true } } } }).then((d) => paginate(d, d.length, { page: 1, pageSize: Math.max(1, d.length) }));
      case 'breeds': { const where = { name: search, species: q.speciesCode ? { code: q.speciesCode } : undefined }; return Promise.all([this.prisma.breed.findMany({ where, orderBy: { name: 'asc' }, ...skipTake(q), include: { species: { select: { code: true, name: true } } } }), this.prisma.breed.count({ where })]).then(([d, t]) => paginate(d, t, q)); }
      case 'vaccines': { const where = { name: search }; return Promise.all([this.prisma.vaccineCatalog.findMany({ where, orderBy: { name: 'asc' }, ...skipTake(q) }), this.prisma.vaccineCatalog.count({ where })]).then(([d, t]) => paginate(d, t, q)); }
      case 'medications': { const where = search ? { OR: [{ name: search }, { activeIngredient: search }] } : {}; return Promise.all([this.prisma.medicationCatalog.findMany({ where, orderBy: { name: 'asc' }, ...skipTake(q) }), this.prisma.medicationCatalog.count({ where })]).then(([d, t]) => paginate(d, t, q)); }
      case 'foods': { const where = search ? { OR: [{ name: search }, { brand: search }] } : {}; return Promise.all([this.prisma.foodCatalog.findMany({ where, orderBy: { name: 'asc' }, ...skipTake(q) }), this.prisma.foodCatalog.count({ where })]).then(([d, t]) => paginate(d, t, q)); }
    }
  }

  async upsertCatalog(actor: AuthUser, kind: CatalogKind, id: string | null, data: Record<string, unknown>, meta: RequestMeta) {
    const now = new Date();
    const src = data.source ? { source: data.source as string, sourceUpdatedAt: now } : {};
    let row: { id: string };
    try {
      switch (kind) {
        case 'species': {
          const d = { name: data.name as string, sortOrder: (data.sortOrder as number) ?? 0, isActive: (data.isActive as boolean) ?? true, ...src };
          row = id ? await this.prisma.species.update({ where: { id }, data: d }) : await this.prisma.species.create({ data: { ...d, code: String(data.code).toUpperCase() } });
          break;
        }
        case 'breeds': {
          const species = data.speciesCode ? await this.prisma.species.findUnique({ where: { code: data.speciesCode as string } }) : null;
          if (!id && !species) throw Errors.invalid('INVALID_SPECIES', 'Unknown species');
          const d = { name: data.name as string, isActive: (data.isActive as boolean) ?? true, ...src };
          row = id ? await this.prisma.breed.update({ where: { id }, data: d }) : await this.prisma.breed.create({ data: { ...d, speciesId: species!.id } });
          break;
        }
        case 'vaccines': {
          const d = { name: data.name as string, speciesCodes: (data.speciesCodes as string[]) ?? [], targetDiseases: (data.targetDiseases as string[]) ?? [], isActive: (data.isActive as boolean) ?? true, ...src };
          row = id ? await this.prisma.vaccineCatalog.update({ where: { id }, data: d }) : await this.prisma.vaccineCatalog.create({ data: d });
          break;
        }
        case 'medications': {
          const d = { name: data.name as string, activeIngredient: data.activeIngredient as string, form: (data.form as string) || null, strengths: (data.strengths as string[]) ?? [], species: (data.species as string[]) ?? [], isActive: (data.isActive as boolean) ?? true, ...src };
          row = id ? await this.prisma.medicationCatalog.update({ where: { id }, data: d }) : await this.prisma.medicationCatalog.create({ data: d });
          break;
        }
        case 'foods': {
          const d = { name: data.name as string, brand: (data.brand as string) || null, type: data.type as Prisma.FoodCatalogCreateInput['type'], isActive: (data.isActive as boolean) ?? true };
          row = id ? await this.prisma.foodCatalog.update({ where: { id }, data: d }) : await this.prisma.foodCatalog.create({ data: d });
          break;
        }
      }
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw Errors.conflict('DUPLICATE', 'An entry with this name already exists');
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw Errors.notFound('Catalog entry');
      throw e;
    }
    await this.publicCache.invalidate(CATALOG_NS);
    await this.audit.log({ actorId: actor.id, action: `admin.catalog_${id ? 'update' : 'create'}`, entityType: kind, entityId: row.id, after: data, meta });
    return row;
  }

  // ───────────── access tiers (no payments) ─────────────
  async plans() {
    const rows = await this.prisma.subscriptionPlan.findMany({ orderBy: [{ audience: 'asc' }, { sortOrder: 'asc' }], select: { id: true, code: true, name: true, audience: true, description: true, entitlements: true, features: true, isActive: true, _count: { select: { subscriptions: { where: { status: 'ACTIVE' } } } } } });
    return rows;
  }

  async updatePlan(actor: AuthUser, id: string, d: { name?: string; description?: string; features?: string[]; isActive?: boolean }, meta: RequestMeta) {
    const before = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Tier');
    const after = await this.prisma.subscriptionPlan.update({ where: { id }, data: { name: d.name, description: d.description, features: d.features, isActive: d.isActive } });
    await this.audit.log({ actorId: actor.id, action: 'admin.tier_update', entityType: 'subscription_plan', entityId: id, before: { name: before.name, isActive: before.isActive }, after: d, meta });
    return { id: after.id, code: after.code, name: after.name, description: after.description, features: after.features, isActive: after.isActive };
  }

  async subscriptions(q: Page & { status?: string }) {
    const where: Prisma.SubscriptionWhereInput = q.status ? { status: q.status as Prisma.SubscriptionWhereInput['status'] } : {};
    const [rows, total] = await Promise.all([this.prisma.subscription.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q), select: { id: true, status: true, currentPeriodEnd: true, createdAt: true, userId: true, clinicId: true, plan: { select: { name: true, code: true } } } }), this.prisma.subscription.count({ where })]);
    const [users, clinics] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => (r.userId ? [r.userId] : [])) } }, select: { id: true, email: true } }),
      this.prisma.clinic.findMany({ where: { id: { in: rows.flatMap((r) => (r.clinicId ? [r.clinicId] : [])) } }, select: { id: true, name: true } }),
    ]);
    return paginate(rows.map((r) => ({ ...r, subscriber: r.userId ? users.find((u) => u.id === r.userId)?.email ?? null : clinics.find((c) => c.id === r.clinicId)?.name ?? null })), total, q);
  }

  // ───────────── audit, settings, flags ─────────────
  async auditLogs(q: Page & { action?: string; entityType?: string; actorId?: string; entityId?: string; cursor?: string }) {
    const where: Prisma.AuditLogWhereInput = { action: q.action ? { startsWith: q.action } : undefined, entityType: q.entityType, actorId: q.actorId, entityId: q.entityId };
    const withActors = async <T extends { actorId: string | null }>(rows: T[]) => {
      const actors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, email: true } });
      return rows.map((r) => ({ ...r, actorEmail: actors.find((a) => a.id === r.actorId)?.email ?? null }));
    };
    if (q.cursor) {
      // Keyset mode (PERF-03): constant cost at any depth, served by the (createdAt desc, id desc) index.
      const rows = await this.prisma.auditLog.findMany({ where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.pageSize + 1 });
      const page = cursorPage(rows, q.pageSize);
      return new Paginated(await withActors(page.data), page.meta);
    }
    const [rows, total] = await Promise.all([this.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...skipTake(q) }), this.prisma.auditLog.count({ where })]);
    return paginate(await withActors(rows), total, q, { nextCursor: nextCursorAfter(rows, total, q) });
  }

  settings() { return this.prisma.systemSetting.findMany({ orderBy: { key: 'asc' } }); }

  async setSetting(actor: AuthUser, key: string, value: unknown, meta: RequestMeta) {
    const before = await this.prisma.systemSetting.findUnique({ where: { key } });
    const row = await this.prisma.systemSetting.upsert({ where: { key }, update: { value: value as Prisma.InputJsonValue }, create: { key, value: value as Prisma.InputJsonValue } });
    await this.publicCache.invalidate(CATALOG_NS);
    await this.audit.log({ actorId: actor.id, action: 'admin.setting_update', entityType: 'system_setting', entityId: key, before: before?.value, after: value, meta });
    return row;
  }

  flags() { return this.prisma.featureFlag.findMany({ orderBy: { key: 'asc' } }); }

  async setFlag(actor: AuthUser, key: string, enabled: boolean, meta: RequestMeta) {
    const before = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (!before) throw Errors.notFound('Feature flag');
    const row = await this.prisma.featureFlag.update({ where: { key }, data: { enabled } });
    await this.audit.log({ actorId: actor.id, action: 'admin.flag_update', entityType: 'feature_flag', entityId: key, before: { enabled: before.enabled }, after: { enabled }, meta });
    return row;
  }
}

export const CATALOG_KINDS = ['species', 'breeds', 'vaccines', 'medications', 'foods'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import Redis from 'ioredis';
import { PermissionCode, permissionsForRoles } from '../authz/permissions';
import type { AuthUser } from '../authz/auth-user';
import { CLINIC_PERMISSIONS, IS_PUBLIC, PLATFORM_PERMISSIONS, REQUIRE_STEP_UP, REQUIRE_VERIFIED_EMAIL } from '../decorators';
import { AppError, Errors } from '../errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AccessService } from '../../modules/permissions/access.service';
import { AuthCacheService } from '../../modules/permissions/auth-cache.service';
import { COOKIE } from '../../modules/auth/auth.cookies';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { stepUpKey } from '../authz/step-up';

interface AccessClaims {
  sub: string;
  sid: string;
}

export const adminMfaRequired = () => (process.env.ADMIN_MFA_REQUIRED ? process.env.ADMIN_MFA_REQUIRED === 'true' : process.env.NODE_ENV === 'production');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard: authentication (cookie or Bearer access token, session must be live),
 * platform RBAC, tenant (clinic) membership + permissions, and verified-email checks.
 * Every protected endpoint is enforced here on the backend (never frontend-only).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly config: ConfigService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly authCache: AuthCacheService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);

    const token = this.extractToken(req);
    if (token) {
      try {
        req.user = await this.authenticate(token);
      } catch (e) {
        if (!isPublic) throw e;
      }
    }
    if (isPublic) return true;
    if (!req.user) throw Errors.unauthorized();

    if (this.reflector.getAllAndOverride<boolean>(REQUIRE_VERIFIED_EMAIL, targets) && !req.user.emailVerified) {
      throw new AppError('EMAIL_NOT_VERIFIED', 'Please verify your email address to continue', 403);
    }

    const platformPerms = this.reflector.getAllAndOverride<PermissionCode[]>(PLATFORM_PERMISSIONS, targets);
    if (platformPerms?.length && !platformPerms.every((p) => req.user!.permissions.has(p))) throw Errors.forbidden();
    // Platform administration requires two-factor authentication (default on in production).
    if (platformPerms?.length && adminMfaRequired() && !req.user.mfaEnabled) {
      throw new AppError('ADMIN_MFA_REQUIRED', 'Enable two-factor authentication in Settings → Security to use platform administration', 403);
    }

    const clinicPerms = this.reflector.getAllAndOverride<PermissionCode[]>(CLINIC_PERMISSIONS, targets);
    if (clinicPerms) {
      const raw = (req.params?.clinicId as string | undefined) ?? req.headers['x-clinic-id'];
      const clinicId = typeof raw === 'string' ? raw : undefined;
      if (!clinicId || !UUID.test(clinicId)) throw new AppError('CLINIC_CONTEXT_REQUIRED', 'X-Clinic-Id header is required', 400);
      const clinic = await this.access.clinicContext(req.user.id, clinicId);
      if (!clinic) throw Errors.forbidden('You are not an active member of this clinic');
      if (clinicPerms.length && !clinicPerms.some((p) => clinic.permissions.has(p))) throw Errors.forbidden();
      req.clinic = clinic;
    }

    if (this.reflector.getAllAndOverride<boolean>(REQUIRE_STEP_UP, targets) && !(await this.redis.exists(stepUpKey(req.user.sessionId)))) {
      throw new AppError('STEP_UP_REQUIRED', 'Please confirm your password to continue with this action', 403);
    }
    return true;
  }

  private extractToken(req: Request): string | undefined {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return (req as Request & { cookies?: Record<string, string> }).cookies?.[COOKIE.access];
  }

  private async authenticate(token: string): Promise<AuthUser> {
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(token, { secret: this.config.getOrThrow('auth.accessSecret'), algorithms: ['HS256'], issuer: 'petcare-api', audience: 'petcare-web' });
    } catch {
      throw new AppError('TOKEN_INVALID', 'Session expired. Please sign in again.', 401);
    }
    // Session + user + roles, cached per session for a few seconds and invalidated on every access-reducing change
    // (revocation, suspension, role change, …: see AuthCacheService). The JWT `sub` scopes the cache entry, and the
    // loaded session must belong to it.
    const p = await this.authCache.cached(claims.sub, `s:${claims.sid}`, async () => {
      const session = await this.prisma.userSession.findUnique({
        where: { id: claims.sid },
        select: { revokedAt: true, expiresAt: true, userId: true, user: { select: { id: true, email: true, status: true, emailVerifiedAt: true, isDemo: true, mfaEnabled: true } } },
      });
      if (!session || session.revokedAt || session.userId !== claims.sub || session.user.status !== 'ACTIVE') return null;
      return {
        id: session.user.id, email: session.user.email, expiresAt: session.expiresAt.getTime(), emailVerified: Boolean(session.user.emailVerifiedAt),
        isDemo: session.user.isDemo, mfaEnabled: session.user.mfaEnabled, roles: await this.access.platformRoles(session.user.id),
      };
    });
    if (!p || p.expiresAt < Date.now()) throw new AppError('SESSION_REVOKED', 'Session ended. Please sign in again.', 401);
    return {
      id: p.id,
      email: p.email,
      sessionId: claims.sid,
      emailVerified: p.emailVerified,
      platformRoles: p.roles,
      permissions: permissionsForRoles(p.roles),
      isDemo: p.isDemo,
      mfaEnabled: p.mfaEnabled,
    };
  }
}

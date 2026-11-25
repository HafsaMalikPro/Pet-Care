import { Throttle } from '@nestjs/throttler';
import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { PermissionCode } from '../authz/permissions';
import type { AuthUser, ClinicContext } from '../authz/auth-user';

export const IS_PUBLIC = 'isPublic';
export const PLATFORM_PERMISSIONS = 'platformPermissions';
export const CLINIC_PERMISSIONS = 'clinicPermissions';
export const REQUIRE_VERIFIED_EMAIL = 'requireVerifiedEmail';
export const REQUIRE_STEP_UP = 'requireStepUp';

/** Route is reachable without authentication (user is still attached when a valid token is sent). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Requires ALL listed platform permissions (from user_roles). */
export const RequirePermissions = (...perms: PermissionCode[]) => SetMetadata(PLATFORM_PERMISSIONS, perms);
/**
 * Tenant-scoped route: requires X-Clinic-Id header (or :clinicId param), an ACTIVE membership,
 * and at least ONE of the listed clinic permissions.
 */
export const ClinicPermissions = (...perms: PermissionCode[]) => SetMetadata(CLINIC_PERMISSIONS, perms);
export const RequireVerifiedEmail = () => SetMetadata(REQUIRE_VERIFIED_EMAIL, true);
/** Sensitive action: the session must have re-authenticated (POST /auth/step-up) within the last 10 minutes. */
export const RequireStepUp = () => SetMetadata(REQUIRE_STEP_UP, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<Request>().user as AuthUser;
});

export const Clinic = createParamDecorator((_: unknown, ctx: ExecutionContext): ClinicContext => {
  return ctx.switchToHttp().getRequest<Request>().clinic as ClinicContext;
});

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}
export const ReqMeta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return { ip: req.ip, userAgent: req.headers['user-agent'], requestId: req.id === undefined ? undefined : String(req.id) };
});

/** Tighter rate limit for endpoints that send email, create invitations or accept uploads (abuse/spam vectors). */
export const SensitiveThrottle = () => Throttle({ default: { limit: process.env.NODE_ENV === 'test' ? 10_000 : Number(process.env.RATE_LIMIT_SENSITIVE_PER_MINUTE ?? 20), ttl: 60_000 } });

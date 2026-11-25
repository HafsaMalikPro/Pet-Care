import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { AppError, Errors } from '../../common/errors';
import type { RequestMeta } from '../../common/decorators';
import { permissionsForRoles } from '../../common/authz/permissions';
import { isValidTimeZone } from '../../common/utils/time';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { emailLayout, escapeHtml } from '../../infrastructure/email/email.service';
import { MailerService } from '../../infrastructure/email/mailer.service';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AccessService } from '../permissions/access.service';
import { ChangePasswordDto, LoginDto, RegisterDto, UpdateProfileDto } from './dto/auth.dto';
import { SessionClient, TokenService } from './token.service';
import { assertPasswordAcceptable } from './password-policy';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { STEP_UP_TTL_SECONDS, stepUpKey } from '../../common/authz/step-up';
import { SOCKET_TICKET_TTL_SECONDS, socketTicketKey } from '../../common/authz/socket-ticket';
import { decryptSecret, encryptSecret, newTotpSecret, verifyTotp } from './totp';

const SOCKET_TICKETS_PER_MINUTE = 60;
const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
const MAX_FAILED_LOGINS = 8;
const LOCKOUT_WINDOW_MIN = 15;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Pre-computed hash so unknown-email logins take the same time as wrong-password logins. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly mailer: MailerService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private get appUrl() {
    return this.config.get<string>('app.appUrl')!;
  }

  hash(password: string) {
    return argon2.hash(password, ARGON);
  }

  async register(dto: RegisterDto, meta: RequestMeta) {
    if (!dto.acceptTerms) throw Errors.invalid('TERMS_REQUIRED', 'You must accept the Terms of Service and Privacy Policy');
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) throw Errors.conflict('EMAIL_IN_USE', 'An account with this email already exists');
    await assertPasswordAcceptable(dto.password, { email: dto.email, firstName: dto.firstName, lastName: dto.lastName });
    const timezone = dto.timezone && isValidTimeZone(dto.timezone) ? dto.timezone : 'UTC';
    const passwordHash = await this.hash(dto.password);
    const ownerRole = await this.prisma.role.findUniqueOrThrow({ where: { code: 'PET_OWNER' } });
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          profile: { create: { firstName: dto.firstName, lastName: dto.lastName, timezone, unitSystem: dto.unitSystem ?? 'METRIC' } },
          roles: { create: { roleId: ownerRole.id } },
        },
      });
      await tx.household.create({
        data: { name: `${dto.firstName}'s household`, createdById: u.id, members: { create: { userId: u.id, role: 'PET_OWNER' } } },
      });
      return u;
    });
    await this.sendVerification(user.id, user.email, dto.firstName);
    await this.audit.log({ actorId: user.id, action: 'auth.register', entityType: 'user', entityId: user.id, meta });
    const tokens = await this.tokens.createSession(user.id, meta, true);
    await this.prisma.loginEvent.create({ data: { userId: user.id, email: user.email, success: true, method: 'register', ipAddress: meta.ip, userAgent: meta.userAgent } });
    return { tokens, me: await this.me(user.id) };
  }

  async login(dto: LoginDto, meta: RequestMeta, client: SessionClient = { type: 'WEB' }) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const recordFailure = (reason: string) =>
      this.prisma.loginEvent.create({ data: { userId: user?.id, email: dto.email, success: false, method: 'password', reason, ipAddress: meta.ip, userAgent: meta.userAgent } });

    if (user) {
      const recentFailures = await this.prisma.loginEvent.count({
        where: { userId: user.id, success: false, createdAt: { gt: new Date(Date.now() - LOCKOUT_WINDOW_MIN * 60_000) } },
      });
      if (recentFailures >= MAX_FAILED_LOGINS) {
        throw new AppError('ACCOUNT_TEMPORARILY_LOCKED', `Too many failed attempts. Try again in ${LOCKOUT_WINDOW_MIN} minutes or reset your password.`, 429);
      }
    }
    if (!user || !user.passwordHash || user.status !== 'ACTIVE') {
      this.dummyHash ??= this.hash('timing-equalizer-Password1');
      await argon2.verify(await this.dummyHash, dto.password).catch(() => false);
      await recordFailure(!user ? 'unknown_email' : user.status !== 'ACTIVE' ? 'inactive' : 'no_password');
      throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password', 401);
    }
    if (!(await argon2.verify(user.passwordHash, dto.password))) {
      await recordFailure('bad_password');
      throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password', 401);
    }
    if (user.mfaEnabled) {
      if (!dto.mfaCode) throw new AppError('MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app', 401);
      if (!verifyTotp(decryptSecret(user.mfaSecret!), dto.mfaCode)) {
        await recordFailure('bad_mfa');
        throw new AppError('MFA_INVALID', 'Invalid authentication code', 401);
      }
    }
    if (argon2.needsRehash(user.passwordHash, ARGON)) {
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await this.hash(dto.password) } });
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
      this.prisma.loginEvent.create({ data: { userId: user.id, email: user.email, success: true, method: user.mfaEnabled ? 'password+mfa' : 'password', ipAddress: meta.ip, userAgent: meta.userAgent } }),
    ]);
    const tokens = await this.tokens.createSession(user.id, meta, dto.remember ?? true, client);
    return { tokens, me: await this.me(user.id) };
  }

  /** Google OAuth: links by verified email or creates an account. */
  async loginWithGoogle(profile: { id: string; email: string; emailVerified: boolean; firstName: string; lastName: string }, meta: RequestMeta) {
    if (!profile.emailVerified) throw new AppError('OAUTH_EMAIL_UNVERIFIED', 'Your Google email address is not verified', 401);
    const email = profile.email.toLowerCase();
    let user = await this.prisma.user.findFirst({ where: { oauthAccounts: { some: { provider: 'google', providerAccountId: profile.id } } } });
    if (!user) {
      user = await this.prisma.user.findUnique({ where: { email } });
      if (user) {
        await this.prisma.oAuthAccount.create({ data: { userId: user.id, provider: 'google', providerAccountId: profile.id } });
        if (!user.emailVerifiedAt) await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
      } else {
        const ownerRole = await this.prisma.role.findUniqueOrThrow({ where: { code: 'PET_OWNER' } });
        user = await this.prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              email, emailVerifiedAt: new Date(),
              profile: { create: { firstName: profile.firstName || 'Pet', lastName: profile.lastName || 'Owner' } },
              roles: { create: { roleId: ownerRole.id } },
              oauthAccounts: { create: { provider: 'google', providerAccountId: profile.id } },
            },
          });
          await tx.household.create({ data: { name: `${profile.firstName || 'My'}'s household`, createdById: u.id, members: { create: { userId: u.id, role: 'PET_OWNER' } } } });
          return u;
        });
      }
    }
    if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_INACTIVE', 'This account is not active', 401);
    await this.prisma.loginEvent.create({ data: { userId: user.id, email, success: true, method: 'google', ipAddress: meta.ip, userAgent: meta.userAgent } });
    return this.tokens.createSession(user.id, meta, true);
  }

  async sendVerification(userId: string, email: string, firstName?: string) {
    const token = randomToken(32);
    const hours = this.config.get<number>('auth.emailVerificationTtlHours') ?? 48;
    await this.prisma.emailVerification.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + hours * 3_600_000) } });
    const url = `${this.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await this.mailer.send({
      to: email,
      subject: 'Verify your PetCare email address',
      text: `Hi${firstName ? ` ${firstName}` : ''},\n\nConfirm your email address to finish setting up PetCare:\n${url}\n\nThis link expires in ${hours} hours.`,
      html: emailLayout('Confirm your email address', `<p>Hi${firstName ? ` ${escapeHtml(firstName)}` : ''}, confirm your email address to finish setting up PetCare. This link expires in ${hours} hours.</p>`, { label: 'Verify email', url }),
    });
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } });
    if (user.emailVerifiedAt) return { alreadyVerified: true };
    const recent = await this.prisma.emailVerification.count({ where: { userId, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) throw new AppError('RATE_LIMITED', 'Please wait a minute before requesting another email', 429);
    await this.sendVerification(user.id, user.email, user.profile?.firstName);
    return { sent: true };
  }

  async verifyEmail(token: string) {
    const row = await this.prisma.emailVerification.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw Errors.badRequest('TOKEN_INVALID', 'This verification link is invalid or has expired');
    await this.prisma.$transaction([
      this.prisma.emailVerification.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
    return { verified: true };
  }

  /** Always succeeds (no account enumeration). */
  async forgotPassword(email: string, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({ where: { email }, include: { profile: true } });
    if (user && user.status === 'ACTIVE') {
      const recent = await this.prisma.passwordReset.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
      if (!recent) {
        const token = randomToken(32);
        const minutes = this.config.get<number>('auth.passwordResetTtlMinutes') ?? 60;
        await this.prisma.passwordReset.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + minutes * 60_000) } });
        const url = `${this.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
        await this.mailer.send({
          to: user.email,
          subject: 'Reset your PetCare password',
          text: `Someone requested a password reset for your PetCare account.\n${url}\nThis link expires in ${minutes} minutes. If this wasn't you, you can ignore this email.`,
          html: emailLayout('Reset your password', `<p>We received a request to reset your password. This link expires in ${minutes} minutes. If this wasn't you, ignore this email.</p>`, { label: 'Reset password', url }),
        });
        await this.audit.log({ actorId: user.id, action: 'auth.password_reset_requested', entityType: 'user', entityId: user.id, meta });
      }
    }
    return { sent: true };
  }

  async resetPassword(token: string, password: string, meta: RequestMeta) {
    const row = await this.prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw Errors.badRequest('TOKEN_INVALID', 'This reset link is invalid or has expired');
    const owner = await this.prisma.user.findUniqueOrThrow({ where: { id: row.userId }, include: { profile: true } });
    await assertPasswordAcceptable(password, { email: owner.email, firstName: owner.profile?.firstName, lastName: owner.profile?.lastName });
    await this.prisma.$transaction([
      this.prisma.passwordReset.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await this.hash(password) } }),
    ]);
    await this.tokens.revokeAllSessions(row.userId, 'PASSWORD_RESET');
    await this.audit.log({ actorId: row.userId, action: 'auth.password_reset', entityType: 'user', entityId: row.userId, meta });
    return { reset: true };
  }

  async changePassword(userId: string, sessionId: string, dto: ChangePasswordDto, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.passwordHash || !(await argon2.verify(user.passwordHash, dto.currentPassword))) {
      throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect', 401);
    }
    const profile = await this.prisma.userProfile.findUnique({ where: { userId } });
    await assertPasswordAcceptable(dto.newPassword, { email: user.email, firstName: profile?.firstName, lastName: profile?.lastName });
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.hash(dto.newPassword) } });
    const revoked = await this.tokens.revokeAllSessions(userId, 'PASSWORD_CHANGED', sessionId);
    await this.audit.log({ actorId: userId, action: 'auth.password_changed', entityType: 'user', entityId: userId, metadata: { otherSessionsRevoked: revoked }, meta });
    return { changed: true, otherSessionsRevoked: revoked };
  }

  /** Re-authentication for sensitive actions; marks the current session for 10 minutes. */
  async stepUp(userId: string, sessionId: string, dto: { password?: string; mfaCode?: string }, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    let ok = false;
    if (user.passwordHash && dto.password) ok = await argon2.verify(user.passwordHash, dto.password);
    if (user.mfaEnabled) ok = (ok || !user.passwordHash) && Boolean(dto.mfaCode) && verifyTotp(decryptSecret(user.mfaSecret!), dto.mfaCode!);
    if (!user.passwordHash && !user.mfaEnabled) throw new AppError('STEP_UP_UNAVAILABLE', 'Set a password or enable two-factor authentication in Settings to perform this action', 403);
    if (!ok) {
      await this.prisma.loginEvent.create({ data: { userId, email: user.email, success: false, method: 'step_up', reason: user.mfaEnabled && !dto.mfaCode ? 'mfa_required' : 'bad_credentials', ipAddress: meta.ip, userAgent: meta.userAgent } });
      throw new AppError(user.mfaEnabled && !dto.mfaCode ? 'MFA_REQUIRED' : 'INVALID_CREDENTIALS', user.mfaEnabled && !dto.mfaCode ? 'Enter the 6-digit code from your authenticator app' : 'Incorrect password or code', 401);
    }
    await this.redis.set(stepUpKey(sessionId), '1', 'EX', STEP_UP_TTL_SECONDS);
    await this.audit.log({ actorId: userId, action: 'auth.step_up', entityType: 'user', entityId: userId, meta });
    return { expiresAt: new Date(Date.now() + STEP_UP_TTL_SECONDS * 1000).toISOString(), mfaRequired: user.mfaEnabled };
  }

  /**
   * Issues a socket ticket for the current session. The API (api.<domain>) and web app (app.<domain>) are
   * different hosts, so the WebSocket handshake authenticates with this short-lived, single-use ticket
   * rather than relying on cookies reaching the socket host. Only the ticket hash is stored in Redis.
   */
  /**
   * Socket tickets are limited per session (not per IP): staff behind one clinic NAT each get their own budget,
   * while a single session cannot mint tickets in bulk. Every page load or reconnect needs one, so the limit is
   * generous. The counter is created with its TTL atomically (SET NX EX), and INCR keeps that TTL.
   */
  async socketTicket(userId: string, sessionId: string) {
    const rateKey = `wsticket-rate:${sessionId}`;
    await this.redis.set(rateKey, '0', 'EX', 60, 'NX');
    if ((await this.redis.incr(rateKey)) > SOCKET_TICKETS_PER_MINUTE) throw new AppError('RATE_LIMITED', 'Too many requests. Please wait a minute and try again.', 429);
    const ticket = randomToken(32);
    await this.redis.set(socketTicketKey(sha256(ticket)), JSON.stringify({ userId, sessionId }), 'EX', SOCKET_TICKET_TTL_SECONDS);
    return { ticket, expiresIn: SOCKET_TICKET_TTL_SECONDS };
  }

  async stepUpStatus(sessionId: string) {
    const ttl = await this.redis.ttl(stepUpKey(sessionId));
    return { active: ttl > 0, expiresAt: ttl > 0 ? new Date(Date.now() + ttl * 1000).toISOString() : null };
  }

  async mfaSetup(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaEnabled) throw Errors.conflict('MFA_ALREADY_ENABLED', 'Two-factor authentication is already enabled');
    const secret = newTotpSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { mfaSecret: encryptSecret(secret) } });
    const label = encodeURIComponent(`PetCare:${user.email}`);
    return { secret, otpauthUrl: `otpauth://totp/${label}?secret=${secret}&issuer=PetCare&algorithm=SHA1&digits=6&period=30` };
  }

  async mfaEnable(userId: string, code: string, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecret || !verifyTotp(decryptSecret(user.mfaSecret), code)) throw new AppError('MFA_INVALID', 'Invalid authentication code', 400);
    await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    await this.audit.log({ actorId: userId, action: 'auth.mfa_enabled', entityType: 'user', entityId: userId, meta });
    return { enabled: true };
  }

  async mfaDisable(userId: string, code: string, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaEnabled || !user.mfaSecret || !verifyTotp(decryptSecret(user.mfaSecret), code)) throw new AppError('MFA_INVALID', 'Invalid authentication code', 400);
    await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecret: null } });
    await this.audit.log({ actorId: userId, action: 'auth.mfa_disabled', entityType: 'user', entityId: userId, meta });
    return { enabled: false };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    if (dto.timezone && !isValidTimeZone(dto.timezone)) throw Errors.invalid('INVALID_TIMEZONE', 'Unknown timezone');
    await this.prisma.userProfile.update({ where: { userId }, data: dto });
    return this.me(userId);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        profile: true,
        oauthAccounts: { select: { provider: true } },
        clinicMemberships: {
          where: { status: 'ACTIVE', clinic: { closedAt: null } },
          include: { clinic: { select: { id: true, name: true, slug: true, verificationStatus: true, logoKey: true, currency: true } }, doctor: { select: { id: true } } },
        },
        householdMembers: { where: { status: 'ACTIVE' }, include: { household: { select: { id: true, name: true } } } },
      },
    });
    const roles = await this.access.platformRoles(userId);
    return {
      id: user.id,
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt),
      mfaEnabled: user.mfaEnabled,
      hasPassword: Boolean(user.passwordHash),
      oauthProviders: user.oauthAccounts.map((o) => o.provider),
      isDemo: user.isDemo,
      createdAt: user.createdAt,
      profile: user.profile,
      platformRoles: roles,
      permissions: [...permissionsForRoles(roles)],
      clinics: user.clinicMemberships.map((m) => ({
        clinicId: m.clinic.id,
        name: m.clinic.name,
        slug: m.clinic.slug,
        currency: m.clinic.currency,
        verificationStatus: m.clinic.verificationStatus,
        roles: m.roles,
        branchId: m.branchId,
        doctorId: m.doctor?.id ?? null,
        permissions: [...permissionsForRoles(m.roles)],
      })),
      households: user.householdMembers.map((h) => ({ householdId: h.household.id, name: h.household.name, role: h.role })),
    };
  }

  async sessions(userId: string, currentSessionId: string) {
    const rows = await this.prisma.userSession.findMany({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } });
    return rows.map((s) => ({ id: s.id, clientType: s.clientType, deviceName: s.deviceName, userAgent: s.userAgent, ipAddress: s.ipAddress, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.id === currentSessionId }));
  }

  async revokeSession(userId: string, sessionId: string) {
    const s = await this.prisma.userSession.findFirst({ where: { id: sessionId, userId } });
    if (!s) throw Errors.notFound('Session');
    await this.tokens.revokeSession(sessionId, 'USER_REVOKED');
    return { revoked: true };
  }

  loginHistory(userId: string) {
    return this.prisma.loginEvent.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, success: true, method: true, reason: true, ipAddress: true, userAgent: true, createdAt: true } });
  }

  /**
   * Account deletion (GAP-14 decision): personal data is anonymized and sessions revoked.
   * Pets are archived, not deleted; clinic-authored clinical records are retained by the clinic
   * (legal retention) but no longer linked to identifiable owner data.
   */
  async deleteAccount(userId: string, password: string | undefined, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && (!password || !(await argon2.verify(user.passwordHash, password)))) {
      throw new AppError('INVALID_CREDENTIALS', 'Password is incorrect', 401);
    }
    const ownsClinic = await this.prisma.clinicMember.count({ where: { userId, status: 'ACTIVE', roles: { has: 'CLINIC_ADMIN' } } });
    if (ownsClinic) {
      const clinicIds = (await this.prisma.clinicMember.findMany({ where: { userId, roles: { has: 'CLINIC_ADMIN' }, status: 'ACTIVE' }, select: { clinicId: true } })).map((c) => c.clinicId);
      for (const clinicId of clinicIds) {
        const otherAdmins = await this.prisma.clinicMember.count({ where: { clinicId, status: 'ACTIVE', roles: { has: 'CLINIC_ADMIN' }, userId: { not: userId } } });
        if (!otherAdmins) throw Errors.conflict('LAST_CLINIC_ADMIN', 'Transfer clinic administration to another staff member before deleting your account');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.pet.updateMany({ where: { primaryOwnerId: userId, status: 'ACTIVE' }, data: { status: 'ARCHIVED', archivedAt: new Date() } });
      await tx.petAccessPermission.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.householdMember.updateMany({ where: { userId }, data: { status: 'DISABLED' } });
      await tx.clinicMember.updateMany({ where: { userId }, data: { status: 'DISABLED' } });
      await tx.oAuthAccount.deleteMany({ where: { userId } });
      await tx.pushSubscription.deleteMany({ where: { userId } });
      await tx.userProfile.update({ where: { userId }, data: { firstName: 'Deleted', lastName: 'User', phone: null, avatarKey: null } });
      await tx.user.update({
        where: { id: userId },
        data: { status: 'DELETED', deletedAt: new Date(), email: `deleted+${userId}@deleted.petcare.invalid`, passwordHash: null, mfaEnabled: false, mfaSecret: null },
      });
    });
    await this.tokens.revokeAllSessions(userId, 'ACCOUNT_DELETED');
    await this.audit.log({ actorId: userId, action: 'auth.account_deleted', entityType: 'user', entityId: userId, meta });
    return { deleted: true };
  }
}

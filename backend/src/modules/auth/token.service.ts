import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AppError } from '../../common/errors';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AuthCacheService } from '../permissions/auth-cache.service';

export interface IssuedTokens {
  accessToken: string;
  accessTtlSeconds: number;
  refreshToken: string;
  refreshExpires: Date;
  sessionId: string;
}

/**
 * Persistent sessions with refresh-token rotation and reuse detection (Part 27):
 * every refresh consumes the presented token and issues a new one in the same session.
 * Presenting an already-used token revokes the whole session (token theft signal).
 */
export interface SessionClient { type: 'WEB' | 'NATIVE'; deviceName?: string }

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly authCache: AuthCacheService,
  ) {}

  private get accessTtl() {
    return this.config.get<number>('auth.accessTtlSeconds') ?? 900;
  }

  private refreshExpiry(remember: boolean) {
    const days = remember ? (this.config.get<number>('auth.refreshTtlDays') ?? 30) : 1;
    return new Date(Date.now() + days * 86_400_000);
  }

  async createSession(userId: string, meta: { ip?: string; userAgent?: string }, remember = true, client: SessionClient = { type: 'WEB' }): Promise<IssuedTokens> {
    const expiresAt = this.refreshExpiry(remember);
    const session = await this.prisma.userSession.create({
      data: { userId, ipAddress: meta.ip, userAgent: meta.userAgent?.slice(0, 500), expiresAt, clientType: client.type, deviceName: client.deviceName?.slice(0, 80) },
    });
    return this.issue(userId, session.id, expiresAt);
  }

  private async issue(userId: string, sessionId: string, refreshExpires: Date): Promise<IssuedTokens> {
    const refreshToken = randomToken(48);
    await this.prisma.refreshToken.create({ data: { sessionId, tokenHash: sha256(refreshToken), expiresAt: refreshExpires } });
    const accessToken = await this.jwt.signAsync({ sub: userId, sid: sessionId }, { secret: this.config.getOrThrow('auth.accessSecret'), expiresIn: this.accessTtl, algorithm: 'HS256', issuer: 'petcare-api', audience: 'petcare-web' });
    return { accessToken, accessTtlSeconds: this.accessTtl, refreshToken, refreshExpires, sessionId };
  }

  /**
   * `channel` is how the token was presented: WEB tokens only via the httpOnly cookie, NATIVE tokens only in the
   * request body. A token presented through the wrong channel indicates theft, so its session is revoked.
   */
  async rotate(presented: string, meta: { ip?: string; userAgent?: string }, channel: SessionClient['type'] = 'WEB'): Promise<IssuedTokens & { userId: string }> {
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(presented) }, include: { session: true } });
    if (!token) throw new AppError('REFRESH_INVALID', 'Session expired. Please sign in again.', 401);
    const { session } = token;
    if (session.clientType !== channel) {
      await this.revokeSession(session.id, 'REFRESH_CHANNEL_MISMATCH');
      await this.audit.log({ actorId: session.userId, action: 'auth.refresh_channel_mismatch', entityType: 'user_session', entityId: session.id, metadata: { expected: session.clientType, presented: channel }, meta });
      throw new AppError('REFRESH_INVALID', 'Session expired. Please sign in again.', 401);
    }
    if (token.usedAt || token.revokedAt) return this.reuseDetected(session.id, session.userId, meta);
    if (session.revokedAt || token.expiresAt < new Date() || session.expiresAt < new Date()) {
      throw new AppError('REFRESH_INVALID', 'Session expired. Please sign in again.', 401);
    }
    // Atomic consumption: of two concurrent requests with the same token only one wins; the other is reuse.
    // Browsers avoid this legitimately by serializing refreshes across tabs (frontend lib/api.ts, SEC-02); reuse
    // detection itself stays strict.
    const consumed = await this.prisma.refreshToken.updateMany({ where: { id: token.id, usedAt: null }, data: { usedAt: new Date() } });
    if (consumed.count === 0) return this.reuseDetected(session.id, session.userId, meta);
    await this.prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date(), ipAddress: meta.ip ?? session.ipAddress } });
    const issued = await this.issue(session.userId, session.id, session.expiresAt);
    return { ...issued, userId: session.userId };
  }

  private async reuseDetected(sessionId: string, userId: string, meta: { ip?: string; userAgent?: string }): Promise<never> {
    await this.revokeSession(sessionId, 'REFRESH_TOKEN_REUSE');
    await this.audit.log({ actorId: userId, action: 'auth.refresh_reuse_detected', entityType: 'user_session', entityId: sessionId, meta });
    throw new AppError('REFRESH_REUSED', 'Session ended for your security. Please sign in again.', 401);
  }

  /** Native sign-out: revoke the session owning this refresh token. Silent for unknown tokens (no oracle). */
  async revokeByRefreshToken(presented: string) {
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(presented) }, select: { sessionId: true, session: { select: { clientType: true } } } });
    if (token && token.session.clientType === 'NATIVE') await this.revokeSession(token.sessionId, 'LOGOUT');
  }

  async revokeSession(sessionId: string, reason: string) {
    const owner = await this.prisma.userSession.findUnique({ where: { id: sessionId }, select: { userId: true } });
    await this.prisma.$transaction([
      this.prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } }),
      this.prisma.refreshToken.updateMany({ where: { sessionId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.authCache.invalidateUser(owner?.userId);
  }

  async revokeAllSessions(userId: string, reason: string, exceptSessionId?: string) {
    const sessions = await this.prisma.userSession.findMany({ where: { userId, revokedAt: null, id: exceptSessionId ? { not: exceptSessionId } : undefined }, select: { id: true } });
    if (sessions.length) {
      const ids = sessions.map((s) => s.id);
      await this.prisma.$transaction([
        this.prisma.userSession.updateMany({ where: { id: { in: ids }, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } }),
        this.prisma.refreshToken.updateMany({ where: { sessionId: { in: ids }, revokedAt: null }, data: { revokedAt: new Date() } }),
      ]);
    }
    await this.authCache.invalidateUser(userId);
    return sessions.length;
  }
}

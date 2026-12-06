import { Inject, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import Redis from 'ioredis';
import type { Server, Socket } from 'socket.io';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { NOTIFY_CHANNEL } from './notification.service';
import { socketTicketKey } from '../../common/authz/socket-ticket';
import { sha256 } from '../../common/utils/crypto';

export const REALTIME_CHANNEL = 'pc:realtime';

function cookieValue(header: string | undefined, name: string) {
  return header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
}

/**
 * Socket.IO real-time channel: live notifications, appointment/calendar updates and messages.
 * Events published by any process (API or worker) on Redis are fanned out to user and clinic rooms.
 */
const allowedOrigins = () => (process.env.CORS_ORIGINS ?? process.env.APP_URL ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean);
/**
 * Handshake origin check (SEC-11). Socket.IO's `cors` option only shapes browser CORS for the polling transport;
 * WebSocket upgrades are not subject to CORS, so a page on another (or sibling) origin could otherwise open a socket.
 * Browsers always send Origin; native clients send none and must still present a ticket or token.
 */
export function originAllowed(origin: string | undefined): boolean {
  return !origin || allowedOrigins().includes(origin);
}
/** Concurrent sockets per user on one instance (tabs and devices); beyond this, new connections are refused. */
export const MAX_SOCKETS_PER_USER = Number(process.env.REALTIME_MAX_SOCKETS_PER_USER ?? 20);
/** Cookie authentication for sockets: development convenience only. Production uses tickets (or tokens) only. */
const cookieAuthAllowed = () => (process.env.REALTIME_COOKIE_AUTH ? process.env.REALTIME_COOKIE_AUTH === 'true' : process.env.NODE_ENV !== 'production');

@WebSocketGateway({ path: '/socket.io', cors: { origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, originAllowed(origin)), credentials: true }, allowRequest: (req, cb) => cb(null, originAllowed(req.headers.origin)) })
export class RealtimeGateway implements OnGatewayConnection, OnModuleInit, OnModuleDestroy {
  @WebSocketServer() server: Server;
  private readonly logger = new Logger(RealtimeGateway.name);
  private sub?: Redis;
  private timer?: NodeJS.Timeout;

  constructor(private readonly jwt: JwtService, private readonly config: ConfigService, private readonly prisma: PrismaService, @Inject(REDIS) private readonly redis: Redis) {}

  onModuleInit() {
    const every = Number(process.env.REALTIME_REVALIDATE_MS ?? 60_000);
    if (every > 0) this.timer = setInterval(() => void this.revalidate().catch((e) => this.logger.warn(`Socket revalidation failed: ${(e as Error).message}`)), every).unref();
    this.sub = this.redis.duplicate();
    void this.sub.subscribe(NOTIFY_CHANNEL, REALTIME_CHANNEL);
    this.sub.on('message', (channel, raw) => {
      try {
        const msg = JSON.parse(raw) as { userId?: string; clinicId?: string; event?: string; notification?: unknown; data?: unknown };
        if (channel === NOTIFY_CHANNEL && msg.userId) this.server?.to(`user:${msg.userId}`).emit('notification', msg.notification);
        if (channel === REALTIME_CHANNEL && msg.event) {
          if (msg.userId) this.server?.to(`user:${msg.userId}`).emit(msg.event, msg.data);
          if (msg.clinicId) this.server?.to(`clinic:${msg.clinicId}`).emit(msg.event, msg.data);
        }
      } catch (e) {
        this.logger.warn(`Bad realtime message: ${(e as Error).message}`);
      }
    });
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.sub?.quit().catch(() => undefined);
  }

  async handleConnection(client: Socket) {
    try {
      const claims = await this.identify(client);
      const session = await this.prisma.userSession.findUnique({ where: { id: claims.sid }, select: { revokedAt: true, expiresAt: true, userId: true, user: { select: { status: true } } } });
      if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== claims.sub || session.user.status !== 'ACTIVE') throw new Error('revoked');
      const existing = await this.server.in(`user:${claims.sub}`).local.fetchSockets();
      if (existing.length >= MAX_SOCKETS_PER_USER) throw new Error('too many connections');
      client.data = { userId: claims.sub, sessionId: claims.sid };
      await client.join(`user:${claims.sub}`);
      const memberships = await this.prisma.clinicMember.findMany({ where: { userId: claims.sub, status: 'ACTIVE', clinic: { closedAt: null } }, select: { clinicId: true } });
      for (const m of memberships) await client.join(`clinic:${m.clinicId}`);
    } catch {
      client.disconnect(true);
    }
  }

  /**
   * Credentials, in order: a single-use socket ticket (cross-subdomain and native clients), an access token in
   * the handshake auth payload, or the access cookie when it reaches the API host.
   */
  private async identify(client: Socket): Promise<{ sub: string; sid: string }> {
    const ticket = client.handshake.auth?.ticket;
    if (typeof ticket === 'string' && ticket.length >= 20 && ticket.length <= 200) {
      const raw = await this.redis.getdel(socketTicketKey(sha256(ticket)));
      if (!raw) throw new Error('invalid ticket');
      const t = JSON.parse(raw) as { userId: string; sessionId: string };
      return { sub: t.userId, sid: t.sessionId };
    }
    const token = (client.handshake.auth?.token as string | undefined) ?? (cookieAuthAllowed() ? cookieValue(client.handshake.headers.cookie, 'pc_at') : undefined);
    if (!token) throw new Error('no credentials');
    return this.jwt.verifyAsync<{ sub: string; sid: string }>(token, { secret: this.config.getOrThrow('auth.accessSecret'), algorithms: ['HS256'], issuer: 'petcare-api', audience: 'petcare-web' });
  }

  /**
   * Sockets outlive the access token that opened them, so access is re-checked periodically:
   * revoked/expired sessions and suspended users are disconnected, and clinic rooms are left
   * as soon as a membership ends. Bounded delay: REALTIME_REVALIDATE_MS (default 60 s).
   */
  async revalidate() {
    if (!this.server) return 0;
    const sockets = await this.server.local.fetchSockets();
    const tracked = sockets.filter((s) => s.data?.sessionId);
    if (!tracked.length) return 0;
    const sessionIds = [...new Set(tracked.map((s) => s.data.sessionId as string))];
    const userIds = [...new Set(tracked.map((s) => s.data.userId as string))];
    // Batched lookups (PERF-12): bounded IN lists however many sockets this instance holds.
    const chunks = <T>(xs: T[], n = 1000) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
    const sessions = (await Promise.all(chunks(sessionIds).map((ids) => this.prisma.userSession.findMany({ where: { id: { in: ids } }, select: { id: true, revokedAt: true, expiresAt: true, user: { select: { status: true } } } })))).flat();
    const memberships = (await Promise.all(chunks(userIds).map((ids) => this.prisma.clinicMember.findMany({ where: { userId: { in: ids }, status: 'ACTIVE', clinic: { closedAt: null } }, select: { userId: true, clinicId: true } })))).flat();
    const live = new Set(sessions.filter((x) => !x.revokedAt && x.expiresAt > new Date() && x.user.status === 'ACTIVE').map((x) => x.id));
    let dropped = 0;
    for (const sock of tracked) {
      if (!live.has(sock.data.sessionId)) { sock.disconnect(true); dropped++; continue; }
      const allowed = new Set(memberships.filter((m) => m.userId === sock.data.userId).map((m) => `clinic:${m.clinicId}`));
      for (const room of sock.rooms) if (room.startsWith('clinic:') && !allowed.has(room)) sock.leave(room);
    }
    return dropped;
  }
}

/** Publish a real-time event from any process. */
export async function publishRealtime(redis: Redis, msg: { event: string; userId?: string; clinicId?: string; data?: unknown }) {
  await redis.publish(REALTIME_CHANNEL, JSON.stringify(msg)).catch(() => undefined);
}

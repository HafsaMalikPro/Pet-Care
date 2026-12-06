import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../../infrastructure/redis/redis.module';

/**
 * Short-lived cache of authorization facts (session validity, platform roles, clinic membership) so the global
 * guard does not need 2–3 database round trips on every request (PERF-01).
 *
 * Correctness rules:
 * - Every entry is stamped with the user's **authorization version** (`auth:v:<userId>`). Any change that can
 *   reduce access (session revoked, password reset, suspension, role or clinic-membership change, MFA or email
 *   verification change, account deletion) calls `invalidateUser`, which increments the version, so all cached
 *   entries for that user are ignored immediately (one Redis round trip, MGET, per lookup).
 * - Entries also expire after `AUTH_CACHE_TTL_SECONDS` (default 30 s, max 60 s) as a backstop.
 * - If Redis is unavailable the loader runs against the database: the cache can make requests slower, never less safe.
 * - Only authorization metadata is cached. Never medical or other user content.
 */
@Injectable()
export class AuthCacheService {
  private readonly logger = new Logger(AuthCacheService.name);
  readonly ttlSeconds = Math.min(60, Math.max(0, Number(process.env.AUTH_CACHE_TTL_SECONDS ?? 30)));

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  static versionKey(userId: string) {
    return `auth:v:${userId}`;
  }

  private entryKey(userId: string, subKey: string) {
    return `auth:e:${userId}:${subKey}`;
  }

  async cached<T>(userId: string, subKey: string, load: () => Promise<T>): Promise<T> {
    if (this.ttlSeconds === 0) return load();
    const key = this.entryKey(userId, subKey);
    let version = '0';
    try {
      const [v, raw] = await this.redis.mget(AuthCacheService.versionKey(userId), key);
      version = v ?? '0';
      if (raw) {
        const entry = JSON.parse(raw) as { v: string; d: T };
        if (entry.v === version) return entry.d;
      }
    } catch (e) {
      this.logger.warn(`Auth cache read failed, using the database: ${(e as Error).message}`);
      return load();
    }
    const data = await load();
    // Stamped with the version read *before* loading: if an invalidation happened meanwhile, the entry is stale on arrival.
    await this.redis.set(key, JSON.stringify({ v: version, d: data }), 'EX', this.ttlSeconds).catch(() => undefined);
    return data;
  }

  /** Invalidate everything cached for these users. Call after any change that can reduce their access. */
  async invalidateUser(...userIds: (string | null | undefined)[]) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return;
    try {
      const pipe = this.redis.multi();
      // The version key outlives entries (which expire after at most 60 s), so a bump is never lost to expiry.
      for (const id of ids) pipe.incr(AuthCacheService.versionKey(id)).expire(AuthCacheService.versionKey(id), 86_400);
      await pipe.exec();
    } catch (e) {
      // Entries still expire within ttlSeconds; log loudly because revocation is delayed until then.
      this.logger.error(`Auth cache invalidation failed for ${ids.length} user(s): ${(e as Error).message}`);
    }
  }
}

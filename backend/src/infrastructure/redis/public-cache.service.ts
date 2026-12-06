import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from './redis.constants';

/**
 * Cache for **public, non-personal** read-heavy data only (PERF-08): species/breed/vaccine/food/medication catalogs,
 * published content, reference settings, the "next available" hint on clinic listings. Never use it for anything
 * that depends on who is asking (user, clinic, pet, medical or authorization data).
 *
 * - Namespaces: `wrapNs(ns, …)` stamps entries with the namespace version; `invalidate(ns)` bumps it so every entry
 *   in the namespace is stale at once (admin catalog/content edits call this).
 * - Stampede protection: concurrent misses in one process share one load; across instances, one instance takes a
 *   short Redis lock and rebuilds while the others wait briefly for its result (then load themselves if it is slow).
 * - Fail-open: if Redis is unavailable the loader runs directly.
 */
@Injectable()
export class PublicCacheService {
  private readonly logger = new Logger(PublicCacheService.name);
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly disabled = process.env.PUBLIC_CACHE === 'off';

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async wrapNs<T>(ns: string, key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    let version = '0';
    try {
      version = (await this.redis.get(`pc:ns:${ns}`)) ?? '0';
    } catch {
      return load();
    }
    return this.wrap(`${ns}:v${version}:${key}`, ttlSeconds, load);
  }

  async wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    if (this.disabled) return load();
    const k = `pc:${key}`;
    const existing = this.inflight.get(k) as Promise<T> | undefined;
    if (existing) return existing;
    const p = this.fetch(k, ttlSeconds, load).finally(() => this.inflight.delete(k));
    this.inflight.set(k, p);
    return p;
  }

  private async fetch<T>(k: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    try {
      const hit = await this.redis.get(k);
      if (hit !== null) return JSON.parse(hit) as T;
      const locked = await this.redis.set(`${k}:lock`, '1', 'PX', 5_000, 'NX');
      if (!locked) {
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 50));
          const v = await this.redis.get(k);
          if (v !== null) return JSON.parse(v) as T;
        }
      }
    } catch (e) {
      this.logger.warn(`Public cache read failed: ${(e as Error).message}`);
      return load();
    }
    const value = await load();
    await this.redis.multi().set(k, JSON.stringify(value), 'EX', ttlSeconds).del(`${k}:lock`).exec().catch(() => undefined);
    return value;
  }

  async invalidate(...namespaces: string[]) {
    try {
      const m = this.redis.multi();
      for (const ns of namespaces) m.incr(`pc:ns:${ns}`);
      await m.exec();
    } catch (e) {
      this.logger.error(`Public cache invalidation failed (${namespaces.join(', ')}): ${(e as Error).message}`);
    }
  }
}

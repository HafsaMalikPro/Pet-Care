import type { ThrottlerOptions } from '@nestjs/throttler';
import type { Request } from 'express';

const test = () => process.env.NODE_ENV === 'test';
const perMinute = (env: string | undefined, fallback: number) => (test() ? 10_000 : Number(env ?? fallback));

/**
 * Rate-limit keys (SEC-12). `default` counts per user for authenticated requests (staff behind one clinic NAT each get
 * their own budget; one token spread over many IPs is still limited) and per client IP otherwise. Route-level
 * `@Throttle({ default: … })` overrides (auth endpoints, sensitive actions) use the same key.
 * `ip` is a coarse per-IP ceiling for all traffic, so many accounts from a single IP are still bounded.
 */
export function rateLimitTracker(req: Request): string {
  return req.user?.id ? `u:${req.user.id}` : `ip:${req.ip ?? 'unknown'}`;
}

export function rateLimitThrottlers(): ThrottlerOptions[] {
  return [
    { name: 'default', ttl: 60_000, limit: perMinute(process.env.RATE_LIMIT_PER_MINUTE, 300), getTracker: (req) => rateLimitTracker(req as Request) },
    { name: 'ip', ttl: 60_000, limit: perMinute(process.env.RATE_LIMIT_IP_PER_MINUTE, 1200), getTracker: (req) => `ip:${(req as Request).ip ?? 'unknown'}` },
  ];
}

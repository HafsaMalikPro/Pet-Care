import { Controller, Get, HttpException, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import Redis from 'ioredis';
import { Public } from '../../common/decorators';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { WORKER_HEARTBEAT_PREFIX } from '../../workers/heartbeat.service';

@ApiTags('Health')
@SkipThrottle({ default: true, ip: true })
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService, @Inject(REDIS) private readonly redis: Redis) {}

  @Public() @Get('live')
  live() {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  @Public() @Get('ready')
  async ready() {
    const checks: Record<string, string> = {};
    const t0 = Date.now();
    try { await this.prisma.$queryRaw`SELECT 1`; checks.database = 'ok'; } catch { checks.database = 'down'; }
    try { checks.redis = (await this.redis.ping()) === 'PONG' ? 'ok' : 'down'; } catch { checks.redis = 'down'; }
    const healthy = Object.values(checks).every((v) => v === 'ok');
    const body = { status: healthy ? 'ok' : 'degraded', checks, latencyMs: Date.now() - t0 };
    if (!healthy) throw new HttpException({ code: 'NOT_READY', message: 'Dependencies unavailable', details: body }, 503);
    return body;
  }

  /**
   * Background workers (PERF-09): how many worker processes have beaten in the last 45 s. 503 when none, so an uptime
   * monitor can alert. Reveals only a count and an age (no hostnames or process details).
   */
  @Public() @Get('workers')
  async workers() {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await this.redis.scan(cursor, 'MATCH', `${WORKER_HEARTBEAT_PREFIX}*`, 'COUNT', 100);
      cursor = next;
      keys.push(...batch);
    } while (cursor !== '0' && keys.length < 1000);
    const beats = keys.length ? (await this.redis.mget(...keys)).map(Number).filter(Number.isFinite) : [];
    const newest = beats.length ? Math.max(...beats) : null;
    const body = { status: beats.length ? 'ok' : 'down', workers: beats.length, lastHeartbeatSecondsAgo: newest === null ? null : Math.round((Date.now() - newest) / 1000) };
    if (!beats.length) throw new HttpException({ code: 'NO_WORKERS', message: 'No background worker is running', details: body }, 503);
    return body;
  }
}

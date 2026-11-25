import { Controller, Get, HttpException, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import Redis from 'ioredis';
import { Public } from '../../common/decorators';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { REDIS } from '../../infrastructure/redis/redis.module';

@ApiTags('Health')
@SkipThrottle()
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
}

import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { REDIS } from '../infrastructure/redis/redis.module';

export const WORKER_HEARTBEAT_PREFIX = 'worker:heartbeat:';
export const WORKER_HEARTBEAT_TTL_SECONDS = 45;

/**
 * Worker liveness (PERF-09). Each worker process refreshes its own key every 15 s from a timer, independent of job
 * processing, so a long job never makes a healthy worker look dead. The key expires 45 s after the last beat, so a
 * crashed or hung process disappears from `GET /health/workers`. On graceful shutdown the key is removed at once.
 */
@Injectable()
export class WorkerHeartbeat implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerHeartbeat.name);
  private readonly key = `${WORKER_HEARTBEAT_PREFIX}${randomUUID()}`;
  private timer?: NodeJS.Timeout;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  onModuleInit() {
    const beat = () => this.redis.set(this.key, String(Date.now()), 'EX', WORKER_HEARTBEAT_TTL_SECONDS).catch((e) => this.logger.warn(`Heartbeat failed: ${(e as Error).message}`));
    void beat();
    this.timer = setInterval(() => void beat(), 15_000).unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.redis.del(this.key).catch(() => undefined);
  }
}

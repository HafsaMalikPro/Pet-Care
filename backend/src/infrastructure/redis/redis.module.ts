import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { PublicCacheService } from './public-cache.service';

import { REDIS } from './redis.constants';
export { REDIS };

@Injectable()
class RedisCloser implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onModuleDestroy() {
    await this.redis.quit().catch(() => undefined);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new Redis(config.getOrThrow<string>('redis.url'), { maxRetriesPerRequest: null }),
    },
    RedisCloser,
    PublicCacheService,
  ],
  exports: [REDIS, PublicCacheService],
})
export class RedisModule {}

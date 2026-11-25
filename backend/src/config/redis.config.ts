import { registerAs } from '@nestjs/config';

export const redisConfig = registerAs('redis', () => ({
  url: process.env.REDIS_URL ?? 'redis://localhost:6379/0',
  queuePrefix: process.env.QUEUE_PREFIX ?? 'petcare',
}));

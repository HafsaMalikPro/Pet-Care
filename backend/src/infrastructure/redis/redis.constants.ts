/** Injection token for the shared ioredis client (separate file so providers in redis.module can import it without a cycle). */
export const REDIS = Symbol('REDIS');

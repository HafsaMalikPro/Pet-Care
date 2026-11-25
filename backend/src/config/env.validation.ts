/** Fail fast on missing critical configuration. */
export function validateEnv(env: Record<string, unknown>): Record<string, unknown> {
  const required = ['DATABASE_URL', 'REDIS_URL', 'JWT_ACCESS_SECRET', 'STORAGE_SIGNING_SECRET'];
  const missing = required.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (String(env.JWT_ACCESS_SECRET).length < 32) throw new Error('JWT_ACCESS_SECRET must be at least 32 characters');
  if (env.NODE_ENV === 'production') {
    if (String(env.JWT_ACCESS_SECRET).startsWith('dev-')) throw new Error('Refusing to start production with a development JWT secret');
    if (env.EMAIL_DRIVER !== 'smtp') throw new Error('Production requires EMAIL_DRIVER=smtp');
    if (env.STORAGE_DRIVER !== 's3') throw new Error('Production requires STORAGE_DRIVER=s3');
    if (env.COOKIE_SECURE === 'false') throw new Error('Production requires secure cookies (COOKIE_SECURE must not be false)');
    const origins = String(env.CORS_ORIGINS ?? env.APP_URL ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!origins.length || origins.some((o) => o === '*' || !o.startsWith('https://'))) throw new Error('Production requires CORS_ORIGINS to list explicit https:// origins (no wildcard)');
    if (String(env.STORAGE_SIGNING_SECRET).length < 32 || String(env.STORAGE_SIGNING_SECRET).startsWith('dev-')) throw new Error('Production requires a strong STORAGE_SIGNING_SECRET (32+ characters)');
    if (!env.MFA_ENCRYPTION_KEY) throw new Error('Production requires MFA_ENCRYPTION_KEY');
    // Data encryption must not reuse the JWT secret (SEC-15); data-crypto falls back to MFA_ENCRYPTION_KEY only.
    if (env.DATA_ENCRYPTION_KEY !== undefined && String(env.DATA_ENCRYPTION_KEY).length < 32) throw new Error('DATA_ENCRYPTION_KEY must be at least 32 characters');
    if (env.TRUST_PROXY === undefined || !/^\d+$/.test(String(env.TRUST_PROXY))) throw new Error('Production requires TRUST_PROXY set to the number of reverse proxies in front of the API (1 behind Nginx)');
    if (env.SWAGGER_IN_PRODUCTION === 'true') console.warn('[security] SWAGGER_IN_PRODUCTION=true exposes the API description publicly');
  }
  return env;
}

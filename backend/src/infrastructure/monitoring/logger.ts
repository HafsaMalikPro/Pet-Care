import { RequestMethod } from '@nestjs/common';
import type { Params } from 'nestjs-pino';

/** Structured JSON logging with request IDs; secrets and medical payloads are redacted. */
/** Signed file tokens and share-link tokens (path) and one-time tokens/codes (query) must never reach the logs. */
export function redactUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  return url
    .replace(/(\/(?:files|shared)\/)[^/?#]+/, '$1[redacted]')
    .replace(/([?&](?:token|code|state|signature|sig|key|secret|password)=)[^&#]*/gi, '$1[redacted]');
}

export function loggerOptions(): Params {
  const pretty = process.env.NODE_ENV !== 'production' && process.env.LOG_PRETTY !== 'false';
  return {
    // nestjs-pino defaults to the legacy "*" route, which Express 5 / path-to-regexp 8 no longer accept (Nest logs a
    // LegacyRouteConverter warning and auto-converts it). The named wildcard is the supported form for all routes.
    forRoutes: [{ path: '{*splat}', method: RequestMethod.ALL }],
    pinoHttp: {
      level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
      genReqId: (req) => (req as { id?: string }).id ?? '',
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', 'req.body', '*.password', '*.token', '*.refreshToken', '*.accessToken'],
        censor: '[redacted]',
      },
      customProps: (req) => ({ requestId: (req as { id?: string }).id }),
      serializers: { req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: redactUrl(req.url) }) },
      autoLogging: { ignore: (req) => Boolean(req.url?.includes('/health/')) },
      transport: pretty ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } } : undefined,
    },
  };
}

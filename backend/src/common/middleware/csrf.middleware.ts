import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors';
import { randomToken, safeEqual } from '../utils/crypto';
import { COOKIE } from '../../modules/auth/auth.cookies';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
/**
 * Routes authorized by a signed token in the URL and never by the session cookie, so a forged cross-site request
 * gains nothing from the cookie it carries. Signed local-storage uploads (PUT /files/:token) belong here: the browser
 * sends them same-origin with the session cookie attached, but without the CSRF header.
 */
const EXEMPT: RegExp[] = [/^\/api\/v1\/files\/[^/?#]+(?:\?[^#]*)?$/];

/**
 * Double-submit CSRF protection for cookie-authenticated requests.
 * Bearer-token clients (Swagger, server-to-server) are not affected.
 */
@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
    if (!cookies[COOKIE.csrf]) {
      // Readable by the web app on app.<domain> (double-submit), so it shares the auth cookie domain.
      const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production';
      res.cookie(COOKIE.csrf, randomToken(24), { httpOnly: false, sameSite: 'lax', secure, path: '/', domain: process.env.COOKIE_DOMAIN || undefined });
    }
    if (SAFE.has(req.method) || EXEMPT.some((r) => r.test(req.originalUrl))) return next();
    if (req.headers.authorization?.startsWith('Bearer ')) return next();
    const cookieAuthenticated = Boolean(cookies[COOKIE.access] || cookies[COOKIE.refresh]);
    if (!cookieAuthenticated) return next();
    const header = req.headers['x-csrf-token'];
    if (typeof header !== 'string' || !cookies[COOKIE.csrf] || !safeEqual(header, cookies[COOKIE.csrf])) {
      return next(new AppError('CSRF_TOKEN_INVALID', 'Missing or invalid CSRF token', 403));
    }
    next();
  }
}

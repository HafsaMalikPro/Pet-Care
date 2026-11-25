import type { CookieOptions, Response } from 'express';

/** pc_session is a non-secret indicator ("a refresh session exists") readable by the Next.js proxy for redirects. */
export const COOKIE = { access: 'pc_at', refresh: 'pc_rt', csrf: 'pc_csrf', session: 'pc_session' } as const;
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function setAuthCookies(res: Response, opts: { access: string; accessTtlSeconds: number; refresh: string; refreshExpires: Date; secure: boolean; domain?: string }) {
  const base: CookieOptions = { httpOnly: true, secure: opts.secure, domain: opts.domain };
  res.cookie(COOKIE.access, opts.access, { ...base, sameSite: 'lax', path: '/', maxAge: opts.accessTtlSeconds * 1000 });
  res.cookie(COOKIE.refresh, opts.refresh, { ...base, sameSite: 'strict', path: REFRESH_COOKIE_PATH, expires: opts.refreshExpires });
  // Non-secret indicator (value "1"): readable by page scripts so the client can skip /auth/me and refresh calls when
  // signed out. The credentials themselves (pc_at, pc_rt) stay httpOnly.
  res.cookie(COOKIE.session, '1', { ...base, httpOnly: false, sameSite: 'lax', path: '/', expires: opts.refreshExpires });
}

export function clearAuthCookies(res: Response, secure: boolean, domain?: string) {
  res.clearCookie(COOKIE.access, { path: '/', httpOnly: true, secure, domain });
  res.clearCookie(COOKIE.refresh, { path: REFRESH_COOKIE_PATH, httpOnly: true, secure, domain });
  res.clearCookie(COOKIE.session, { path: '/', httpOnly: false, secure, domain });
}

import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, newNonce } from './lib/csp';
import { safeNext } from './lib/safe-redirect';

/**
 * Route protection (UX only; the API enforces authorization on every request).
 * pc_session is a non-secret indicator cookie that exists while a refresh session is live.
 */
export const PROTECTED = ['/dashboard', '/pets', '/medical-records', '/vaccinations', '/medications', '/preventive-care', '/prescriptions', '/laboratory', '/appointments', '/nutrition', '/activity', '/grooming', '/caregivers', '/household', '/reports', '/notifications', '/settings', '/messages', '/billing', '/assistant', '/book', '/clinic', '/admin', '/onboarding', '/support'];
const AUTH_ONLY = ['/login', '/register'];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has('pc_session');
  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (AUTH_ONLY.includes(pathname) && hasSession && !req.nextUrl.searchParams.has('switch')) {
    const url = req.nextUrl.clone();
    url.pathname = safeNext(req.nextUrl.searchParams.get('next'), '/dashboard')!.split('?')[0];
    url.search = '';
    return NextResponse.redirect(url);
  }
  // Per-request CSP nonce. Next.js reads it from the request's CSP header and applies it to its own scripts.
  const nonce = newNonce();
  const csp = buildCsp(nonce);
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = { matcher: ['/((?!api|_next|icon.svg|favicon.ico|robots.txt|sitemap.xml|sw.js).*)'] };

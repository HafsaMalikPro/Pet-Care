import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from './lib/safe-redirect';

/**
 * Route protection (UX only; the API enforces authorization on every request).
 * pc_session is a non-secret indicator cookie that exists while a refresh session is live.
 */
const PROTECTED = ['/dashboard', '/pets', '/medical-records', '/vaccinations', '/medications', '/prescriptions', '/laboratory', '/appointments', '/nutrition', '/activity', '/grooming', '/caregivers', '/household', '/reports', '/notifications', '/settings', '/messages', '/billing', '/assistant', '/book', '/clinic', '/admin', '/onboarding', '/support'];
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
  return NextResponse.next();
}

export const config = { matcher: ['/((?!api|_next|icon.svg|favicon.ico|robots.txt|sitemap.xml).*)'] };

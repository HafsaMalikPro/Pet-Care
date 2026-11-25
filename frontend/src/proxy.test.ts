// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from './proxy';

const req = (path: string, cookie?: string) => new NextRequest(new URL(path, 'https://app.petcare.example'), { headers: cookie ? { cookie } : {} });

describe('route proxy (UX redirects; the API enforces access)', () => {
  it('sends signed-out visitors of protected areas to login with a return path', () => {
    for (const path of ['/dashboard', '/pets/123', '/clinic/calendar', '/admin/users', '/caregivers']) {
      const res = proxy(req(`${path}?tab=x`));
      expect(res.status).toBe(307);
      const loc = new URL(res.headers.get('location')!);
      expect(loc.pathname).toBe('/login');
      expect(loc.searchParams.get('next')).toBe(`${path}?tab=x`);
    }
  });
  it('lets public pages and signed-in users through', () => {
    expect(proxy(req('/clinics')).headers.get('location')).toBeNull();
    expect(proxy(req('/dashboard', 'pc_session=1')).headers.get('location')).toBeNull();
  });
  it('redirects signed-in users away from login only to safe same-site destinations', () => {
    expect(new URL(proxy(req('/login?next=/pets/9', 'pc_session=1')).headers.get('location')!).pathname).toBe('/pets/9');
    expect(new URL(proxy(req('/login?next=//evil.example', 'pc_session=1')).headers.get('location')!).href).toBe('https://app.petcare.example/dashboard');
    expect(new URL(proxy(req('/login?next=/\\evil.example', 'pc_session=1')).headers.get('location')!).pathname).toBe('/dashboard');
    expect(proxy(req('/login?switch=1', 'pc_session=1')).headers.get('location')).toBeNull();
  });
});

describe('Content-Security-Policy', () => {
  const policy = (res: Response) => res.headers.get('content-security-policy') ?? '';
  const scriptSrc = (csp: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src')) ?? '';

  it('sets a strict nonce-based script policy on pages, without unsafe-inline', () => {
    const csp = policy(proxy(req('/clinics')));
    const s = scriptSrc(csp);
    expect(s).toMatch(/'nonce-[A-Za-z0-9+/]{22}==' 'strict-dynamic'/);
    expect(s).not.toContain("'unsafe-inline'");
    for (const d of ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'"]) expect(csp).toContain(d);
  });

  it('uses a fresh nonce on every request and passes it to the renderer', () => {
    const a = proxy(req('/'));
    const b = proxy(req('/'));
    expect(scriptSrc(policy(a))).not.toBe(scriptSrc(policy(b)));
    // NextResponse.next({ request: { headers } }) forwards overridden request headers via x-middleware-request-*
    const nonce = a.headers.get('x-middleware-request-x-nonce');
    expect(nonce).toBeTruthy();
    expect(policy(a)).toContain(`'nonce-${nonce}'`);
    expect(a.headers.get('x-middleware-request-content-security-policy')).toBe(policy(a));
  });
});

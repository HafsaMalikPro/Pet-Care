import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

export interface ApiCall { method: string; path: string; body: unknown; headers: Record<string, string> }
type Handler = (call: ApiCall) => { status?: number; body?: unknown } | unknown;

/**
 * Stubs fetch for the real API client (lib/api.ts), routing by "METHOD /path" (path without /api/v1 or query).
 * Unrouted calls fail the test loudly instead of hanging. Returns the recorded calls for assertions.
 */
export function mockApi(routes: Record<string, Handler>) {
  const calls: ApiCall[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url, 'http://localhost');
    const path = u.pathname.replace(/^\/api\/v1/, '');
    const method = (init.method ?? 'GET').toUpperCase();
    const call = { method, path, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: (init.headers ?? {}) as Record<string, string> };
    calls.push(call);
    const h = routes[`${method} ${path}`];
    if (!h) throw new Error(`Unmocked API call: ${method} ${path}`);
    const out = h(call) as { status?: number; body?: unknown } | undefined;
    const shaped = out && typeof out === 'object' && ('status' in out || 'body' in out) ? out : { body: { data: out } };
    const status = shaped.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(shaped.body ?? {}), { status, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

export const apiError = (status: number, code: string, message = code, details?: unknown) => ({ status, body: { error: { code, message, details, requestId: 'test' } } });

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

/** next/navigation stand-in: tests assert on the router spies and control the query string. */
export const nav = { replace: vi.fn(), push: vi.fn(), back: vi.fn(), refresh: vi.fn(), params: new URLSearchParams(), pathname: '/' };
export const nextNavigationMock = () => ({
  useRouter: () => nav,
  useSearchParams: () => nav.params,
  usePathname: () => nav.pathname,
});
export function resetNav(query = '') {
  nav.replace.mockReset(); nav.push.mockReset();
  nav.params = new URLSearchParams(query);
}

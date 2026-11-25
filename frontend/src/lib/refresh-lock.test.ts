import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** SEC-02: refreshes are serialized across tabs so a single-use refresh token is never presented twice. */
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function setup(responses: Response[], onLock?: () => void) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_API_URL', '');
  const urls: string[] = [];
  const queue = [...responses];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { urls.push(url); const r = queue.shift(); if (!r) throw new Error(`unexpected fetch ${url}`); return r; }));
  const lockNames: string[] = [];
  vi.stubGlobal('navigator', { ...navigator, locks: { request: async <T>(name: string, cb: () => Promise<T>) => { lockNames.push(name); onLock?.(); return cb(); } } });
  const mod = await import('./api');
  return { ...mod, urls, lockNames };
}

describe('cross-tab refresh (SEC-02)', () => {
  beforeEach(() => { document.cookie = 'pc_csrf=c; path=/'; document.cookie = 'pc_session=1; path=/'; localStorage.clear(); sessionStorage.clear(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('refreshes inside the shared lock and records the time for other tabs', async () => {
    const { api, urls, lockNames, REFRESH_LOCK, REFRESHED_AT_KEY } = await setup([
      json(401, { error: { code: 'TOKEN_INVALID', message: 'expired' } }),
      json(200, { data: { accessToken: 'x' } }),
      json(200, { data: { ok: true } }),
    ]);
    await expect(api.get('/pets')).resolves.toEqual({ ok: true });
    expect(urls).toEqual(['/api/v1/pets', '/api/v1/auth/refresh', '/api/v1/pets']);
    expect(lockNames).toEqual([REFRESH_LOCK]);
    expect(Number(localStorage.getItem(REFRESHED_AT_KEY))).toBeGreaterThan(0);
  });

  it('skips its own refresh when another tab refreshed while it waited for the lock', async () => {
    const { api, urls, REFRESHED_AT_KEY } = await setup(
      [json(401, { error: { code: 'TOKEN_INVALID', message: 'expired' } }), json(200, { data: { ok: true } })],
      () => localStorage.setItem('pc_refreshed_at', String(Date.now() + 5)), // the other tab finished first
    );
    expect(REFRESHED_AT_KEY).toBe('pc_refreshed_at');
    await expect(api.get('/pets')).resolves.toEqual({ ok: true });
    expect(urls).toEqual(['/api/v1/pets', '/api/v1/pets']); // no second POST /auth/refresh with the same token
  });

  it('clears unsigned clinical drafts when the session has definitively ended (SEC-08)', async () => {
    sessionStorage.setItem('pc_consult_draft_abc', '{"version":1}');
    const { api } = await setup([
      json(401, { error: { code: 'TOKEN_INVALID', message: 'expired' } }),
      json(401, { error: { code: 'REFRESH_REUSED', message: 'ended' } }),
    ]);
    await api.get('/pets').catch(() => undefined);
    expect(sessionStorage.getItem('pc_consult_draft_abc')).toBeNull();
  });

  it('keeps drafts when the refresh merely failed to reach the server (offline)', async () => {
    sessionStorage.setItem('pc_consult_draft_abc', '{"version":1}');
    vi.resetModules();
    vi.stubGlobal('navigator', { ...navigator, locks: undefined });
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { n++; if (n === 1) return json(401, { error: { code: 'TOKEN_INVALID', message: 'x' } }); throw new TypeError('Failed to fetch'); }));
    const { api } = await import('./api');
    await api.get('/pets').catch(() => undefined);
    expect(sessionStorage.getItem('pc_consult_draft_abc')).not.toBeNull();
  });
});

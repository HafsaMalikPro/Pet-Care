import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { url: string; init: RequestInit };
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function setup(responses: Response[], apiUrl = '') {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_API_URL', apiUrl);
  const calls: Call[] = [];
  const queue = [...responses];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => { calls.push({ url, init }); const r = queue.shift(); if (!r) throw new Error(`unexpected fetch ${url}`); return r; }));
  const mod = await import('./api');
  return { ...mod, calls };
}
const header = (c: Call, name: string) => (c.init.headers as Record<string, string> | undefined)?.[name];

describe('api client', () => {
  beforeEach(() => { document.cookie = 'pc_csrf=csrf-123; path=/'; document.cookie = 'pc_session=1; path=/'; });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('unwraps { data }, sends credentials, the CSRF header, the tenant and idempotency key', async () => {
    const { api, setActiveClinic, calls } = await setup([json(200, { data: { id: 'a1' } })], 'https://api.petcare.example');
    setActiveClinic('11111111-1111-1111-1111-111111111111');
    await expect(api.post('/clinic/invoices', { x: 1 }, { clinic: true, idempotencyKey: 'k-1' })).resolves.toEqual({ id: 'a1' });
    expect(calls[0].url).toBe('https://api.petcare.example/api/v1/clinic/invoices');
    expect(calls[0].init.credentials).toBe('include');
    expect(header(calls[0], 'X-CSRF-Token')).toBe('csrf-123');
    expect(header(calls[0], 'X-Clinic-Id')).toBe('11111111-1111-1111-1111-111111111111');
    expect(header(calls[0], 'Idempotency-Key')).toBe('k-1');
    expect(calls[0].init.body).toBe('{"x":1}');
  });

  it('builds query strings and skips empty values', async () => {
    const { api, calls } = await setup([json(200, { data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 } })]);
    await api.list('/pets', { query: { status: 'ACTIVE', q: '', page: 2, tag: ['a', 'b'], none: undefined } });
    expect(calls[0].url).toBe('/api/v1/pets?status=ACTIVE&page=2&tag=a&tag=b');
  });

  it('maps the error envelope to ApiError and readable messages', async () => {
    const { api, ApiError, errorMessage } = await setup([json(422, { error: { code: 'VALIDATION_FAILED', message: 'Validation failed', details: ['name is required', 'email must be an email'], requestId: 'r1' } })]);
    const err = await api.post('/pets', {}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', requestId: 'r1' });
    expect(errorMessage(err)).toBe('name is required. email must be an email');
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/Network error/);
  });

  it('refreshes once on an expired access token, then retries the original request', async () => {
    const { api, calls } = await setup([json(401, { error: { code: 'TOKEN_INVALID', message: 'expired' } }), json(200, { data: { accessToken: 'x' } }), json(200, { data: { ok: true } })]);
    await expect(api.get('/auth/me')).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/auth/me', '/api/v1/auth/refresh', '/api/v1/auth/me']);
    expect(calls[1].init.method).toBe('POST');
    expect(header(calls[1], 'X-CSRF-Token')).toBe('csrf-123');
  });

  it('does not attempt a refresh for signed-out visitors (no session indicator cookie)', async () => {
    document.cookie = 'pc_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    const { api, calls } = await setup([json(401, { error: { code: 'UNAUTHORIZED', message: 'Please sign in' } })]);
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/auth/me']);
  });

  it('surfaces the 401 when the refresh fails (no retry loop)', async () => {
    const { api, calls } = await setup([json(401, { error: { code: 'TOKEN_INVALID', message: 'expired' } }), json(401, { error: { code: 'REFRESH_INVALID', message: 'no session' } })]);
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    expect(calls).toHaveLength(2);
  });

  it('runs the step-up handler on STEP_UP_REQUIRED and retries once', async () => {
    const { api, setStepUpHandler, calls } = await setup([json(403, { error: { code: 'STEP_UP_REQUIRED', message: 'confirm' } }), json(200, { data: { saved: true } })]);
    const handler = vi.fn(async () => true);
    setStepUpHandler(handler);
    await expect(api.put('/admin/feature-flags/x', { enabled: true })).resolves.toEqual({ saved: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('does not retry when the user cancels step-up, or for other 403s', async () => {
    const a = await setup([json(403, { error: { code: 'STEP_UP_REQUIRED', message: 'confirm' } })]);
    a.setStepUpHandler(async () => false);
    await expect(a.api.put('/admin/x', {})).rejects.toMatchObject({ code: 'STEP_UP_REQUIRED' });
    const b = await setup([json(403, { error: { code: 'FORBIDDEN', message: 'no' } })]);
    const h = vi.fn(async () => true);
    b.setStepUpHandler(h);
    await expect(b.api.get('/admin/users')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(h).not.toHaveBeenCalled();
  });
});

describe('error bodies survive refresh and step-up round-trips', () => {
  beforeEach(() => { document.cookie = 'pc_session=1; path=/'; });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it('still reports the real error code after the user cancels step-up, even if garbage collection runs meanwhile', async () => {
    const { api, setStepUpHandler } = await setup([json(403, { error: { code: 'STEP_UP_REQUIRED', message: 'Please confirm' } })]);
    setStepUpHandler(async () => {
      for (let i = 0; i < 3; i++) { (globalThis as { gc?: () => void }).gc?.(); await new Promise((r) => setTimeout(r, 5)); }
      return false;
    });
    await expect(api.put('/admin/settings/x', {})).rejects.toMatchObject({ status: 403, code: 'STEP_UP_REQUIRED', message: 'Please confirm' });
  });
  it('reports the original 401 code when the refresh fails', async () => {
    const { api } = await setup([json(401, { error: { code: 'SESSION_REVOKED', message: 'Session ended' } }), json(401, { error: { code: 'REFRESH_INVALID', message: 'x' } })]);
    await expect(api.get('/pets')).rejects.toMatchObject({ code: 'SESSION_REVOKED', message: 'Session ended' });
  });
});

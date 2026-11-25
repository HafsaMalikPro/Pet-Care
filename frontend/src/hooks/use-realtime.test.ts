import { afterEach, describe, expect, it, vi } from 'vitest';

// Each test re-imports the module (and socket.io-client) after resetModules; a cold import can exceed 5 s on a loaded machine.
describe('socket authentication', { timeout: 20_000 }, () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('fetches a single-use ticket for each connection attempt', async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { ticket: 'tkt-1', expiresIn: 60 } }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { fetchSocketAuth } = await import('./use-realtime');
    await expect(fetchSocketAuth()).resolves.toEqual({ ticket: 'tkt-1' });
    await fetchSocketAuth();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[0]).toBe('/api/v1/auth/socket-ticket');
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('POST');
  });
  it('returns no credentials when signed out (the server then rejects the socket)', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'x' } }), { status: 401 })));
    const { fetchSocketAuth } = await import('./use-realtime');
    await expect(fetchSocketAuth()).resolves.toEqual({});
  });
});

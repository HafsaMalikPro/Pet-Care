import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => { vi.resetModules(); return import('./config'); };

describe('API and socket endpoints', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  it('uses the same-origin rewrite in development', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', '');
    const c = await load();
    expect(c.API_BASE).toBe('/api/v1');
    expect(c.socketUrl()).toBe('http://localhost:4000');
  });
  it('calls api.<domain> directly in production and uses it for sockets', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.petcare.example/');
    const c = await load();
    expect(c.API_BASE).toBe('https://api.petcare.example/api/v1');
    expect(c.socketUrl()).toBe('https://api.petcare.example');
  });
  it('lets an explicit socket URL take precedence', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.petcare.example');
    vi.stubEnv('NEXT_PUBLIC_SOCKET_URL', 'https://rt.petcare.example');
    expect((await load()).socketUrl()).toBe('https://rt.petcare.example');
  });
});

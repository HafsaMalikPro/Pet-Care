import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '@/test/render';

vi.mock('next/navigation', async () => (await import('@/test/render')).nextNavigationMock());
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe('useSession', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('treats a visitor without the session indicator as signed out without calling the API', async () => {
    const calls = mockApi({});
    const { useSession } = await import('./use-session');
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.me).toBeNull();
    expect(calls).toHaveLength(0);
  });
  it('loads the current user when a session exists', async () => {
    document.cookie = 'pc_session=1; path=/';
    const calls = mockApi({ 'GET /auth/me': () => ({ id: 'u1', email: 'a@example.com' }) });
    const { useSession } = await import('./use-session');
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.me).toMatchObject({ id: 'u1' }));
    expect(calls.map((c) => c.path)).toEqual(['/auth/me']);
  });
});

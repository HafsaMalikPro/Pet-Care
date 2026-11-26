'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { api, ApiError, setActiveClinic } from '@/lib/api';
import type { Me } from '@/types/api';
import { clearClinicalDrafts } from '@/lib/clinical-drafts';

export const ME_KEY = ['me'] as const;

export function useSession() {
  const query = useQuery<Me | null>({
    queryKey: ME_KEY,
    queryFn: async () => {
      // No session indicator cookie → signed out. Skip the request (and the 401 in the console) for anonymous visitors.
      if (typeof document !== 'undefined' && !document.cookie.split('; ').some((c) => c.startsWith('pc_session='))) return null;
      try {
        return await api.get<Me>('/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
  });
  return { me: query.data ?? null, isLoading: query.isLoading, error: query.error, refetch: query.refetch };
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(async (everywhere = false) => {
    await api.post(everywhere ? '/auth/logout-all' : '/auth/logout').catch(() => undefined);
    setActiveClinic(null);
    try { localStorage.removeItem('pc_clinic'); } catch { /* storage unavailable */ }
    clearClinicalDrafts(); // unsigned clinical notes never outlive the session on this device (SEC-08)
    qc.clear();
    router.replace('/login');
  }, [qc, router]);
}

export const hasPlatform = (me: Me | null, perm: string) => Boolean(me?.permissions.includes(perm));
export const isPlatformAdmin = (me: Me | null) => Boolean(me?.platformRoles.some((r) => r === 'SUPER_ADMIN' || r === 'PLATFORM_ADMIN' || r === 'CLINICAL_REVIEWER'));

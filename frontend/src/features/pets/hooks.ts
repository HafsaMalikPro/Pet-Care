'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { api } from '@/lib/api';
import type { Pet, PetDetail, Species } from '@/types/domain';

export const petKeys = {
  all: ['pets'] as const,
  list: (status = 'ACTIVE') => ['pets', 'list', status] as const,
  detail: (id: string) => ['pets', id] as const,
  sub: (id: string, what: string) => ['pets', id, what] as const,
};

export function usePets(status: 'ACTIVE' | 'ARCHIVED' | 'ALL' = 'ACTIVE') {
  return useQuery({ queryKey: petKeys.list(status), queryFn: () => api.get<Pet[]>('/pets', { query: { status } }) });
}

export function usePet(id: string | null | undefined) {
  return useQuery({ queryKey: petKeys.detail(id ?? ''), queryFn: () => api.get<PetDetail>(`/pets/${id}`), enabled: Boolean(id) });
}

export function useSpecies() {
  return useQuery({ queryKey: ['species'], queryFn: () => api.get<Species[]>('/species'), staleTime: 3_600_000 });
}

export function useBreeds(speciesCode?: string) {
  return useQuery({ queryKey: ['breeds', speciesCode], queryFn: () => api.get<{ id: string; name: string }[]>(`/species/${speciesCode}/breeds`), enabled: Boolean(speciesCode), staleTime: 3_600_000 });
}

/** Pet scope for cross-pet pages (?pet=<id>); defaults to the first active pet. */
export function usePetScope() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const pets = usePets();
  const requested = params.get('pet');
  const petId = useMemo(() => {
    const list = pets.data ?? [];
    if (requested && list.some((p) => p.id === requested)) return requested;
    return list[0]?.id ?? null;
  }, [pets.data, requested]);
  const setPet = useCallback((id: string) => {
    const q = new URLSearchParams(params.toString());
    q.set('pet', id);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  }, [params, pathname, router]);
  return { pets, petId, pet: pets.data?.find((p) => p.id === petId) ?? null, setPet };
}

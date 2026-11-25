'use client';
import { createContext, useContext } from 'react';
import type { ClinicMembership } from '@/types/api';

export const ClinicCtx = createContext<ClinicMembership | null>(null);

/** Active clinic membership (tenant) for the clinic workspace. */
export function useClinic() {
  const c = useContext(ClinicCtx);
  if (!c) throw new Error('useClinic must be used inside the clinic workspace');
  return { ...c, can: (...perms: string[]) => perms.some((p) => c.permissions.includes(p)) };
}

export const clinicKeys = {
  all: (clinicId: string) => ['clinic', clinicId] as const,
  sub: (clinicId: string, ...k: (string | number | undefined)[]) => ['clinic', clinicId, ...k] as const,
};

'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { PetAvatar } from '@/components/pets/pet-avatar';
import { DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { petKeys, usePets } from '@/features/pets/hooks';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { petAge, weight } from '@/lib/format';
import { cn } from '@/lib/utils';
import { IncomingTransfers } from '@/components/pets/pet-transfer';

export default function PetsPage() {
  const [tab, setTab] = useState<'ACTIVE' | 'ARCHIVED'>('ACTIVE');
  const pets = usePets(tab);
  const { me } = useSession();
  const qc = useQueryClient();
  const restore = useMutation({ mutationFn: (id: string) => api.post(`/pets/${id}/restore`), onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.all }); toast.success('Pet restored'); } });
  return (
    <>
      <PageHeader title="My pets" description="Every pet has its own profile, history and care plan." actions={<Button asChild><Link href="/pets/new"><Plus /> Add pet</Link></Button>} />
      <IncomingTransfers />
      <div className="mb-5 flex gap-1 rounded-lg bg-muted p-1 text-sm w-fit">
        {(['ACTIVE', 'ARCHIVED'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={cn('rounded-md px-3 py-1.5 cursor-pointer', tab === t ? 'bg-surface font-medium shadow-sm' : 'text-muted-foreground')}>{t === 'ACTIVE' ? 'Active' : 'Archived'}</button>)}
      </div>
      {pets.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>
      ) : pets.isError ? (
        <ErrorState error={pets.error} onRetry={() => pets.refetch()} />
      ) : !pets.data?.length ? (
        <EmptyState title={tab === 'ACTIVE' ? 'No pets yet' : 'No archived pets'} description={tab === 'ACTIVE' ? 'Add a pet to start building their medical passport.' : 'Archived pets keep their full history.'} action={tab === 'ACTIVE' ? <Button asChild><Link href="/pets/new"><Plus /> Add your first pet</Link></Button> : undefined} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pets.data.map((p) => (
            <div key={p.id} className="group relative rounded-xl border bg-surface p-5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-md">
              <div className="flex items-start gap-4">
                <PetAvatar pet={p} className="h-14 w-14" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><Link href={`/pets/${p.id}`} className="truncate text-base font-semibold after:absolute after:inset-0">{p.name}</Link>{p.isDemo && <DemoBadge />}</div>
                  <p className="text-sm text-muted-foreground">{p.species.name}{p.breed ? ` · ${p.breed.name}` : p.breedText ? ` · ${p.breedText}` : ''}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{petAge(p.dateOfBirth, p.estimatedAgeMonths)} · {weight(p.weightKg, me?.profile.unitSystem)}</p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between">
                {p.status !== 'ACTIVE' ? <StatusBadge status={p.status} /> : <span className="text-xs text-muted-foreground">{p.primaryOwnerId === me?.id ? 'Owner' : 'Shared with you'}</span>}
                {p.status === 'ARCHIVED' && p.primaryOwnerId === me?.id && <Button size="sm" variant="outline" className="relative z-10" loading={restore.isPending} onClick={() => restore.mutate(p.id)}>Restore</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

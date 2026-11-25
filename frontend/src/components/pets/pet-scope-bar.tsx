'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { usePetScope } from '@/features/pets/hooks';
import { cn } from '@/lib/utils';
import { PetAvatar } from './pet-avatar';

/** Horizontal pet selector for cross-pet pages. Renders an empty state when the user has no pets. */
export function PetScopeBar({ scope }: { scope: ReturnType<typeof usePetScope> }) {
  const { pets, petId, setPet } = scope;
  if (pets.isLoading) return <div className="mb-6 flex gap-2"><Skeleton className="h-10 w-32 rounded-full" /><Skeleton className="h-10 w-32 rounded-full" /></div>;
  if (pets.isError) return <ErrorState error={pets.error} onRetry={() => pets.refetch()} className="mb-6" />;
  if (!pets.data?.length) return <EmptyState className="mb-6" title="Add your first pet" description="Create a pet profile to start tracking health and care." action={<Button asChild><Link href="/pets/new"><Plus /> Add a pet</Link></Button>} />;
  return (
    <div className="mb-6 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]" role="tablist" aria-label="Select pet">
      {pets.data.map((p) => (
        <button key={p.id} role="tab" aria-selected={p.id === petId} onClick={() => setPet(p.id)}
          className={cn('flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm transition-colors cursor-pointer', p.id === petId ? 'border-primary bg-primary-soft font-medium text-primary' : 'bg-surface hover:bg-muted')}>
          <PetAvatar pet={p} className="h-8 w-8" />{p.name}
        </button>
      ))}
    </div>
  );
}

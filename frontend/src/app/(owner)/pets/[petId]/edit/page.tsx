'use client';
import { useParams } from 'next/navigation';
import { PetForm } from '@/components/pets/pet-form';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { usePet } from '@/features/pets/hooks';

export default function EditPetPage() {
  const { petId } = useParams<{ petId: string }>();
  const pet = usePet(petId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={pet.data ? `Edit ${pet.data.name}` : 'Edit pet'} />
      {pet.isLoading ? <CardSkeleton rows={6} /> : pet.isError ? <ErrorState error={pet.error} onRetry={() => pet.refetch()} /> : <PetForm pet={pet.data} />}
    </div>
  );
}

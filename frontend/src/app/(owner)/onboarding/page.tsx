'use client';
import Link from 'next/link';
import { PetForm } from '@/components/pets/pet-form';
import { PageHeader } from '@/components/ui/page-header';
import { useSession } from '@/hooks/use-session';

export default function OnboardingPage() {
  const { me } = useSession();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Welcome to PetCare" title={`Hi ${me?.profile.firstName ?? ''}, let’s add your first pet`} description="Start with the basics. Medical history, vaccinations and care routines can be added afterwards." actions={<Link href="/dashboard" className="text-sm text-primary hover:underline">Skip for now</Link>} />
      <PetForm />
    </div>
  );
}

import type { Metadata } from 'next';
import { Prose } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'About · PetCare', description: 'Why PetCare exists and the principles it is built on.' };
export default function AboutPage() {
  return (
    <Prose>
      <h1 className="text-3xl font-semibold tracking-tight">About PetCare</h1>
      <p className="text-lg text-muted-foreground">Pet health information is scattered across paper certificates, clinic systems, reminder apps and memory. PetCare brings it together for owners, and gives veterinary clinics a modern practice workspace connected to the people they care for.</p>
      <h2>What we believe</h2>
      <ul><li><strong>Your pet’s records belong to you.</strong> Export them any time and take them to any vet.</li><li><strong>Veterinarians make medical decisions.</strong> PetCare organises and explains information; it never diagnoses or prescribes.</li><li><strong>Trust has to be earned.</strong> Clinics are verified before they can take bookings, and reviews come only from completed visits.</li><li><strong>Clear over clever.</strong> Verified records are always distinguished from owner-entered ones.</li><li><strong>Privacy by default.</strong> Clinics see your pet’s history only with your consent, and you can revoke it.</li></ul>
      <h2>Who it’s for</h2>
      <p>Pet owners and their households, caregivers and sitters, and veterinary clinics of every size, from a single practice to multi-branch groups.</p>
    </Prose>
  );
}

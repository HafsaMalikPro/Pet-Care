import { AlertTriangle, Bone, HeartPulse, Scale, Syringe } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureGrid, Hero, Section } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'Pet health · PetCare', description: 'How PetCare helps you stay on top of vaccinations, medication, weight, nutrition and vet visits.' };

export default function PetHealthPage() {
  return (
    <>
      <Hero eyebrow="Pet health" title="Preventive care, organised" intro="Most of looking after a pet’s health is remembering the right thing at the right time. PetCare tracks it for you and keeps every record where your vet can see it, with your permission." cta={[{ href: '/library', label: 'Read the pet care library' }, { href: '/register', label: 'Start tracking' }]} />
      <Section title="What PetCare keeps track of">
        <FeatureGrid items={[
          { icon: Syringe, title: 'Vaccinations', points: ['Core and lifestyle vaccines from the WSAVA vaccine list', 'Next-due dates and reminders', 'Certificates generated from your records'] },
          { icon: HeartPulse, title: 'Medication', points: ['Dose times from your vet’s prescription', 'Log each dose given or missed', 'Changes from the clinic update reminders automatically'] },
          { icon: Scale, title: 'Weight & body condition', points: ['Weight history and trend charts', 'Targets set with your vet', 'Spot gradual changes early'] },
          { icon: Bone, title: 'Nutrition & dental', points: ['Feeding plans, portions and treats', 'Dental care and grooming schedules', 'Allergy and dietary restriction notes'] },
        ]} />
      </Section>
      <Section title="What PetCare does not do">
        <div className="flex gap-3 rounded-xl border border-warning/25 bg-warning-soft p-5 text-sm"><AlertTriangle className="h-5 w-5 shrink-0 text-warning" /><div className="space-y-2"><p>PetCare does not diagnose illness, prescribe medication or suggest doses. Prescriptions come only from licensed veterinarians. The optional care assistant explains records in plain language and tells you when to contact a vet.</p><p>If your pet has trouble breathing, collapses, has a seizure, may have eaten something toxic, or is bleeding heavily, contact a veterinarian or emergency clinic immediately. <Link href="/clinics" className="font-medium text-primary underline">Find a clinic</Link>.</p></div></div>
      </Section>
    </>
  );
}

import { Bell, CalendarCheck, FileHeart, HeartPulse, PawPrint, ScrollText, Search, Stethoscope, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { FeatureGrid, Hero, Section } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'Features · PetCare', description: 'Pet health records, vaccinations, medication reminders, clinic booking, household care sharing and a portable medical passport.' };

export default function FeaturesPage() {
  return (
    <>
      <Hero eyebrow="Features" title="One place for your pet’s health and everyday care" intro="PetCare keeps medical records, reminders and appointments together, and connects you with verified veterinary clinics." cta={[{ href: '/register', label: 'Create a free account' }, { href: '/how-it-works', label: 'How it works' }]} />
      <Section title="For pet owners">
        <FeatureGrid items={[
          { icon: PawPrint, title: 'Pet profiles', points: ['Species, breed, age, weight, microchip and insurance', 'Allergies, conditions and special care notes', 'Life-stage guidance based on AAHA/AAFP stages'] },
          { icon: FileHeart, title: 'Medical history', points: ['One timeline of consultations, diagnoses and treatments', 'Upload reports, X-rays and certificates securely', 'Clinic-verified vs owner-entered entries are always labelled'] },
          { icon: HeartPulse, title: 'Vaccinations & medication', points: ['Vaccination history with due-date reminders', 'Dose schedules with “given / skipped” tracking', 'Reminders update automatically when a vet changes a prescription'] },
          { icon: CalendarCheck, title: 'Appointments', points: ['Book real available slots at verified clinics', 'Reschedule or cancel with the clinic’s policy shown up front', 'Reminders before every visit'] },
          { icon: Users, title: 'Household & caregivers', points: ['Share care with family, sitters and walkers', 'Per-pet permissions, optional end dates, instant revocation', 'Shared care calendar and activity log'] },
          { icon: ScrollText, title: 'Medical passport', points: ['Export your pet’s complete history as PDF or JSON', 'Take it to any vet, anywhere', 'Free on every plan; records are never locked'] },
        ]} />
      </Section>
      <Section title="Everyday care tracking">
        <FeatureGrid items={[
          { icon: Bell, title: 'Smart reminders', points: ['Email, in-app and browser notifications', 'Quiet hours respected for non-urgent reminders', 'No duplicate or stale reminders after changes'] },
          { icon: HeartPulse, title: 'Nutrition, weight & activity', points: ['Feeding plans and logs', 'Weight trends with target ranges', 'Walks, play and grooming history'] },
          { icon: Search, title: 'Find clinics & vets', points: ['Search by location, service, species and opening hours', 'Only verified clinics accept bookings', 'Reviews only from completed appointments'] },
        ]} />
      </Section>
      <Section title="For veterinary clinics" intro="A complete practice workspace: appointments and calendar, patient records with SOAP notes, prescriptions, laboratory, pharmacy, inventory, invoicing and reports.">
        <FeatureGrid items={[{ icon: Stethoscope, title: 'Practice management', points: ['Multi-branch schedules and staff roles', 'Signed, versioned medical records with amendments', 'Invoicing'] }]} />
      </Section>
    </>
  );
}

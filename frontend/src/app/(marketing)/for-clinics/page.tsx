import { BarChart3, CalendarDays, ClipboardList, CreditCard, FlaskConical, Pill, ShieldCheck, Users, Warehouse } from 'lucide-react';
import type { Metadata } from 'next';
import { FeatureGrid, Hero, Section } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'For veterinary clinics · PetCare', description: 'Practice management for veterinary clinics: online booking, EMR with SOAP notes, prescriptions, lab, pharmacy, inventory, billing and reports.' };

export default function ForClinicsPage() {
  return (
    <>
      <Hero eyebrow="For clinics" title="Run your practice and reach pet owners in one platform" intro="Online booking that never double-books, complete medical records your team can trust, and owners who arrive with their pet’s history already shared." cta={[{ href: '/register-clinic', label: 'Register your clinic' }, { href: '/how-it-works', label: 'How it works' }]} />
      <Section title="Everything the practice needs">
        <FeatureGrid items={[
          { icon: CalendarDays, title: 'Appointments & calendar', points: ['Online booking from real doctor availability', 'Conflict-safe scheduling across branches', 'Check-in, no-shows and automatic reminders'] },
          { icon: ClipboardList, title: 'Medical records', points: ['SOAP consultations, vitals, diagnoses and treatments', 'Signed records with versioned amendments', 'Owner-consented access to prior history'] },
          { icon: Pill, title: 'Prescriptions & pharmacy', points: ['Structured prescriptions with refill limits', 'Dispensing against stock', 'Owners get dose reminders automatically'] },
          { icon: FlaskConical, title: 'Laboratory', points: ['Orders, sample tracking and results', 'Reference-range flags', 'Results released to owners after vet review'] },
          { icon: Warehouse, title: 'Inventory', points: ['Batches, expiry and reorder alerts', 'Earliest-expiry-first stock use', 'Complete movement ledger'] },
          { icon: CreditCard, title: 'Invoicing', points: ['Invoices drafted from consultations', 'Itemised tax and discounts', 'PDF invoices shared with owners'] },
          { icon: Users, title: 'Team & roles', points: ['Vets, nurses, reception, lab and pharmacy roles', 'Branch-level access', 'Every sensitive action logged'] },
          { icon: BarChart3, title: 'Reports', points: ['Appointments, cancellations and no-shows', 'Invoiced amounts by day', 'Doctor and service performance'] },
          { icon: ShieldCheck, title: 'Verified listing', points: ['Only verified clinics appear in search', 'Reviews only from completed visits', 'Respond publicly to reviews'] },
        ]} />
      </Section>
      <Section title="How verification works" intro="To protect pet owners, every clinic is checked before it can accept bookings.">
        <ol className="list-decimal space-y-2 pl-6 text-sm text-muted-foreground"><li>Register your clinic and main branch, and name the responsible veterinarian.</li><li>Upload your practice registration or licence documents.</li><li>The PetCare team reviews them, usually after checking public registers.</li><li>Once verified, your profile appears in search and owners can book.</li></ol>
      </Section>
    </>
  );
}

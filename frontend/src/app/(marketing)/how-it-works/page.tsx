import type { Metadata } from 'next';
import Link from 'next/link';
import { Hero, Section } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'How it works · PetCare', description: 'From creating a pet profile to booking a vet and sharing records.' };
const STEPS = [
  ['Create your account', 'Sign up with email or Google and verify your email address.'],
  ['Add your pets', 'Enter what you know: species, breed, age, weight, microchip, allergies and conditions. You can add more later.'],
  ['Bring in their history', 'Upload past vaccination certificates, reports and documents. They’re marked as owner-entered until a clinic verifies them.'],
  ['Find a verified clinic', 'Search by location, service and species, and compare doctors, opening hours and verified reviews.'],
  ['Book a real slot', 'Pick a time from the doctor’s actual availability. The clinic confirms and you get reminders.'],
  ['Share records with consent', 'Choose whether the clinic sees your pet’s full history. You can change or revoke this at any time.'],
  ['After the visit', 'Signed consultation notes, prescriptions and lab results appear in your pet’s timeline, and medication reminders start automatically.'],
  ['Share the care', 'Invite family or a pet sitter with only the access they need, for as long as they need it.'],
];

export default function HowItWorksPage() {
  return (
    <>
      <Hero eyebrow="How it works" title="From first profile to follow-up visit" intro="PetCare follows your pet through everyday care and every visit to the vet." />
      <Section title="Step by step"><ol className="space-y-4">{STEPS.map(([t, d], i) => <li key={t} className="flex gap-4"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span><div><p className="font-semibold">{t}</p><p className="text-sm text-muted-foreground">{d}</p></div></li>)}</ol>
        <p className="mt-8 text-sm text-muted-foreground">Run a clinic? See <Link className="text-primary hover:underline" href="/for-clinics">PetCare for clinics</Link>.</p></Section>
    </>
  );
}

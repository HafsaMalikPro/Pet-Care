import { Building2, LifeBuoy, Mail, Siren } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { OPERATOR } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'Contact · PetCare', description: 'Get help with PetCare, register a clinic or reach the team.' };
export default function ContactPage() {
  const cards = [
    { icon: Siren, title: 'Pet emergency', body: 'PetCare can’t help in an emergency. Contact your veterinarian or the nearest emergency clinic now.', link: { href: '/clinics', label: 'Find a clinic' } },
    { icon: LifeBuoy, title: 'Help with your account', body: 'Browse the help centre, or sign in and open a support request. We reply by email and in the app.', link: { href: '/support', label: 'Open a support request' } },
    { icon: Building2, title: 'Clinics', body: 'Register your practice and get verified to accept online bookings.', link: { href: '/register-clinic', label: 'Register a clinic' } },
  ];
  return (
    <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Contact</h1>
      <div className="mt-8 grid gap-5 md:grid-cols-3">{cards.map((c) => <div key={c.title} className="flex flex-col rounded-xl border bg-surface p-5"><c.icon className="h-6 w-6 text-primary" /><h2 className="mt-3 font-semibold">{c.title}</h2><p className="mt-1.5 flex-1 text-sm text-muted-foreground">{c.body}</p><Link href={c.link.href} className="mt-4 text-sm font-medium text-primary hover:underline">{c.link.label} →</Link></div>)}</div>
      {OPERATOR.email && <p className="mt-8 flex items-center gap-2 text-sm"><Mail className="h-4 w-4 text-muted-foreground" /> Other enquiries: <a className="text-primary underline" href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a></p>}
      <p className="mt-4 text-sm text-muted-foreground">Looking for answers first? Visit the <Link className="text-primary hover:underline" href="/help">help centre</Link>.</p>
    </div>
  );
}

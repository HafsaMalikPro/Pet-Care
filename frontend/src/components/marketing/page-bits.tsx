import { Check } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export function Hero({ eyebrow, title, intro, cta }: { eyebrow?: string; title: string; intro: string; cta?: { href: string; label: string }[] }) {
  return (
    <section className="border-b bg-gradient-to-b from-primary-soft/50 to-transparent">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        {eyebrow && <p className="text-sm font-medium text-primary">{eyebrow}</p>}
        <h1 className="mt-2 max-w-3xl text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{intro}</p>
        {cta && <div className="mt-8 flex flex-wrap gap-3">{cta.map((c, i) => <Button key={c.href} asChild size="lg" variant={i ? 'outline' : 'default'}><Link href={c.href}>{c.label}</Link></Button>)}</div>}
      </div>
    </section>
  );
}

export function FeatureGrid({ items }: { items: { icon: React.ComponentType<{ className?: string }>; title: string; points: string[] }[] }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((f) => (
        <div key={f.title} className="rounded-xl border bg-surface p-5">
          <f.icon className="h-6 w-6 text-primary" />
          <h3 className="mt-3 font-semibold">{f.title}</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">{f.points.map((p) => <li key={p} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{p}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

export function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6"><h2 className="text-2xl font-semibold tracking-tight">{title}</h2>{intro && <p className="mt-2 max-w-2xl text-muted-foreground">{intro}</p>}<div className="mt-6">{children}</div></section>;
}

export function Prose({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 leading-relaxed sm:px-6 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">{children}</div>;
}

/** Operator identity for legal pages comes from deployment config, never hard-coded. */
export const OPERATOR = { name: process.env.NEXT_PUBLIC_LEGAL_ENTITY ?? null, email: process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? null, address: process.env.NEXT_PUBLIC_LEGAL_ADDRESS ?? null };
export function OperatorNotice() {
  if (OPERATOR.name && OPERATOR.email) return <p className="rounded-md border bg-muted p-3 text-sm">This service is operated by <strong>{OPERATOR.name}</strong>{OPERATOR.address ? `, ${OPERATOR.address}` : ''}. Contact: <a className="text-primary underline" href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>.</p>;
  return <p className="rounded-md border border-warning/25 bg-warning-soft p-3 text-sm" role="note">The operator of this PetCare deployment has not configured its legal entity and contact details yet (<code>NEXT_PUBLIC_LEGAL_ENTITY</code>, <code>NEXT_PUBLIC_CONTACT_EMAIL</code>). This document describes how the PetCare software handles data and must be reviewed for the laws that apply before public launch.</p>;
}

'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Printer } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Logo } from '@/components/layout/app-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/format';

type Src = { source?: string; verification?: string };
interface VetSummary {
  generatedAt: string; isDemo: boolean; label: string | null; expiresAt: string; scope?: 'SUMMARY' | 'VACCINATIONS';
  sharedBy: { name: string | null; email?: string; phone?: string | null };
  pet: { name: string; species: string; breed: string | null; gender: string | null; dateOfBirth: string | null; weightKg: number | null; color: string | null; neuterStatus?: string | null };
  identifiers: { type: string; value: string }[];
  allergies: (Src & { allergen: string; reaction: string | null; severity: string | null })[];
  conditions: (Src & { name: string; status: string; diagnosedAt: string | null })[];
  vaccinations: (Src & { vaccine: string; administeredAt: string; nextDueAt: string | null; clinic: string | null })[];
  prescriptions: (Src & { issuedAt: string; status: string; prescriber: string | null; clinic: string | null; items: { medication: string; strength: string | null; dosage: string | null }[] })[];
  consultations: { date: string; clinic: string; veterinarian: string; chiefComplaint: string | null; assessment: string | null; plan: string | null }[];
  labResults: (Src & { date: string; laboratory: string | null; values: { analyte: string; value: string; unit: string | null; referenceLow: number | null; referenceHigh: number | null; flag?: string | null }[] })[];
  weights: { date: string; weightKg: number }[];
  records: (Src & { date: string; type: string; title: string; clinic: string | null; summary: string | null })[];
  documents: { id?: string; title: string; category: string; uploadedAt: string; source: string; fileName?: string | null }[];
  includeDocuments?: boolean;
  emergencyContacts: { name: string; phone: string; relationship: string | null }[];
}

const origin = (x: Src) => (x.source === 'CLINIC' || x.verification === 'VERIFIED' ? <Badge tone="success">Clinic-verified</Badge> : <Badge tone="neutral">Owner-entered</Badge>);
const Section = ({ title, children, empty }: { title: string; children: React.ReactNode; empty: boolean }) => (
  <Card className="break-inside-avoid"><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="text-sm">{empty ? <p className="text-muted-foreground">None recorded.</p> : children}</CardContent></Card>
);

export default function SharedSummaryPage() {
  const { token } = useParams<{ token: string }>();
  const [blocked, setBlocked] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['shared', token], queryFn: () => api.get<VetSummary>(`/shared/${token}`), retry: false });
  if (q.isLoading) return <main className="mx-auto max-w-4xl px-4 py-10"><CardSkeleton rows={8} /></main>;
  if (q.isError || !q.data) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <Logo />
        <h1 className="mt-6 text-xl font-semibold">{gone ? 'This link is not available' : 'We couldn’t load this summary'}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{gone ? 'It may have expired or been revoked by the pet’s owner. Ask them for a new link.' : 'Please try again in a moment.'}</p>
      </main>
    );
  }
  // Vaccination proof links carry only identity and vaccinations; other sections are absent, not empty.
  const proof = q.data.scope === 'VACCINATIONS';
  /** Short-lived signed link per opening; the owner sees each one in their access log. */
  const openShared = async (documentId: string) => {
    setDocError(null);
    try {
      const { url } = await api.get<{ url: string }>(`/shared/${token}/documents/${documentId}`);
      const w = window.open(url, '_blank');
      if (w) w.opener = null; else setBlocked(url); // popup blocked: offer a direct link
    } catch {
      setDocError('This document is no longer available through this link.');
    }
  };
  const s = { allergies: [], conditions: [], prescriptions: [], consultations: [], labResults: [], weights: [], records: [], documents: [], emergencyContacts: [], ...(q.data as Partial<VetSummary>) } as VetSummary;
  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-8 print:py-0">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Logo />
          <h1 className="mt-4 text-2xl font-semibold" data-testid="shared-pet-name">{s.pet.name}</h1>
          <p className="text-sm text-muted-foreground">{[s.pet.species, s.pet.breed, s.pet.gender?.toLowerCase(), s.pet.dateOfBirth && `born ${fmtDate(s.pet.dateOfBirth)}`, s.pet.weightKg != null && `${s.pet.weightKg} kg`].filter(Boolean).join(' · ')}</p>
          {s.identifiers.length > 0 && <p className="text-xs text-muted-foreground">{s.identifiers.map((i) => `${i.type.replace(/_/g, ' ').toLowerCase()}: ${i.value}`).join(' · ')}</p>}
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <p>Shared by {s.sharedBy.name ?? 'the owner'}{s.label ? ` for ${s.label}` : ''}</p>
          {s.sharedBy.email && <p>{s.sharedBy.email}{s.sharedBy.phone ? ` · ${s.sharedBy.phone}` : ''}</p>}
          <p>Link expires {fmtDate(s.expiresAt)} · generated {fmtDate(s.generatedAt)}</p>
          <Button size="sm" variant="outline" className="mt-2 print:hidden" onClick={() => window.print()}><Printer /> Print</Button>
        </div>
      </header>
      {s.isDemo && <p className="rounded-md bg-accent-soft p-2 text-sm">Demonstration record: fictional data.</p>}
      <p className="text-xs text-muted-foreground">Read-only summary from PetCare. “Clinic-verified” entries were recorded by a veterinary clinic on PetCare; “Owner-entered” entries were added by the owner and have not been verified.</p>

      {proof && <h2 className="text-lg font-semibold" data-testid="vaccination-proof">Vaccination record</h2>}
      {proof ? (
        <Section title="Vaccinations" empty={!s.vaccinations.length}><ul className="divide-y">{s.vaccinations.map((v, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span><span className="font-medium">{v.vaccine}</span> <span className="text-xs text-muted-foreground">{fmtDate(v.administeredAt)}{v.clinic ? ` · ${v.clinic}` : ''}{v.nextDueAt ? ` · valid until / next due ${fmtDate(v.nextDueAt)}` : ''}</span></span>{origin(v)}</li>)}</ul></Section>
      ) : (<>
      <Card className="border-danger/40" data-testid="shared-allergies">
        <CardHeader><CardTitle className="flex items-center gap-2 text-danger"><AlertTriangle className="h-4 w-4" aria-hidden />Allergies</CardTitle></CardHeader>
        <CardContent className="text-sm">{!s.allergies.length ? <p className="text-muted-foreground">No known allergies recorded.</p> : <ul className="space-y-1">{s.allergies.map((a, i) => <li key={i} className="flex flex-wrap items-center gap-2"><span className="font-medium">{a.allergen}</span>{a.severity && <span className="text-xs">({a.severity.toLowerCase()})</span>}{a.reaction && <span className="text-xs text-muted-foreground">{a.reaction}</span>}{origin(a)}</li>)}</ul>}</CardContent>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Conditions" empty={!s.conditions.length}><ul className="space-y-1">{s.conditions.map((c, i) => <li key={i} className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.name}</span><span className="text-xs text-muted-foreground">{c.status.toLowerCase()}{c.diagnosedAt ? ` · since ${fmtDate(c.diagnosedAt)}` : ''}</span>{origin(c)}</li>)}</ul></Section>
        <Section title="Current and recent medications" empty={!s.prescriptions.length}><ul className="space-y-2">{s.prescriptions.slice(0, 12).map((p, i) => <li key={i}><p className="font-medium">{p.items.map((it) => [it.medication, it.strength].filter(Boolean).join(' ')).join(', ')} <span className="text-xs font-normal text-muted-foreground">({p.status.toLowerCase()})</span></p><p className="text-xs text-muted-foreground">{p.items.map((it) => it.dosage).filter(Boolean).join('; ')}{p.prescriber ? ` · ${p.prescriber}` : ''}{p.clinic ? `, ${p.clinic}` : ''} · {fmtDate(p.issuedAt)}</p></li>)}</ul></Section>
      </div>
      <Section title="Vaccinations" empty={!s.vaccinations.length}><ul className="divide-y">{s.vaccinations.map((v, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span><span className="font-medium">{v.vaccine}</span> <span className="text-xs text-muted-foreground">{fmtDate(v.administeredAt)}{v.clinic ? ` · ${v.clinic}` : ''}{v.nextDueAt ? ` · next due ${fmtDate(v.nextDueAt)}` : ''}</span></span>{origin(v)}</li>)}</ul></Section>
      <Section title="Visits" empty={!s.consultations.length}><ul className="space-y-3">{s.consultations.slice(0, 15).map((c, i) => <li key={i}><p className="font-medium">{fmtDate(c.date)} · {c.clinic} · {c.veterinarian}</p>{c.chiefComplaint && <p className="text-xs">Reason: {c.chiefComplaint}</p>}{c.assessment && <p className="text-xs">Assessment: {c.assessment}</p>}{c.plan && <p className="text-xs">Plan: {c.plan}</p>}</li>)}</ul></Section>
      <Section title="Lab results" empty={!s.labResults.length}><ul className="space-y-3">{s.labResults.slice(0, 10).map((r, i) => <li key={i}><p className="flex items-center gap-2 font-medium">{fmtDate(r.date)}{r.laboratory ? ` · ${r.laboratory}` : ''} {origin(r)}</p><table className="mt-1 w-full text-xs"><tbody>{r.values.map((v, j) => <tr key={j} className="border-t"><td className="py-0.5 pr-2">{v.analyte}</td><td className="pr-2 font-medium">{v.value} {v.unit}</td><td className="text-muted-foreground">{v.referenceLow != null || v.referenceHigh != null ? `ref ${v.referenceLow ?? ''}–${v.referenceHigh ?? ''}` : ''}</td></tr>)}</tbody></table></li>)}</ul></Section>
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Weight" empty={!s.weights.length}><ul className="space-y-0.5 text-xs">{s.weights.slice(0, 10).map((w, i) => <li key={i}>{fmtDate(w.date)}: <span className="font-medium">{w.weightKg} kg</span></li>)}</ul></Section>
        <Section title="Other records and documents" empty={!s.records.length && !s.documents.length}><ul className="space-y-1 text-xs">{s.records.slice(0, 15).map((r, i) => <li key={`r${i}`}>{fmtDate(r.date)} · <span className="font-medium">{r.title}</span>{r.clinic ? ` · ${r.clinic}` : ''}</li>)}{s.documents.slice(0, 30).map((d, i) => <li key={`d${i}`} className="flex flex-wrap items-center gap-2">{fmtDate(d.uploadedAt)} · {d.title} <span className="text-muted-foreground">({d.category.replace(/_/g, ' ').toLowerCase()}{d.id ? '' : '; ask the owner for a copy'})</span>{d.id && <button type="button" className="font-medium text-primary underline print:hidden" onClick={() => void openShared(d.id!)}>Open</button>}</li>)}</ul></Section>
      </div>
      </>)}
      {(blocked || docError) && <p role="status" className="text-sm">{docError ?? <>Your browser blocked the new tab. <a className="font-medium text-primary underline" href={blocked!} target="_blank" rel="noreferrer noopener">Open the document</a> (link valid for a few minutes).</>}</p>}
      {s.emergencyContacts.length > 0 && <Section title="Emergency contacts" empty={false}><ul className="text-xs">{s.emergencyContacts.map((c, i) => <li key={i}>{c.name}{c.relationship ? ` (${c.relationship})` : ''}: {c.phone}</li>)}</ul></Section>}
      <footer className="pb-8 pt-2 text-center text-xs text-muted-foreground print:hidden">Shared securely with <Link href="/" className="hover:underline">PetCare</Link>. This link stops working when it expires or the owner revokes it.</footer>
    </main>
  );
}

'use client';
import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarPlus, Globe, Mail, MapPin, Phone, Siren, Stethoscope, Video } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Rating, VerifiedBadge } from '@/components/clinics/clinic-bits';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { fmtDate, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { DAY_NAMES, type ClinicProfile } from '@/types/clinic';

/** Lets a signed-in user report an abusive or fake review to PetCare moderators. */
function ReportReview({ reviewId, slug }: { reviewId: string; slug: string }) {
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  if (!me) return <Link href={`/login?next=${encodeURIComponent(`/clinics/${slug}`)}`} className="text-xs text-muted-foreground hover:underline">Report</Link>;
  return (
    <>
      <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => setOpen(true)}>Report</button>
      <QuickFormDialog open={open} onOpenChange={setOpen} title="Report this review" description="PetCare moderators review every report. The author is not told who reported it." submitLabel="Send report"
        fields={[{ name: 'text', label: 'What is wrong with this review?', type: 'textarea', required: true }]}
        onSubmit={async (v) => { if (v.text.trim().length < 3) throw new Error('Please describe the problem'); await api.post(`/reviews/${reviewId}/report`, { text: v.text.trim() }); toast.success('Thank you. Our moderators will look at it.'); }} />
    </>
  );
}

export default function ClinicProfilePage() {
  const { slug } = useParams<{ slug: string }>();
  const q = useQuery({ queryKey: ['clinic-profile', slug], queryFn: () => api.get<ClinicProfile>(`/clinics/${slug}`) });
  if (q.isLoading) return <div className="mx-auto max-w-6xl space-y-4 px-4 py-10"><CardSkeleton rows={3} /><CardSkeleton rows={6} /></div>;
  if (q.isError || !q.data) return <div className="mx-auto max-w-6xl px-4 py-10"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const c = q.data;
  const byCategory = c.services.reduce<Record<string, typeof c.services>>((acc, s) => ((acc[s.category] ??= []).push(s), acc), {});
  const book = `/appointments/new?clinic=${c.id}`;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {c.coverUrl && <img src={c.coverUrl} alt="" className="mb-6 h-48 w-full rounded-xl object-cover" />}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary-soft text-primary">{c.logoUrl ? <img src={c.logoUrl} alt="" className="h-full w-full object-cover" /> : <Building2 className="h-7 w-7" />}</span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2"><VerifiedBadge verified={c.verified} />{c.isDemo && <DemoBadge />}{c.emergencyServices && <Badge tone="danger"><Siren className="h-3 w-3" /> Emergency services</Badge>}<Rating value={c.ratingAverage} count={c.ratingCount} /></div>
          </div>
        </div>
        {c.verified ? <Button asChild size="lg"><Link href={book}><CalendarPlus /> Book appointment</Link></Button> : <p className="max-w-xs text-sm text-muted-foreground">Online booking opens once this clinic completes verification. Contact them directly.</p>}
      </div>
      {c.description && <p className="mt-5 max-w-3xl text-muted-foreground">{c.description}</p>}
      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Services & consultation charges</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              {Object.entries(byCategory).map(([cat, list]) => (
                <div key={cat}><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{cat}</p>
                  <ul className="divide-y">{list.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div><p className="font-medium">{s.name} {s.consultationType === 'VIRTUAL' && <Badge tone="info" className="ml-1"><Video className="h-3 w-3" /> Video</Badge>}</p><p className="text-xs text-muted-foreground">{s.durationMinutes} min · {s.supportedSpecies.map(titleCase).join(', ')}{s.description ? ` · ${s.description}` : ''}</p></div>
                      <div className="flex items-center gap-3"><span className="font-medium">{money(s.price, c.currency)}</span>{c.verified && s.onlineBookable && <Button size="sm" variant="outline" asChild><Link href={`${book}&service=${s.id}`}>Book</Link></Button>}</div>
                    </li>
                  ))}</ul>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Prices are set by the clinic and may change after examination; additional treatment is quoted separately.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Veterinarians</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {c.doctors.map((d) => (
                <Link key={d.id} href={`/doctors/${d.id}`} className="flex gap-3 rounded-lg border p-3 hover:border-primary/40">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary">{d.photoUrl ? <img src={d.photoUrl} alt="" className="h-full w-full object-cover" /> : <Stethoscope className="h-5 w-5 text-secondary-foreground" />}</span>
                  <div className="min-w-0 text-sm"><p className="font-medium">{d.displayName}</p><p className="truncate text-xs text-muted-foreground">{d.specializations.join(', ') || 'General practice'}</p><p className="text-xs text-muted-foreground">{d.languages.join(', ')}</p>{d.licenseVerified && <Badge tone="success" className="mt-1">License verified</Badge>}</div>
                </Link>
              ))}
              {!c.doctors.length && <p className="text-sm text-muted-foreground">No veterinarians listed yet.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Reviews</CardTitle></CardHeader>
            <CardContent>
              {!c.reviews.length ? <p className="text-sm text-muted-foreground">No reviews yet. Only owners with a completed appointment can leave a verified review.</p> : (
                <ul className="divide-y">{c.reviews.map((r) => (
                  <li key={r.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2"><Rating value={r.rating} count={1} />{r.verified && <Badge tone="success">Verified appointment</Badge>}<span className="text-xs text-muted-foreground">{r.author} · {fmtDate(r.createdAt)}{r.doctor ? ` · ${r.doctor}` : ''}</span></div>
                    {r.title && <p className="mt-1 font-medium">{r.title}</p>}<p className="mt-1">{r.body}</p>
                    {r.clinicResponse && <div className="mt-2 rounded-md bg-muted p-2.5 text-xs"><span className="font-semibold">Response from the clinic: </span>{r.clinicResponse}</div>}
                    <div className="mt-1.5"><ReportReview reviewId={r.id} slug={slug} /></div>
                  </li>
                ))}</ul>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Contact</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
            <p className="flex gap-2"><Phone className="h-4 w-4 text-muted-foreground" /><a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a></p>
            <p className="flex gap-2"><Mail className="h-4 w-4 text-muted-foreground" /><a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a></p>
            {c.website && <p className="flex gap-2"><Globe className="h-4 w-4 text-muted-foreground" /><a href={c.website} target="_blank" rel="noopener noreferrer" className="hover:underline">{c.website.replace(/^https?:\/\//, '')}</a></p>}
          </CardContent></Card>
          {c.branches.map((b) => (
            <Card key={b.id}><CardHeader><div><CardTitle>{b.name}</CardTitle><p className="mt-0.5 flex gap-1 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{[b.addressLine1, b.city, b.postalCode].filter(Boolean).join(', ')}</p></div><Badge tone={b.openNow ? 'success' : 'neutral'}>{b.openNow ? 'Open' : 'Closed'}</Badge></CardHeader>
              <CardContent className="space-y-2">
                <ul className="space-y-0.5 text-sm">{b.openingHours.map((h) => <li key={h.dayOfWeek} className="flex justify-between"><span className="text-muted-foreground">{DAY_NAMES[h.dayOfWeek]}</span><span>{h.isClosed || !h.opensAt ? 'Closed' : `${h.opensAt}–${h.closesAt}`}</span></li>)}</ul>
                <p className="text-xs text-muted-foreground">Times shown in {b.timezone}.{b.emergencyAvailable ? ' Emergency care available.' : ''}</p>
                {b.latitude != null && b.longitude != null && <a className="text-xs text-primary hover:underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${b.latitude}&mlon=${b.longitude}#map=16/${b.latitude}/${b.longitude}`}>View on map</a>}
              </CardContent></Card>
          ))}
          {c.facilities.length > 0 && <Card><CardHeader><CardTitle>Facilities</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-1.5">{c.facilities.map((f) => <Badge key={f}>{f}</Badge>)}</CardContent></Card>}
          {c.policies && <Card><CardHeader><CardTitle>Clinic policies</CardTitle></CardHeader><CardContent><p className="whitespace-pre-wrap text-sm text-muted-foreground">{c.policies}</p></CardContent></Card>}
        </div>
      </div>
    </div>
  );
}

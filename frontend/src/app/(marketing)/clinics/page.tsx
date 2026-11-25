'use client';
import { useQuery } from '@tanstack/react-query';
import { Building2, Clock, LocateFixed, MapPin, Search, Siren } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Rating, VerifiedBadge } from '@/components/clinics/clinic-bits';
import { DemoBadge, Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { Pagination } from '@/components/ui/table';
import { useSpecies } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDateTime, money } from '@/lib/format';
import type { ClinicCard } from '@/types/clinic';

const SERVICE_CATS = ['Consultation', 'Vaccination', 'Dental', 'Surgery', 'Diagnostics', 'Laboratory', 'Imaging', 'Grooming', 'Emergency', 'Wellness', 'Telehealth'];

function Directory() {
  const params = useSearchParams();
  const router = useRouter();
  const species = useSpecies();
  const get = (k: string) => params.get(k) ?? '';
  const [q, setQ] = useState(get('q'));
  const [geoError, setGeoError] = useState<string | null>(null);
  const filters = Object.fromEntries(params.entries());
  const page = Number(filters.page ?? 1);
  const res = useQuery({ queryKey: ['directory', filters], queryFn: () => api.list<ClinicCard>('/clinics', { query: { pageSize: 12, ...filters } }) });
  const set = (patch: Record<string, string | undefined>) => {
    const n = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    if (!('page' in patch)) n.delete('page');
    router.replace(`/clinics?${n.toString()}`, { scroll: false });
  };
  const nearMe = () => {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError('Location is not available in this browser.');
    navigator.geolocation.getCurrentPosition((p) => set({ lat: p.coords.latitude.toFixed(4), lng: p.coords.longitude.toFixed(4), radiusKm: get('radiusKm') || '25' }), () => setGeoError('Location permission was denied. Search by city instead.'), { timeout: 10_000 });
  };
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Find a veterinary clinic</h1>
      <p className="mt-2 text-muted-foreground">Search clinics worldwide, compare services and prices, and book available appointments.</p>
      <form className="mt-6 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); set({ q: q || undefined }); }}>
        <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="h-11 pl-9" placeholder="Clinic name, city or treatment" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clinics" /></div>
        <Button type="submit" size="lg">Search</Button>
        <Button type="button" variant="outline" size="lg" onClick={nearMe}><LocateFixed /> Near me</Button>
      </form>
      {geoError && <p role="alert" className="mt-2 text-sm text-danger">{geoError}</p>}
      <div className="mt-8 grid gap-8 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-4" aria-label="Filters">
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-country">Country</label><Input id="f-country" placeholder="e.g. GB" maxLength={2} defaultValue={get('country')} onBlur={(e) => set({ country: e.target.value.toUpperCase() || undefined })} /></div>
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-city">City</label><Input id="f-city" defaultValue={get('city')} onBlur={(e) => set({ city: e.target.value || undefined })} /></div>
          {get('lat') && <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-radius">Distance</label><Select id="f-radius" value={get('radiusKm') || '25'} onChange={(e) => set({ radiusKm: e.target.value })}>{['5', '10', '25', '50', '100'].map((r) => <option key={r} value={r}>Within {r} km</option>)}</Select><button className="mt-1 text-xs text-primary" onClick={() => set({ lat: undefined, lng: undefined, radiusKm: undefined })}>Clear location</button></div>}
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-species">Species</label><Select id="f-species" value={get('species')} onChange={(e) => set({ species: e.target.value || undefined })}><option value="">Any</option>{species.data?.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select></div>
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-service">Service</label><Select id="f-service" value={get('service')} onChange={(e) => set({ service: e.target.value || undefined })}><option value="">Any</option>{SERVICE_CATS.map((c) => <option key={c} value={c}>{c}</option>)}</Select></div>
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-spec">Veterinary specialty</label><Input id="f-spec" placeholder="e.g. Dentistry" defaultValue={get('specialty')} onBlur={(e) => set({ specialty: e.target.value || undefined })} /></div>
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-rating">Rating</label><Select id="f-rating" value={get('minRating')} onChange={(e) => set({ minRating: e.target.value || undefined })}><option value="">Any</option><option value="4">4+ stars</option><option value="3">3+ stars</option></Select></div>
          <div><label className="text-xs font-semibold text-muted-foreground" htmlFor="f-price">Max consultation price</label><Input id="f-price" type="number" min={0} defaultValue={get('maxPrice')} onBlur={(e) => set({ maxPrice: e.target.value || undefined })} /></div>
          {[['emergency', 'Emergency services'], ['openNow', 'Open now'], ['onlineBooking', 'Online booking'], ['includeUnverified', 'Include unverified listings']].map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={get(k) === 'true'} onCheckedChange={(c) => set({ [k]: c === true ? 'true' : undefined })} />{l}</label>
          ))}
        </aside>
        <section aria-live="polite">
          {res.isLoading ? <div className="grid gap-4 md:grid-cols-2"><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>
            : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} />
            : !res.data?.data.length ? <EmptyState icon={Building2} title="No clinics match your search" description="Try a wider area, fewer filters or including unverified listings." />
            : (
              <>
                <p className="mb-3 text-sm text-muted-foreground">{res.data.meta.total} clinic{res.data.meta.total === 1 ? '' : 's'}</p>
                <div className="grid gap-4 md:grid-cols-2">
                  {res.data.data.map((c) => (
                    <article key={c.id} className="relative flex flex-col rounded-xl border bg-surface p-5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-md">
                      <div className="flex items-start gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary-soft text-primary">{c.logoUrl ? <img src={c.logoUrl} alt="" className="h-full w-full object-cover" /> : <Building2 className="h-5 w-5" />}</span>
                        <div className="min-w-0 flex-1">
                          <h2 className="font-semibold"><Link href={`/clinics/${c.slug}`} className="after:absolute after:inset-0">{c.name}</Link></h2>
                          <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{c.address ?? c.city}{c.distanceKm != null ? ` · ${c.distanceKm} km` : ''}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2"><VerifiedBadge verified={c.verified} />{c.isDemo && <DemoBadge />}{c.emergencyServices && <Badge tone="danger"><Siren className="h-3 w-3" /> Emergency</Badge>}<Badge tone={c.openNow ? 'success' : 'neutral'}><Clock className="h-3 w-3" /> {c.openNow ? 'Open now' : 'Closed now'}</Badge></div>
                      <div className="mt-3 flex items-center justify-between text-sm"><Rating value={c.ratingAverage} count={c.ratingCount} />{c.priceRange && <span className="text-muted-foreground">{money(c.priceRange.min, c.currency)}–{money(c.priceRange.max, c.currency)}</span>}</div>
                      {c.specialties.length > 0 && <p className="mt-2 line-clamp-1 text-xs text-muted-foreground">{c.specialties.join(' · ')}</p>}
                      <p className="mt-auto pt-3 text-sm">{c.nextAvailable ? <span className="text-success">Next available: {fmtDateTime(c.nextAvailable)}</span> : <span className="text-muted-foreground">No online slots in the next 2 weeks</span>}</p>
                    </article>
                  ))}
                </div>
                <div className="mt-4 rounded-lg border bg-surface"><Pagination meta={res.data.meta} onPage={(p) => set({ page: String(p) })} /></div>
              </>
            )}
          {page === 1 && res.data && <p className="mt-6 text-xs text-muted-foreground">Verified clinics have confirmed their legal registration with PetCare. Unverified listings are shown only when you include them.</p>}
        </section>
      </div>
    </div>
  );
}
export default function ClinicsPage() {
  return <Suspense><Directory /></Suspense>;
}

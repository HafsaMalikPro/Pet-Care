'use client';
import { useQuery } from '@tanstack/react-query';
import { Search, Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Rating } from '@/components/clinics/clinic-bits';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Pagination } from '@/components/ui/table';
import { useSpecies } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import type { DoctorCard } from '@/types/clinic';

export default function DoctorsPage() {
  const species = useSpecies();
  const [form, setForm] = useState({ q: '', specialty: '', city: '', species: '', consultationType: '' });
  const [query, setQuery] = useState({ ...form, page: 1 });
  const res = useQuery({ queryKey: ['doctors', query], queryFn: () => api.list<DoctorCard>('/doctors', { query: { ...query, pageSize: 12 } }) });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Find a veterinarian</h1>
      <p className="mt-2 text-muted-foreground">Licenses are only shown as verified after PetCare checks them against the relevant country’s rules.</p>
      <form className="mt-6 grid gap-2 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); setQuery({ ...form, page: 1 }); }}>
        <div className="relative sm:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Name or clinic" value={form.q} onChange={set('q')} aria-label="Search" /></div>
        <Input placeholder="Specialty" value={form.specialty} onChange={set('specialty')} aria-label="Specialty" />
        <Input placeholder="City" value={form.city} onChange={set('city')} aria-label="City" />
        <Select value={form.species} onChange={set('species')} aria-label="Species"><option value="">Any species</option>{species.data?.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select>
        <div className="flex gap-2"><Select value={form.consultationType} onChange={set('consultationType')} aria-label="Consultation type"><option value="">Any type</option><option value="IN_PERSON">In person</option><option value="VIRTUAL">Video</option><option value="HOME_VISIT">Home visit</option></Select><Button type="submit">Search</Button></div>
      </form>
      <div className="mt-8">
        {res.isLoading ? <div className="grid gap-4 md:grid-cols-3"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data?.data.length ? <EmptyState icon={Stethoscope} title="No veterinarians found" /> : (
          <>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{res.data.data.map((d) => (
              <article key={d.id} className="relative rounded-xl border bg-surface p-5 shadow-[var(--shadow-card)] hover:shadow-md">
                <div className="flex gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary">{d.photoUrl ? <img src={d.photoUrl} alt="" className="h-full w-full object-cover" /> : <Stethoscope className="h-5 w-5 text-secondary-foreground" />}</span>
                  <div className="min-w-0"><h2 className="font-semibold"><Link href={`/doctors/${d.id}`} className="after:absolute after:inset-0">{d.displayName}</Link></h2><p className="text-sm text-muted-foreground">{d.clinic?.name}{d.clinic?.city ? ` · ${d.clinic.city}` : ''}</p></div></div>
                <p className="mt-3 text-sm">{d.specializations.join(', ') || 'General practice'}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2"><Rating value={d.ratingAverage} count={d.ratingCount} />{d.licenseVerified && <Badge tone="success">License verified</Badge>}{d.consultationTypes.includes('VIRTUAL') && <Badge tone="info">Video</Badge>}{d.clinic?.isDemo && <DemoBadge />}</div>
              </article>
            ))}</div>
            <div className="mt-4 rounded-lg border bg-surface"><Pagination meta={res.data.meta} onPage={(p) => setQuery((q) => ({ ...q, page: p }))} /></div>
          </>
        )}
      </div>
    </div>
  );
}

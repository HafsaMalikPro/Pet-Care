'use client';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Rating } from '@/components/clinics/clinic-bits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { DAY_NAMES, type DoctorCard } from '@/types/clinic';

type DoctorDetail = DoctorCard & { clinic: { id: string; name: string; slug: string; verificationStatus: string }; schedule: { dayOfWeek: number; startTime: string; endTime: string; branch: { id: string; name: string; city: string } }[]; reviews: { id: string; rating: number; body: string; createdAt: string; verified: boolean; author: string }[] };

export default function DoctorPage() {
  const { doctorId } = useParams<{ doctorId: string }>();
  const q = useQuery({ queryKey: ['doctor', doctorId], queryFn: () => api.get<DoctorDetail>(`/doctors/${doctorId}`) });
  if (q.isLoading) return <div className="mx-auto max-w-4xl px-4 py-10"><CardSkeleton rows={6} /></div>;
  if (q.isError || !q.data) return <div className="mx-auto max-w-4xl px-4 py-10"><ErrorState error={q.error} /></div>;
  const d = q.data;
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4"><span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-secondary">{d.photoUrl ? <img src={d.photoUrl} alt="" className="h-full w-full object-cover" /> : <Stethoscope className="h-8 w-8 text-secondary-foreground" />}</span>
          <div><h1 className="text-2xl font-semibold">{d.displayName}</h1><Link href={`/clinics/${d.clinic.slug}`} className="text-sm text-primary hover:underline">{d.clinic.name}</Link><div className="mt-1 flex flex-wrap gap-2"><Rating value={d.ratingAverage} count={d.ratingCount} />{d.licenseVerified ? <Badge tone="success">License verified</Badge> : <Badge>License not yet verified by PetCare</Badge>}</div></div></div>
        {d.acceptsOnlineBooking && d.clinic.verificationStatus === 'VERIFIED' && <Button asChild size="lg"><Link href={`/appointments/new?clinic=${d.clinic.id}&doctor=${d.id}`}><CalendarPlus /> Book with {d.displayName.split(' ').slice(0, 2).join(' ')}</Link></Button>}
      </div>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Card><CardHeader><CardTitle>About</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          {d.bio && <p>{d.bio}</p>}
          <p><span className="text-muted-foreground">Specializations: </span>{d.specializations.join(', ') || 'General practice'}</p>
          <p><span className="text-muted-foreground">Qualifications: </span>{d.qualifications.join(', ') || '—'}</p>
          <p><span className="text-muted-foreground">Experience: </span>{d.experienceYears != null ? `${d.experienceYears} years` : '—'}</p>
          <p><span className="text-muted-foreground">Languages: </span>{d.languages.join(', ') || '—'}</p>
          <p><span className="text-muted-foreground">Consultation types: </span>{d.consultationTypes.map(titleCase).join(', ')}</p>
          <p><span className="text-muted-foreground">Treats: </span>{d.speciesTreated.map(titleCase).join(', ') || '—'}</p>
          {d.verifiedCredentials.length > 0 && <div><p className="text-muted-foreground">Verified credentials:</p><ul className="list-disc pl-5">{d.verifiedCredentials.map((c, i) => <li key={i}>{c.title}{c.country ? ` (${c.country})` : ''}</li>)}</ul></div>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Working schedule</CardTitle></CardHeader><CardContent>
          {!d.schedule.length ? <p className="text-sm text-muted-foreground">No regular schedule published.</p> : <ul className="space-y-1 text-sm">{d.schedule.map((s, i) => <li key={i} className="flex justify-between"><span className="text-muted-foreground">{DAY_NAMES[s.dayOfWeek]}</span><span>{s.startTime}–{s.endTime} · {s.branch.name}</span></li>)}</ul>}
        </CardContent></Card>
      </div>
      {d.reviews.length > 0 && <Card className="mt-6"><CardHeader><CardTitle>Reviews</CardTitle></CardHeader><CardContent><ul className="divide-y">{d.reviews.map((r) => <li key={r.id} className="py-2.5 text-sm"><div className="flex gap-2"><Rating value={r.rating} count={1} />{r.verified && <Badge tone="success">Verified appointment</Badge>}<span className="text-xs text-muted-foreground">{r.author} · {fmtDate(r.createdAt)}</span></div><p className="mt-1">{r.body}</p></li>)}</ul></CardContent></Card>}
    </div>
  );
}

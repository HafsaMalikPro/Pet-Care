'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { SlotPicker } from '@/components/appointments/slot-picker';
import { VerifiedBadge } from '@/components/clinics/clinic-bits';
import { PetAvatar } from '@/components/pets/pet-avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { usePets } from '@/features/pets/hooks';
import { useSession } from '@/hooks/use-session';
import { api, ApiError, errorMessage, newIdempotencyKey } from '@/lib/api';
import { fmtDateTime, money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Appointment, ClinicCard, ClinicProfile } from '@/types/clinic';
import type { MedicalDocument } from '@/types/domain';

const STEPS = ['Pet', 'Clinic', 'Service', 'Time', 'Details', 'Confirm'];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-2" aria-label="Booking steps">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium', i < step ? 'bg-success-soft text-success' : i === step ? 'bg-primary text-white' : 'bg-muted text-muted-foreground')}>
          {i < step ? <Check className="h-3 w-3" /> : <span>{i + 1}</span>}{s}
        </li>
      ))}
    </ol>
  );
}

function Wizard() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { me } = useSession();
  const pets = usePets();
  const [step, setStep] = useState(0);
  const [petId, setPetId] = useState<string | null>(params.get('pet'));
  const [clinicId, setClinicId] = useState<string | null>(params.get('clinic'));
  const [branchId, setBranchId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(params.get('service'));
  const [doctorId, setDoctorId] = useState<string>(params.get('doctor') ?? '');
  const [slot, setSlot] = useState<{ startAt: string; doctorIds: string[]; timezone: string } | null>(null);
  const [hold, setHold] = useState<{ holdId: string; expiresAt: string; doctorId: string } | null>(null);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [docs, setDocs] = useState<string[]>([]);
  const [share, setShare] = useState(false);
  const [search, setSearch] = useState('');
  const idemKey = useRef(newIdempotencyKey());

  const clinic = useQuery({ queryKey: ['clinic-profile', clinicId], queryFn: () => api.get<ClinicProfile>(`/clinics/${clinicId}`), enabled: Boolean(clinicId) });
  const results = useQuery({ queryKey: ['directory', 'booking', search], queryFn: () => api.list<ClinicCard>('/clinics', { query: { q: search || undefined, pageSize: 8, onlineBooking: true } }), enabled: step === 1 && !clinicId });
  const petDocs = useQuery({ queryKey: ['pets', petId, 'documents'], queryFn: () => api.get<MedicalDocument[]>(`/pets/${petId}/documents`), enabled: Boolean(petId) && step === 4 });
  const pet = pets.data?.find((p) => p.id === petId);
  const c = clinic.data;
  const branch = c?.branches.find((b) => b.id === (branchId ?? c.branches[0]?.id));
  const services = useMemo(() => c?.services.filter((s) => s.onlineBookable && (!pet || !s.supportedSpecies.length || s.supportedSpecies.includes(pet.species.code))) ?? [], [c, pet]);
  const service = services.find((s) => s.id === serviceId);
  const doctors = c?.doctors.filter((d) => d.acceptsOnlineBooking && (!service || d.consultationTypes.includes(service.consultationType))) ?? [];
  const chosenDoctor = c?.doctors.find((d) => d.id === (hold?.doctorId ?? doctorId));

  const reserve = useMutation({
    mutationFn: (s: { startAt: string }) => api.post<{ holdId: string; expiresAt: string; doctorId: string }>('/appointments/hold', { petId, clinicId, branchId: branch!.id, serviceId, doctorId: doctorId || undefined, startAt: s.startAt }),
    meta: { silent: true },
    onSuccess: (h) => { setHold(h); setStep(4); },
    onError: (e) => { toast.error(errorMessage(e)); qc.invalidateQueries({ queryKey: ['availability'] }); setSlot(null); },
  });
  const book = useMutation({
    mutationFn: () => api.post<Appointment>('/appointments', { petId, clinicId, branchId: branch!.id, serviceId, doctorId: hold?.doctorId ?? (doctorId || undefined), startAt: slot!.startAt, reason: reason || undefined, ownerNotes: notes || undefined, documentIds: docs.length ? docs : undefined, shareFullHistory: share, holdId: hold?.holdId }, { idempotencyKey: idemKey.current }),
    meta: { silent: true },
    onSuccess: (a) => { qc.invalidateQueries({ queryKey: ['appointments'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); toast.success('Booking sent to the clinic'); router.replace(`/appointments/${a.id}`); },
    onError: (e) => {
      if (e instanceof ApiError && (e.code === 'SLOT_UNAVAILABLE' || e.code === 'HOLD_EXPIRED')) { idemKey.current = newIdempotencyKey(); setHold(null); setSlot(null); setStep(3); qc.invalidateQueries({ queryKey: ['availability'] }); }
    },
  });

  if (me && !me.emailVerified) return <InlineAlert tone="warning" title="Verify your email to book">Use the link we emailed you, or resend it from the banner above.</InlineAlert>;
  const next = () => setStep((s) => s + 1);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Book an appointment" description={c ? `${c.name}${branch ? ` · ${branch.name}` : ''}` : 'Choose your pet, a clinic and a time.'} />
      <Stepper step={step} />
      <Card><CardContent className="pt-5">
        {step === 0 && (pets.isLoading ? <CardSkeleton /> : pets.isError ? <ErrorState error={pets.error} onRetry={() => pets.refetch()} /> : !pets.data?.length ? <EmptyState title="Add a pet first" action={<Button asChild><Link href="/pets/new">Add a pet</Link></Button>} /> : (
          <div className="grid gap-3 sm:grid-cols-2">{pets.data.filter((p) => p.status === 'ACTIVE').map((p) => (
            <button key={p.id} onClick={() => { setPetId(p.id); next(); }} className={cn('flex items-center gap-3 rounded-lg border p-3 text-left hover:border-primary/50 cursor-pointer', petId === p.id && 'border-primary bg-primary-soft')}>
              <PetAvatar pet={p} /><div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.species.name}</p></div>
            </button>
          ))}</div>
        ))}
        {step === 1 && (clinicId && c ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border p-3"><div><p className="font-medium">{c.name}</p><VerifiedBadge verified={c.verified} /></div><Button size="sm" variant="ghost" onClick={() => { setClinicId(null); setServiceId(null); setBranchId(null); setDoctorId(''); }}>Change</Button></div>
            {!c.verified && <InlineAlert tone="warning">This clinic isn’t verified yet and can’t accept online bookings.</InlineAlert>}
            {c.branches.length > 1 && <Field label="Branch" htmlFor="b-branch"><Select id="b-branch" value={branch?.id} onChange={(e) => setBranchId(e.target.value)}>{c.branches.map((b) => <option key={b.id} value={b.id}>{b.name}, {b.city}</option>)}</Select></Field>}
            <Button onClick={next} disabled={!c.verified}>Continue</Button>
          </div>
        ) : clinicId && clinic.isLoading ? <CardSkeleton /> : clinicId && clinic.isError ? <ErrorState error={clinic.error} onRetry={() => clinic.refetch()} /> : (
          <div className="space-y-3">
            <form onSubmit={(e) => { e.preventDefault(); results.refetch(); }} className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search clinics by name or city" value={search} onChange={(e) => setSearch(e.target.value)} /></form>
            {results.isLoading ? <CardSkeleton /> : results.isError ? <ErrorState error={results.error} onRetry={() => results.refetch()} /> : !results.data?.data.length ? <EmptyState icon={Building2} title="No clinics found" description="Search by name or city, or browse the directory." /> : results.data.data.map((r) => (
              <button key={r.id} onClick={() => setClinicId(r.id)} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/50 cursor-pointer">
                <div><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.address}</p></div><VerifiedBadge verified={r.verified} />
              </button>
            ))}
          </div>
        ))}
        {step === 2 && c && (
          <div className="space-y-4">
            {!services.length ? <EmptyState title={`No online-bookable services for ${pet?.species.name.toLowerCase()}s`} description="Contact the clinic to book by phone." /> : (
              <div className="space-y-2">{services.map((s) => (
                <button key={s.id} onClick={() => setServiceId(s.id)} className={cn('flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:border-primary/50 cursor-pointer', serviceId === s.id && 'border-primary bg-primary-soft')}>
                  <div><p className="font-medium">{s.name}</p><p className="text-xs text-muted-foreground">{s.durationMinutes} min{s.consultationType === 'VIRTUAL' ? ' · video consultation' : ''}</p></div><span className="text-sm font-medium">{money(s.price, c.currency)}</span>
                </button>
              ))}</div>
            )}
            {service && <Field label="Veterinarian" htmlFor="b-doc"><Select id="b-doc" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}><option value="">Any available doctor</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.displayName}{d.specializations.length ? ` (${d.specializations[0]})` : ''}</option>)}</Select></Field>}
            <div className="flex gap-2"><Button variant="outline" onClick={() => setStep(1)}>Back</Button><Button onClick={next} disabled={!service}>Choose a time</Button></div>
          </div>
        )}
        {step === 3 && c && branch && service && (
          <div className="space-y-4">
            <SlotPicker clinicId={c.id} branchId={branch.id} serviceId={service.id} doctorId={doctorId || undefined} value={slot?.startAt ?? null} onChange={setSlot} />
            <div className="flex gap-2"><Button variant="outline" onClick={() => setStep(2)}>Back</Button><Button onClick={() => slot && reserve.mutate(slot)} disabled={!slot} loading={reserve.isPending}>Reserve this time</Button></div>
          </div>
        )}
        {step === 4 && (
          <div className="space-y-4">
            {hold && <InlineAlert>We’re holding {fmtDateTime(slot!.startAt, slot!.timezone)} for you until {fmtDateTime(hold.expiresAt, undefined, 'HH:mm')}.</InlineAlert>}
            <Field label="Reason for the visit" htmlFor="b-reason" hint="Helps the clinic prepare. Describe symptoms and how long they’ve lasted."><Textarea id="b-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} /></Field>
            <Field label="Notes for the clinic" htmlFor="b-notes"><Textarea id="b-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></Field>
            {!!petDocs.data?.length && (
              <fieldset><legend className="mb-1.5 text-sm font-medium">Attach documents (optional)</legend>
                <div className="space-y-1.5">{petDocs.data.filter((d) => d.status === 'AVAILABLE').map((d) => <label key={d.id} className="flex items-center gap-2 text-sm"><Checkbox checked={docs.includes(d.id)} onCheckedChange={(ch) => setDocs((x) => (ch === true ? [...x, d.id] : x.filter((i) => i !== d.id)))} />{d.title}</label>)}</div>
              </fieldset>
            )}
            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm"><Checkbox className="mt-0.5" checked={share} onCheckedChange={(ch) => setShare(ch === true)} /><span><span className="font-medium">Share {pet?.name}’s full medical history with {c?.name}</span><span className="block text-muted-foreground">Otherwise the clinic sees the basic safety profile (allergies, conditions, vaccinations) and records it creates. You can revoke access later.</span></span></label>
            <div className="flex gap-2"><Button variant="outline" onClick={() => setStep(3)}>Back</Button><Button onClick={next}>Review booking</Button></div>
          </div>
        )}
        {step === 5 && c && service && slot && (
          <div className="space-y-4">
            {book.error && <InlineAlert tone="danger">{errorMessage(book.error)}</InlineAlert>}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[['Pet', pet?.name], ['Clinic', `${c.name}, ${branch?.name}`], ['Service', `${service.name} · ${money(service.price, c.currency)}`], ['Veterinarian', chosenDoctor?.displayName ?? 'Any available doctor'], ['Date & time', fmtDateTime(slot.startAt, slot.timezone, 'EEEE d MMMM yyyy, HH:mm zzz')], ['Duration', `${service.durationMinutes} minutes`]].map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
            </dl>
            {c.policies && <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">{c.policies}</p>}
            <p className="text-xs text-muted-foreground">The clinic will confirm your booking or suggest a different time. You’ll be notified either way.</p>
            <div className="flex gap-2"><Button variant="outline" onClick={() => setStep(4)}>Back</Button><Button size="lg" onClick={() => book.mutate()} loading={book.isPending}>Confirm booking</Button></div>
          </div>
        )}
      </CardContent></Card>
    </div>
  );
}

export default function NewAppointmentPage() {
  return <Suspense><Wizard /></Suspense>;
}

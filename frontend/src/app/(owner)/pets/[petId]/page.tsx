'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Archive, CalendarDays, Camera, FileText, FlaskConical, HeartPulse, Pencil, Pill, Scale, Scissors, ShieldAlert, Sparkles, Stethoscope, Syringe, UtensilsCrossed } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { DocumentsPanel } from '@/components/medical/documents-panel';
import { Timeline } from '@/components/medical/timeline';
import { ClinicSharing } from '@/components/pets/clinic-sharing';
import { VetShareLinks } from '@/components/pets/vet-share-links';
import { HealthProfile } from '@/components/pets/health-profile';
import { PetAvatar } from '@/components/pets/pet-avatar';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { petKeys, usePet } from '@/features/pets/hooks';
import { useSession } from '@/hooks/use-session';
import { api, errorMessage, uploadToSignedUrl } from '@/lib/api';
import { fmtDay, petAge, weight } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { TimelineEntry } from '@/types/domain';
import { PetTransferControl } from '@/components/pets/pet-transfer';

const SECTIONS = [
  { href: 'vaccinations', label: 'Vaccinations', hint: 'History & due dates', icon: Syringe, tone: 'bg-warning-soft text-warning' },
  { href: 'medications', label: 'Medications', hint: 'Prescriptions & doses', icon: Pill, tone: 'bg-accent-soft text-accent' },
  { href: 'laboratory', label: 'Lab results', hint: 'Tests & reports', icon: FlaskConical, tone: 'bg-info-soft text-info' },
  { href: 'appointments', label: 'Appointments', hint: 'Visits & bookings', icon: CalendarDays, tone: 'bg-success-soft text-success' },
  { href: 'medical-records', label: 'Health records', hint: 'Notes & documents', icon: FileText, tone: 'bg-primary-soft text-primary' },
  { href: 'activity', label: 'Weight & exercise', hint: 'Trends & goals', icon: Activity, tone: 'bg-success-soft text-success' },
  { href: 'nutrition', label: 'Nutrition', hint: 'Plans & feeding', icon: UtensilsCrossed, tone: 'bg-warning-soft text-warning' },
  { href: 'grooming', label: 'Grooming & dental', hint: 'Care log', icon: Scissors, tone: 'bg-primary-soft text-primary' },
];

/** Illustrative photo for a dog's life stage (decorative; the pet's own photo is shown in the header). */
function lifeStagePhoto(speciesCode: string, label: string | undefined) {
  if (speciesCode !== 'DOG' || !label) return null;
  if (/puppy|junior/i.test(label)) return '/images/puppy.jpg';
  if (/senior|end of life/i.test(label)) return '/images/senior-dog.jpg';
  return '/images/adult-dog.jpg';
}

function Fact({ icon: Icon, label, value, tone }: { icon: typeof Scale; label: string; value: React.ReactNode; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-surface/80 p-3 ring-1 ring-border/70">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0"><span className="block truncate text-sm font-bold">{value}</span><span className="block text-xs text-muted-foreground">{label}</span></span>
    </div>
  );
}
const TIMELINE_FILTERS = [['', 'Everything'], ['CONSULTATION', 'Consultations'], ['DIAGNOSIS', 'Diagnoses'], ['TREATMENT,SURGERY', 'Treatments & surgeries'], ['PRESCRIPTION,MEDICATION_CHANGE', 'Prescriptions'], ['VACCINATION', 'Vaccinations'], ['LAB_ORDER,LAB_RESULT', 'Laboratory'], ['ALLERGY', 'Allergies'], ['WEIGHT', 'Weight'], ['DOCUMENT,RECORD', 'Documents & notes']];

function PhotoButton({ petId }: { petId: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function upload(f: File) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return toast.error('Use a PNG, JPEG or WebP image');
    if (f.size > 8 * 1024 * 1024) return toast.error('Images can be up to 8 MB');
    setBusy(true);
    try {
      const { key, upload: target } = await api.post<{ key: string; upload: { method: 'PUT'; url: string; headers: Record<string, string> } }>(`/pets/${petId}/photo/upload-url`, { mimeType: f.type, sizeBytes: f.size });
      await uploadToSignedUrl(target, f);
      await api.post(`/pets/${petId}/photo/complete`, { key });
      qc.invalidateQueries({ queryKey: petKeys.all });
      toast.success('Photo updated');
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Upload photo" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      <Button size="sm" variant="outline" onClick={() => ref.current?.click()} loading={busy}><Camera /> Photo</Button>
    </>
  );
}

export default function PetPage() {
  const { petId } = useParams<{ petId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { me } = useSession();
  const pet = usePet(petId);
  const [filter, setFilter] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);
  const canRecords = pet.data?.access.permissions.includes('VIEW_MEDICAL_RECORDS');
  const timeline = useQuery({ queryKey: [...petKeys.sub(petId, 'timeline'), filter], queryFn: () => api.get<TimelineEntry[]>(`/pets/${petId}/timeline`, { query: { types: filter || undefined } }), enabled: Boolean(canRecords) });
  const archive = useMutation({ mutationFn: () => api.delete(`/pets/${petId}`), onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.all }); toast.success('Pet archived. Medical history is kept.'); router.push('/pets'); } });

  if (pet.isLoading) return <div className="space-y-4"><CardSkeleton rows={2} /><CardSkeleton rows={5} /></div>;
  if (pet.isError || !pet.data) return <ErrorState error={pet.error} onRetry={() => pet.refetch()} />;
  const p = pet.data;
  const isOwner = p.access.isOwner;
  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-[26px] border border-border/70 bg-gradient-to-br from-[#f3f0ff] via-surface to-[#fdf4ff] p-5 shadow-[var(--shadow-card)] sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#ddd6fe]/50 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <PetAvatar pet={p} className="h-28 w-28 ring-[6px] ring-surface shadow-[var(--shadow-pop)]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h1 className="text-3xl font-bold tracking-tight">{p.name}</h1><Badge tone="primary">{p.species.name}</Badge>{p.isDemo && <DemoBadge />}{p.status !== 'ACTIVE' && <StatusBadge status={p.status} />}</div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {(p.breed || p.breedText) && <span className="font-medium text-foreground/80">{p.breed?.name ?? p.breedText}</span>}
                <span>{petAge(p.dateOfBirth, p.estimatedAgeMonths)}</span>
                <span>{titleCase(p.gender)}</span>
                {p.color && <span>{p.color}</span>}
              </div>
            </div>
          </div>
          {isOwner && (
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <Button size="sm" asChild><Link href={`/appointments/new?pet=${p.id}`}><Stethoscope /> Book a vet</Link></Button>
              <Button size="sm" variant="outline" asChild><Link href={`/pets/${p.id}/edit`}><Pencil /> Edit</Link></Button>
              <PhotoButton petId={p.id} />
              {p.status === 'ACTIVE' && !p.isDemo && me?.id === p.primaryOwnerId && <PetTransferControl petId={p.id} petName={p.name} />}
              {p.status === 'ACTIVE' && <Button size="sm" variant="ghost" onClick={() => setConfirmArchive(true)}><Archive /> Archive</Button>}
            </div>
          )}
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact icon={Scale} label="Weight" value={weight(p.weightKg, me?.profile.unitSystem)} tone="bg-primary-soft text-primary" />
          <Fact icon={Sparkles} label="Life stage" value={p.lifeStage?.label ?? 'Unknown'} tone="bg-success-soft text-success" />
          <Fact icon={ShieldAlert} label="Allergies" value={p.allergies.length ? p.allergies.map((a) => a.allergen).join(', ') : 'None recorded'} tone={p.allergies.length ? 'bg-danger-soft text-danger' : 'bg-muted text-muted-foreground'} />
          <Fact icon={HeartPulse} label="Neutering" value={titleCase(p.neuterStatus)} tone="bg-info-soft text-info" />
        </div>
      </section>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {canRecords && <TabsTrigger value="health">Health profile</TabsTrigger>}
          {canRecords && <TabsTrigger value="timeline">Medical timeline</TabsTrigger>}
          {canRecords && <TabsTrigger value="documents">Documents</TabsTrigger>}
          {isOwner && <TabsTrigger value="sharing">Sharing</TabsTrigger>}
        </TabsList>
        <TabsContent value="overview">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
              <CardContent className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {[
                  ['Date of birth', p.dateOfBirth ? fmtDay(p.dateOfBirth) : p.estimatedAgeMonths != null ? `Estimated ${petAge(null, p.estimatedAgeMonths)}` : '—'],
                  ['Weight', weight(p.weightKg, me?.profile.unitSystem)], ['Height', p.heightCm ? `${p.heightCm} cm` : '—'], ['Colour', p.color ?? '—'],
                  ['Neutering', titleCase(p.neuterStatus)], ['Microchip', p.identifiers.find((i) => i.type === 'MICROCHIP')?.value ?? '—'],
                  ['Adopted', fmtDay(p.adoptionDate)], ['Household', p.household.name],
                  ['Owner', `${p.primaryOwner.profile.firstName} ${p.primaryOwner.profile.lastName}`], ['Allergies', p.allergies.map((a) => a.allergen).join(', ') || 'None recorded'],
                ].map(([k, v]) => <div key={k}><p className="text-xs text-muted-foreground">{k}</p><p className="font-medium">{v}</p></div>)}
                {p.specialCareInstructions && <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Special care instructions</p><p>{p.specialCareInstructions}</p></div>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><div><CardTitle>Life stage</CardTitle><CardDescription>Care focus adapts to species and age.</CardDescription></div></CardHeader>
              <CardContent>
                {p.lifeStage ? (
                  <>
                    {lifeStagePhoto(p.species.code, p.lifeStage.label) && (
                      <div className="relative mb-4 h-32 overflow-hidden rounded-xl" aria-hidden>
                        <Image src={lifeStagePhoto(p.species.code, p.lifeStage.label)!} alt="" fill sizes="360px" className="object-cover object-[50%_30%]" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                      </div>
                    )}
                    <Badge tone="primary">{p.lifeStage.label}</Badge>
                    <p className="mt-2 text-sm text-muted-foreground">{p.lifeStage.description}</p>
                    <ul className="mt-3 space-y-1.5 text-sm">{p.lifeStage.careFocus.map((c) => <li key={c} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />{c}</li>)}</ul>
                    <p className="mt-3 text-[11px] text-muted-foreground">Source: {p.lifeStage.source}. Always follow your veterinarian’s advice.</p>
                  </>
                ) : <p className="text-sm text-muted-foreground">{p.dateOfBirth || p.estimatedAgeMonths != null ? 'Life-stage guidance isn’t available for this species and age yet. Your veterinarian is the best guide.' : 'Add a date of birth or estimated age to see life-stage guidance.'}</p>}
              </CardContent>
            </Card>
          </div>
          <h2 className="mb-3 mt-8 text-lg font-bold">Health & care</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            {SECTIONS.map((s) => (
              <Link key={s.href} href={`/${s.href}?pet=${p.id}`} className="group flex flex-col items-center rounded-2xl border border-border/80 bg-surface px-3 py-5 text-center shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[var(--shadow-pop)]">
                <span className={`mb-3 flex h-12 w-12 items-center justify-center rounded-full ${s.tone} transition-transform group-hover:scale-105`}><s.icon className="h-5 w-5" /></span>
                <span className="text-sm font-semibold leading-tight">{s.label}</span>
                <span className="mt-1 text-[11px] text-muted-foreground">{s.hint}</span>
              </Link>
            ))}
          </div>
        </TabsContent>
        {canRecords && <TabsContent value="health"><HealthProfile pet={p} /></TabsContent>}
        {canRecords && (
          <TabsContent value="timeline">
            <div className="mb-4 flex items-center gap-2"><label htmlFor="tl-filter" className="text-sm text-muted-foreground">Show</label><Select id="tl-filter" className="w-60" value={filter} onChange={(e) => setFilter(e.target.value)}>{TIMELINE_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></div>
            {timeline.isLoading ? <CardSkeleton rows={5} /> : timeline.isError ? <ErrorState error={timeline.error} onRetry={() => timeline.refetch()} /> : <Timeline entries={timeline.data ?? []} />}
          </TabsContent>
        )}
        {canRecords && <TabsContent value="documents"><DocumentsPanel petId={p.id} canUpload={isOwner} /></TabsContent>}
        {isOwner && <TabsContent value="sharing" className="space-y-4"><ClinicSharing petId={p.id} isOwner={isOwner} /><VetShareLinks petId={p.id} /></TabsContent>}
      </Tabs>
      <ConfirmDialog open={confirmArchive} onOpenChange={setConfirmArchive} title={`Archive ${p.name}?`} description="Archived pets stop sending reminders but keep their full medical history. You can restore them any time." confirmLabel="Archive" loading={archive.isPending} onConfirm={() => archive.mutate()} />
    </>
  );
}

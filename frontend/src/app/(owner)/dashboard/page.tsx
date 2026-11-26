'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Bell, BookOpen, CalendarDays, ChevronRight, FileText, FlaskConical, PawPrint, Pill, Plus, ShieldCheck, Stethoscope, Syringe } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { TodayDoses } from '@/components/medical/today-doses';
import { PetAvatar } from '@/components/pets/pet-avatar';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Stat } from '@/components/ui/page-header';
import { CardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { usePets } from '@/features/pets/hooks';
import { KIND_LABEL, type PreventiveKind } from '@/features/preventive/types';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { fmtDateTime, fmtDay, petAge, weight } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Dashboard {
  petCount: number;
  upcomingAppointments: { id: string; startAt: string; status: string; pet: { id: string; name: string }; clinic: { name: string }; branch: { name: string; timezone: string }; doctor: { displayName: string }; service: { name: string } | null }[];
  vaccinesDue: { id: string; vaccineName: string; nextDueAt: string; pet: { id: string; name: string } }[];
  overdueVaccines: { id: string; vaccineName: string; nextDueAt: string; pet: { id: string; name: string } }[];
  activeMedicationCount: number;
  pendingLab: { id: string; status: string; pet: { name: string }; items: { testName: string }[]; clinic: { name: string } }[];
  recentRecords: { id: string; title: string; occurredAt: string; source: string; pet: { id: string; name: string } }[];
  weightTrends: Record<string, { weightKg: number; measuredAt: string }[]>;
  upcomingReminders: { id: string; sourceType: string; kind: string; scheduledFor: string; pet: { id: string; name: string } | null }[];
  preventiveDue?: { id: string; kind: PreventiveKind; productName: string; nextDueAt: string; overdue: boolean; pet: { id: string; name: string } }[];
}

const REMINDER_LABEL: Record<string, string> = { FOLLOW_UP: 'Follow-up visit', APPOINTMENT: 'Appointment reminder', VACCINATION: 'Vaccination due', GROOMING: 'Grooming due', DENTAL: 'Dental care due', FEEDING: 'Feeding', PREVENTIVE: 'Preventive care due' };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Whole days from today to a date-only or instant value (negative = overdue). */
function daysUntil(d: string) {
  const day = new Date(`${d.slice(0, 10)}T00:00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / 86_400_000);
}
function DueLabel({ date }: { date: string }) {
  const n = daysUntil(date);
  const text = n < 0 ? `Overdue by ${-n} day${n === -1 ? '' : 's'}` : n === 0 ? 'Due today' : `Due in ${n} day${n === 1 ? '' : 's'}`;
  return <span className={cn('text-xs font-semibold', n < 0 ? 'text-danger' : n <= 14 ? 'text-warning' : 'text-primary')}>{text}</span>;
}

function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline">{children}<ChevronRight className="h-3.5 w-3.5" /></Link>;
}

export default function DashboardPage() {
  const { me } = useSession();
  const pets = usePets();
  const dash = useQuery({ queryKey: ['dashboard', 'owner'], queryFn: () => api.get<Dashboard>('/dashboard/owner') });
  const d = dash.data;
  const summary = d ? [
    `${d.petCount} ${d.petCount === 1 ? 'pet' : 'pets'}`,
    d.upcomingAppointments.length ? `${d.upcomingAppointments.length} upcoming ${d.upcomingAppointments.length === 1 ? 'visit' : 'visits'}` : null,
    d.vaccinesDue.length ? `${d.vaccinesDue.length} ${d.vaccinesDue.length === 1 ? 'vaccination' : 'vaccinations'} due soon` : null,
  ].filter(Boolean).join(' · ') : null;

  return (
    <>
      {/* Welcome banner */}
      <section className="relative mb-6 overflow-hidden rounded-[26px] bg-gradient-to-br from-[#efe9ff] via-[#f5f1ff] to-[#fdf4ff] p-6 sm:p-8">
        <div className="relative z-10 max-w-xl">
          <p className="text-sm font-semibold text-primary">{greeting()}</p>
          <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">Welcome back, {me?.profile.firstName ?? 'there'}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{summary ? `${summary}. ` : ''}Here’s what’s coming up for your pets.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild><Link href="/appointments/new"><Stethoscope /> Book appointment</Link></Button>
            <Button variant="outline" asChild><Link href="/pets/new"><Plus /> Add pet</Link></Button>
          </div>
        </div>
        <div className="pointer-events-none absolute -right-6 bottom-0 top-0 hidden w-[42%] md:block" aria-hidden>
          <div className="absolute right-10 top-1/2 h-64 w-64 -translate-y-1/2 rounded-full bg-[#ddd6fe]/70 blur-2xl" />
          <div className="absolute bottom-0 right-8 top-4 aspect-square overflow-hidden rounded-full border-[6px] border-white/80 shadow-[var(--shadow-pop)] lg:top-6">
            <Image src="/images/adult-dog.jpg" alt="" fill sizes="320px" className="object-cover object-[50%_25%]" priority />
          </div>
        </div>
      </section>

      {dash.isError && <ErrorState error={dash.error} onRetry={() => dash.refetch()} className="mb-6" />}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {dash.isLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[90px] rounded-2xl" />) : d && (
          <>
            <Stat label="Pets" value={d.petCount} icon={PawPrint} />
            <Stat label="Upcoming appointments" value={d.upcomingAppointments.length} icon={CalendarDays} tone="success" />
            <Stat label="Vaccinations due (60 days)" value={d.vaccinesDue.length} hint={d.overdueVaccines.length ? `${d.overdueVaccines.length} overdue` : undefined} icon={Syringe} tone={d.overdueVaccines.length ? 'danger' : 'warning'} />
            <Stat label="Active medications" value={d.activeMedicationCount} icon={Pill} tone="accent" />
          </>
        )}
      </div>

      {d && d.overdueVaccines.length > 0 && (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl border border-danger/20 bg-danger-soft/60 p-4 text-sm">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger/10"><AlertTriangle className="h-4 w-4 text-danger" /></span>
          <div><p className="font-semibold">Overdue vaccinations</p><p className="text-muted-foreground">{d.overdueVaccines.map((v) => `${v.pet.name}: ${v.vaccineName} (due ${fmtDay(v.nextDueAt)})`).join(' · ')}</p></div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {/* Pets */}
          <section>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Your pets</h2><SectionLink href="/pets">All pets</SectionLink></div>
            {pets.isLoading ? <div className="grid gap-4 sm:grid-cols-2"><CardSkeleton /><CardSkeleton /></div> : !pets.data?.length ? (
              <EmptyState icon={PawPrint} title="Add your first pet" description="Create a profile to start your pet’s medical passport, reminders and care plan." action={<Button asChild><Link href="/pets/new"><Plus /> Add a pet</Link></Button>} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {pets.data.map((p) => {
                  const w = d?.weightTrends[p.id] ?? [];
                  return (
                    <Link key={p.id} href={`/pets/${p.id}`} className="group rounded-2xl border border-border/80 bg-surface p-5 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[var(--shadow-pop)]">
                      <div className="flex items-center gap-4">
                        <PetAvatar pet={p} className="h-16 w-16 ring-4 ring-primary-soft" />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 truncate text-lg font-bold">{p.name}{p.isDemo && <DemoBadge />}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <Badge tone="primary">{p.species.name}</Badge>
                            <span className="text-xs text-muted-foreground">{petAge(p.dateOfBirth, p.estimatedAgeMonths)}</span>
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      </div>
                      <div className="mt-4 flex items-end justify-between gap-3 rounded-xl bg-muted/70 px-3.5 py-3">
                        <div><p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Weight</p><p className="text-base font-bold tabular-nums">{weight(p.weightKg, me?.profile.unitSystem)}</p></div>
                        {w.length > 1 ? <Sparkline values={w.map((x) => x.weightKg)} /> : <span className="text-xs text-muted-foreground">Log weights to see a trend</span>}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Upcoming appointments</CardTitle><SectionLink href="/appointments">View all</SectionLink></CardHeader>
              <CardContent>
                {dash.isLoading ? <Skeleton className="h-20" /> : !d?.upcomingAppointments.length ? (
                  <div className="flex flex-col items-center rounded-xl bg-muted/60 px-4 py-6 text-center"><CalendarDays className="mb-2 h-6 w-6 text-primary" /><p className="text-sm text-muted-foreground">No upcoming appointments.</p><Link className="mt-1 text-sm font-semibold text-primary hover:underline" href="/appointments/new">Book a visit</Link></div>
                ) : (
                  <ul className="space-y-2.5">{d.upcomingAppointments.map((a) => (
                    <li key={a.id}><Link href={`/appointments/${a.id}`} className="flex items-center gap-3 rounded-xl border border-border/80 p-3 transition-colors hover:border-primary/30 hover:bg-primary-soft/50">
                      <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <span className="text-[10px] font-semibold uppercase leading-none">{fmtDateTime(a.startAt, a.branch.timezone, 'MMM')}</span>
                        <span className="text-lg font-bold leading-tight">{fmtDateTime(a.startAt, a.branch.timezone, 'd')}</span>
                      </span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{a.pet.name} · {a.service?.name ?? 'Appointment'}</span><span className="block truncate text-xs text-muted-foreground">{fmtDateTime(a.startAt, a.branch.timezone, 'HH:mm')} · {a.doctor.displayName} · {a.clinic.name}</span>
                        {/* Below the text: a long status label beside it squeezed the details to nothing in the narrow column. */}
                        <span className="mt-1 block"><StatusBadge status={a.status} /></span></span>
                    </Link></li>
                  ))}</ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Today’s medications</CardTitle><SectionLink href="/medications">All medications</SectionLink></CardHeader>
              <CardContent><TodayDoses compact /></CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Health timeline</CardTitle><SectionLink href="/medical-records">Medical records</SectionLink></CardHeader>
            <CardContent>
              {d?.pendingLab.length ? (
                <ul className="mb-4 space-y-2">{d.pendingLab.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 rounded-xl bg-info-soft/60 px-3 py-2.5 text-sm"><span className="flex min-w-0 items-center gap-2"><FlaskConical className="h-4 w-4 shrink-0 text-info" /><span className="truncate">{l.pet.name}: {l.items.map((i) => i.testName).join(', ')}</span></span><StatusBadge status={l.status} /></li>
                ))}</ul>
              ) : null}
              {!d?.recentRecords.length ? <p className="text-sm text-muted-foreground">{d?.pendingLab.length ? '' : 'No recent records. Records from clinics and ones you add appear here.'}</p> : (
                <ol className="relative space-y-4 border-l-2 border-dashed border-border pl-6">
                  {d.recentRecords.map((r) => (
                    <li key={r.id} className="relative">
                      <span className={cn('absolute -left-[33px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-surface', r.source === 'CLINIC' ? 'bg-primary-soft text-primary' : 'bg-success-soft text-success')}><FileText className="h-3 w-3" /></span>
                      <p className="text-xs text-muted-foreground">{fmtDay(r.occurredAt)}</p>
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{r.title}<Badge tone={r.source === 'CLINIC' ? 'primary' : 'neutral'}>{r.source === 'CLINIC' ? 'Clinic' : 'Owner'}</Badge></p>
                      <p className="text-xs text-muted-foreground">{r.pet.name}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right rail */}
        <aside className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Vaccinations due</CardTitle><SectionLink href="/vaccinations">View all</SectionLink></CardHeader>
            <CardContent>
              {!d?.vaccinesDue.length ? <p className="text-sm text-muted-foreground">Nothing due in the next 60 days.</p> : (
                <ul className="space-y-3">{d.vaccinesDue.map((v) => (
                  <li key={v.id} className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning"><Syringe className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-sm font-semibold">{v.vaccineName}</span><span className="block text-xs text-muted-foreground">{v.pet.name} · {fmtDay(v.nextDueAt)}</span><DueLabel date={v.nextDueAt} /></span></li>
                ))}</ul>
              )}
            </CardContent>
          </Card>
          <Card data-testid="preventive-due">
            <CardHeader><CardTitle>Preventive care</CardTitle><SectionLink href="/preventive-care">View all</SectionLink></CardHeader>
            <CardContent>
              {!d?.preventiveDue?.length ? <p className="text-sm text-muted-foreground">No deworming, flea & tick or heartworm doses due in the next 14 days.</p> : (
                <ul className="space-y-3">{d.preventiveDue.map((p) => (
                  <li key={p.id} className="flex items-start gap-3">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${p.overdue ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}><ShieldCheck className="h-4 w-4" /></span>
                    <Link href={`/preventive-care?pet=${p.pet.id}`} className="min-w-0 text-sm hover:underline"><p className="font-medium">{p.pet.name}: {KIND_LABEL[p.kind]}</p><p className="text-xs text-muted-foreground">{p.productName} · {p.overdue ? 'overdue since' : 'due'} {fmtDay(p.nextDueAt)}</p></Link>
                  </li>
                ))}</ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Reminders</CardTitle><SectionLink href="/settings?tab=notifications">Settings</SectionLink></CardHeader>
            <CardContent>
              {!d?.upcomingReminders?.length ? <p className="text-sm text-muted-foreground">No reminders scheduled in the next 60 days.</p> : (
                <ul className="space-y-3" aria-label="Scheduled reminders">{d.upcomingReminders.map((r) => (
                  <li key={r.id} className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Bell className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-sm font-semibold">{r.pet ? `${r.pet.name}: ` : ''}{REMINDER_LABEL[r.sourceType] ?? r.sourceType.toLowerCase()}</span><span className="block text-xs text-muted-foreground">{fmtDay(r.scheduledFor)}</span><DueLabel date={r.scheduledFor} /></span></li>
                ))}</ul>
              )}
            </CardContent>
          </Card>
          <Link href="/library" className="group relative block overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-[#8b5cf6] p-5 text-white shadow-[var(--shadow-pop)]">
            <div className="relative z-10 max-w-[60%]">
              <BookOpen className="mb-3 h-5 w-5 opacity-90" />
              <p className="font-bold leading-snug">Care guides for every life stage</p>
              <p className="mt-1 text-xs text-white/80">Vet-sourced articles in the pet care library.</p>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold">Read the library <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></span>
            </div>
            <div className="absolute -bottom-6 -right-6 h-36 w-36 overflow-hidden rounded-full border-4 border-white/40" aria-hidden>
              <Image src="/images/puppy.jpg" alt="" fill sizes="144px" className="object-cover" />
            </div>
          </Link>
        </aside>
      </div>
    </>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - ((v - min) / span) * 22] as const);
  const line = pts.map(([x, y]) => `${x},${y}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" className="h-10 w-28 text-primary" preserveAspectRatio="none" aria-label="Weight trend">
      <defs><linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity="0.25" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,32 ${line} 100,32`} fill="url(#wfill)" />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

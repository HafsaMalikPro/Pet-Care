'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ClipboardList, Clock, Plus, Search, Stethoscope, UserRound } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AppointmentDrawer } from '@/components/clinic/appointment-drawer';
import { NewClinicAppointment } from '@/components/clinic/new-appointment';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { PetAvatar } from '@/components/pets/pet-avatar';
import { DemoBadge } from '@/components/ui/badge';
import { Pagination } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { Appointment } from '@/types/clinic';

/** Accent bar colour per status, matching the StatusBadge tones. */
const ACCENT: Record<string, string> = {
  PENDING: 'bg-warning', CONFIRMED: 'bg-success', RESCHEDULE_REQUESTED: 'bg-accent', CHECKED_IN: 'bg-info', IN_PROGRESS: 'bg-primary',
  COMPLETED: 'bg-muted-foreground/40', CANCELLED_BY_OWNER: 'bg-danger', CANCELLED_BY_CLINIC: 'bg-danger', NO_SHOW: 'bg-danger',
};
const STATUSES = ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED_BY_OWNER', 'CANCELLED_BY_CLINIC', 'NO_SHOW'];

function Inner() {
  const clinic = useClinic();
  const params = useSearchParams();
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ status: '', doctorId: '', from: today, to: '', q: '' });
  const [page, setPage] = useState(1);
  const doctors = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'doctors'), queryFn: () => api.get<{ id: string; displayName: string }[]>('/clinic/doctors', { clinic: true }) });
  const key = clinicKeys.sub(clinic.clinicId, 'appointments', JSON.stringify(f), page);
  const q = useQuery({ queryKey: key, queryFn: () => api.list<Appointment>('/clinic/appointments', { clinic: true, query: { page, pageSize: 25, status: f.status || undefined, doctorId: f.doctorId || undefined, q: f.q || undefined, from: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined, to: f.to ? new Date(`${f.to}T23:59:59`).toISOString() : undefined } }) });
  useRealtimeInvalidate('appointment.changed', [clinicKeys.all(clinic.clinicId)]);
  const open = params.get('open');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((s) => ({ ...s, [k]: e.target.value })); setPage(1); };
  const close = () => router.replace('/clinic/appointments', { scroll: false });
  return (
    <>
      <PageHeader title="Appointments" description="Confirm bookings, check patients in and manage the day." actions={clinic.can('clinic:appointments.manage') && <Button onClick={() => router.replace('/clinic/appointments?new=1')}><Plus /> New appointment</Button>} />
      <div className="mb-5 grid gap-3 rounded-2xl border border-border/80 bg-surface p-3 shadow-[var(--shadow-card)] sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
        <label className="relative sm:col-span-2 lg:col-span-1"><span className="sr-only">Search</span><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input placeholder="Pet, owner email or reference" value={f.q} onChange={set('q')} className="pl-10" /></label>
        <Select value={f.status} onChange={set('status')} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}</Select>
        <Select value={f.doctorId} onChange={set('doctorId')} aria-label="Doctor"><option value="">All doctors</option>{doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.displayName}</option>)}</Select>
        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><span className="w-9 shrink-0">From</span><Input type="date" value={f.from} onChange={set('from')} aria-label="From" /></label>
        <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><span className="w-9 shrink-0">To</span><Input type="date" value={f.to} onChange={set('to')} aria-label="To" /></label>
      </div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={ClipboardList} title="No appointments match" description="Try another date range or status, or book a new appointment." /> : (
        <>
          <p className="mb-3 text-sm text-muted-foreground"><span className="font-semibold text-foreground">{q.data.meta.total}</span> {q.data.meta.total === 1 ? 'appointment' : 'appointments'}</p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {q.data.data.map((a) => {
              const owner = a.bookedBy?.profile ? `${a.bookedBy.profile.firstName} ${a.bookedBy.profile.lastName}` : null;
              const allergies = a.pet.allergies?.length ?? 0;
              return (
                <li key={a.id}>
                  <button type="button" onClick={() => router.replace(`/clinic/appointments?open=${a.id}`, { scroll: false })} className="group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-surface p-4 pl-5 text-left shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[var(--shadow-pop)] cursor-pointer">
                    <span className={cn('absolute inset-y-0 left-0 w-1.5', ACCENT[a.status] ?? 'bg-border')} aria-hidden />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xl font-bold tabular-nums leading-none">{fmtDateTime(a.startAt, a.branch.timezone, 'HH:mm')}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(a.startAt, a.branch.timezone, 'EEE d MMM')}</p>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="mt-4 flex items-center gap-3">
                      <PetAvatar pet={{ name: a.pet.name }} className="h-11 w-11" />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate font-bold">{a.pet.name}{a.pet.isDemo && <DemoBadge />}</p>
                        <p className="truncate text-xs text-muted-foreground">{a.pet.species?.name}{a.service ? ` · ${a.service.name}` : ''}</p>
                      </div>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-border/70 pt-3 text-xs">
                      <div className="min-w-0"><dt className="flex items-center gap-1 text-muted-foreground"><UserRound className="h-3 w-3" /> Owner</dt><dd className="truncate font-semibold">{owner ?? '—'}</dd></div>
                      <div className="min-w-0"><dt className="flex items-center gap-1 text-muted-foreground"><Stethoscope className="h-3 w-3" /> Doctor</dt><dd className="truncate font-semibold">{a.doctor.displayName}</dd></div>
                    </dl>
                    {(allergies > 0 || a.service?.durationMinutes) && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {a.service?.durationMinutes ? <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"><Clock className="h-3 w-3" />{a.service.durationMinutes} min</span> : null}
                        {allergies > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger"><AlertTriangle className="h-3 w-3" />{allergies} {allergies === 1 ? 'allergy' : 'allergies'}</span>}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-4"><Pagination meta={q.data.meta} onPage={setPage} /></div>
        </>
      )}
      {open && <AppointmentDrawer id={open} onClose={close} />}
      {params.get('new') && <NewClinicAppointment onClose={close} />}
    </>
  );
}
export default function ClinicAppointmentsPage() {
  return <Suspense><Inner /></Suspense>;
}

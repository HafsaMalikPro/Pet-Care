'use client';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import luxonPlugin from '@fullcalendar/luxon3';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState } from '@/components/ui/states';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';
import { api } from '@/lib/api';

interface Ev { id: string; startAt: string; endAt: string; status: string; type: string; doctorId: string; branchId: string; serviceId: string | null; pet: { name: string; species: { name: string } }; service: { name: string } | null; doctor: { displayName: string }; branch: { name: string } }
const COLORS: Record<string, string> = { PENDING: '#b45309', CONFIRMED: '#12804a', CHECKED_IN: '#1d5bd8', IN_PROGRESS: '#6941c6', COMPLETED: '#615d75', RESCHEDULE_REQUESTED: '#e8684a', NO_SHOW: '#c0262d', CANCELLED_BY_OWNER: '#d9d5e6', CANCELLED_BY_CLINIC: '#d9d5e6' };

export default function CalendarPage() {
  const clinic = useClinic();
  const router = useRouter();
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [filter, setFilter] = useState({ doctorId: '', branchId: '', serviceId: '', showCancelled: false });
  const profile = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<{ branches: { id: string; name: string; timezone: string }[] }>('/clinic/profile', { clinic: true }) });
  const doctors = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'doctors'), queryFn: () => api.get<{ id: string; displayName: string }[]>('/clinic/doctors', { clinic: true }) });
  const services = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'services'), queryFn: () => api.get<{ id: string; name: string }[]>('/clinic/services', { clinic: true }) });
  const key = clinicKeys.sub(clinic.clinicId, 'calendar', range?.from, range?.to);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Ev[]>('/clinic/calendar', { clinic: true, query: range! }), enabled: Boolean(range) });
  useRealtimeInvalidate('appointment.changed', [clinicKeys.all(clinic.clinicId)]);
  const tz = profile.data?.branches.find((b) => b.id === filter.branchId)?.timezone ?? profile.data?.branches[0]?.timezone ?? 'local';
  const events = useMemo(() => (q.data ?? [])
    .filter((e) => (!filter.doctorId || e.doctorId === filter.doctorId) && (!filter.branchId || e.branchId === filter.branchId) && (!filter.serviceId || e.serviceId === filter.serviceId) && (filter.showCancelled || !e.status.startsWith('CANCELLED')))
    .map((e) => ({ id: e.id, title: `${e.pet.name} · ${e.service?.name ?? ''} (${e.doctor.displayName})`, start: e.startAt, end: e.endAt, backgroundColor: COLORS[e.status] ?? '#6941c6', textColor: e.status.startsWith('CANCELLED') ? '#615d75' : '#fff' })), [q.data, filter]);
  return (
    <>
      <PageHeader title="Calendar" description={`Day, week and month views by doctor, branch or service. Times in ${tz}.`} />
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <Select aria-label="Doctor" value={filter.doctorId} onChange={(e) => setFilter((f) => ({ ...f, doctorId: e.target.value }))}><option value="">All doctors</option>{doctors.data?.map((d) => <option key={d.id} value={d.id}>{d.displayName}</option>)}</Select>
        <Select aria-label="Branch" value={filter.branchId} onChange={(e) => setFilter((f) => ({ ...f, branchId: e.target.value }))}><option value="">All branches</option>{profile.data?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select aria-label="Service" value={filter.serviceId} onChange={(e) => setFilter((f) => ({ ...f, serviceId: e.target.value }))}><option value="">All services</option>{services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={filter.showCancelled} onChange={(e) => setFilter((f) => ({ ...f, showCancelled: e.target.checked }))} /> Show cancelled</label>
      </div>
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} className="mb-4" />}
      {q.isFetching && !q.data && <p className="mb-2 text-sm text-muted-foreground" role="status" aria-live="polite">Loading appointments…</p>}
      <div className="rounded-lg border bg-surface p-3">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, luxonPlugin]}
          initialView="timeGridWeek"
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth' }}
          timeZone={tz === 'local' ? 'local' : tz}
          slotMinTime="07:00:00" slotMaxTime="21:00:00" allDaySlot={false} nowIndicator height="auto" firstDay={1}
          events={events}
          datesSet={(arg) => setRange({ from: arg.start.toISOString(), to: arg.end.toISOString() })}
          eventClick={(arg) => router.push(`/clinic/appointments?open=${arg.event.id}`)}
        />
      </div>
    </>
  );
}

'use client';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fmtDateTime, tzAbbrev } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Availability } from '@/types/clinic';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** Week view of real bookable slots in the clinic's timezone (labelled, so times are never ambiguous). */
export function SlotPicker({ clinicId, branchId, serviceId, doctorId, value, onChange }: { clinicId: string; branchId: string; serviceId: string; doctorId?: string; value: string | null; onChange: (slot: { startAt: string; doctorIds: string[]; timezone: string }) => void }) {
  const [from, setFrom] = useState(iso(new Date()));
  const q = useQuery({ queryKey: ['availability', clinicId, branchId, serviceId, doctorId, from], queryFn: () => api.get<Availability>(`/clinics/${clinicId}/availability`, { query: { branchId, serviceId, doctorId, from, days: 7 } }), refetchInterval: 60_000 });
  const [day, setDay] = useState<string | null>(null);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const days = q.data?.days ?? [];
  const active = days.find((d) => d.date === day) ?? days.find((d) => d.slots.length) ?? days[0];
  const tz = q.data?.timezone ?? 'UTC';
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <Button size="sm" variant="outline" disabled={from <= iso(new Date())} onClick={() => { setFrom(addDays(from, -7)); setDay(null); }} aria-label="Previous week"><ChevronLeft /></Button>
        <p className="text-xs text-muted-foreground">Times in clinic time ({tz}{q.data?.days[0] ? `, ${tzAbbrev(`${q.data.days[0].date}T12:00:00Z`, tz)}` : ''})</p>
        <Button size="sm" variant="outline" onClick={() => { setFrom(addDays(from, 7)); setDay(null); }} aria-label="Next week"><ChevronRight /></Button>
      </div>
      {q.isLoading ? <Skeleton className="h-40" /> : (
        <>
          <div className="grid grid-cols-7 gap-1" role="tablist" aria-label="Choose a day">
            {days.map((d) => (
              <button key={d.date} role="tab" aria-selected={active?.date === d.date} disabled={!d.slots.length} onClick={() => setDay(d.date)}
                className={cn('rounded-md border px-1 py-2 text-center text-xs transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40', active?.date === d.date ? 'border-primary bg-primary-soft text-primary' : 'hover:bg-muted')}>
                <span className="block font-medium">{new Date(`${d.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
                <span className="block">{new Date(`${d.date}T12:00:00Z`).getUTCDate()}</span>
                <span className="block text-[10px] text-muted-foreground">{d.closed ? 'Closed' : `${d.slots.length} free`}</span>
              </button>
            ))}
          </div>
          <div className="mt-4">
            {!active?.slots.length ? <EmptyState title="No free times this week" description={active?.reason ?? 'Try the next week or another doctor.'} /> : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {active.slots.map((s) => (
                  <button key={s.startAt} onClick={() => onChange({ startAt: s.startAt, doctorIds: s.doctorIds, timezone: tz })} aria-pressed={value === s.startAt}
                    className={cn('rounded-md border py-2 text-sm font-medium tabular-nums transition-colors cursor-pointer', value === s.startAt ? 'border-primary bg-primary text-white' : 'hover:border-primary/50 hover:bg-primary-soft/50')}>
                    {fmtDateTime(s.startAt, tz, 'HH:mm')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

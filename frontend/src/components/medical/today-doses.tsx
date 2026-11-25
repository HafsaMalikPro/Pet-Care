'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { api } from '@/lib/api';
import { doseTimeLabel } from '@/lib/format';
import type { Dose } from '@/types/domain';

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Daily dose checklist: every dose gets an auditable status (given / missed). */
export function TodayDoses({ petId, date, compact }: { petId?: string; date?: string; compact?: boolean }) {
  const qc = useQueryClient();
  const day = date ?? localDate();
  const key = ['doses', day, petId ?? 'all'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Dose[]>('/medications/doses', { query: { date: day, timezone: tz(), petId } }) });
  const log = useMutation({
    mutationFn: (v: { dose: Dose; status: 'GIVEN' | 'MISSED' }) => api.post(`/medication-schedules/${v.dose.scheduleId}/logs`, { scheduledFor: v.dose.scheduledFor, status: v.status }),
    onSuccess: (_d, v) => { qc.invalidateQueries({ queryKey: ['doses'] }); toast.success(v.status === 'GIVEN' ? `${v.dose.medicationName} marked as given` : 'Marked as missed'); },
  });
  if (q.isLoading) return <div className="space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return compact ? <p className="text-sm text-muted-foreground">No doses scheduled for today.</p> : <EmptyState title="No doses scheduled" description="Active prescriptions and medications you add will show their daily doses here." />;
  return (
    <ul className="divide-y">
      {q.data.map((d) => {
        const t = doseTimeLabel(d.scheduledFor, d.timezone, tz());
        return (
        <li key={`${d.scheduleId}-${d.scheduledFor}`} className="flex flex-wrap items-center gap-3 py-2.5">
          <span className="w-16 font-mono text-sm tabular-nums text-muted-foreground" data-testid="dose-time">
            {t.time}
            {t.local && <span className="block font-sans text-[10px] leading-tight" title={`Prescribed for ${t.time} ${d.timezone} time`}>{t.zone} · {t.local} here</span>}
          </span>
          <div className="min-w-[9rem] flex-1 basis-36 text-sm">
            <p className="font-medium">{d.pet.name}: {d.medicationName}{d.strength ? ` ${d.strength}` : ''}</p>
            <p className="text-xs text-muted-foreground">{d.dosage} · {d.route}{d.instructions && !compact ? ` · ${d.instructions}` : ''}</p>
          </div>
          {d.log ? <StatusBadge status={d.log.status} /> : d.canLog ? (
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => log.mutate({ dose: d, status: 'GIVEN' })} disabled={log.isPending} aria-label={`Mark ${d.medicationName} at ${t.time} as given`}><Check /> Given</Button>
              <Button size="sm" variant="outline" onClick={() => log.mutate({ dose: d, status: 'MISSED' })} disabled={log.isPending} aria-label="Mark as missed"><X /></Button>
            </div>
          ) : <span className="text-xs text-muted-foreground">Not logged</span>}
        </li>
        );
      })}
    </ul>
  );
}

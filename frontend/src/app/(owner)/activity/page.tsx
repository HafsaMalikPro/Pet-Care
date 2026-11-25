'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Scale, Trash2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { DailyBars, TrendLine } from '@/components/charts/line-chart';
import { localToIso, nowLocal, QuickFormDialog } from '@/components/forms/quick-form';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader, Stat } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, QueryBoundary } from '@/components/ui/states';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fromKg, toKg, weight } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Weights { logs: { id: string; weightKg: number; heightCm: number | null; measuredAt: string; notes: string | null; source: string }[]; trend: { changeKg: number | null; changePercent: number | null; since: string | null }; targetWeightKg: number | null }
interface ActivitySummary { goalMinutes: number | null; days: { date: string; minutes: number; distanceKm: number; sessions: number; goalMet: boolean | null }[] }
const TYPES: [string, string][] = ['WALK', 'RUN', 'PLAY', 'SWIM', 'TRAINING', 'OTHER'].map((t) => [t, titleCase(t)]);

function ActivityInner() {
  const scope = usePetScope();
  const { petId, pet } = scope;
  const { me } = useSession();
  const units = me?.profile.unitSystem ?? 'METRIC';
  const qc = useQueryClient();
  const [weightOpen, setWeightOpen] = useState(false);
  const [actOpen, setActOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const weights = useQuery({ queryKey: petKeys.sub(petId ?? '', 'weight'), queryFn: () => api.get<Weights>(`/pets/${petId}/weight`), enabled: Boolean(petId) });
  const summary = useQuery({ queryKey: petKeys.sub(petId ?? '', 'activity-summary'), queryFn: () => api.get<ActivitySummary>(`/pets/${petId}/activity/summary`, { query: { days: 14, timezone: tz } }), enabled: Boolean(petId) });
  const acts = useQuery({ queryKey: petKeys.sub(petId ?? '', 'activity'), queryFn: () => api.get<{ id: string; type: string; startedAt: string; durationMinutes: number; distanceKm: string | null; notes: string | null }[]>(`/pets/${petId}/activity`, { query: { limit: 30 } }), enabled: Boolean(petId) });
  const refresh = () => ['weight', 'activity', 'activity-summary'].forEach((k) => qc.invalidateQueries({ queryKey: petKeys.sub(petId!, k) }));
  const delWeight = useMutation({ mutationFn: (id: string) => api.delete(`/weight-logs/${id}`), onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: petKeys.all }); } });
  const delAct = useMutation({ mutationFn: (id: string) => api.delete(`/activity-logs/${id}`), onSuccess: refresh });
  const { ask, dialog: confirmDialog } = useConfirm();
  const unit = units === 'IMPERIAL' ? 'lb' : 'kg';
  const w = weights.data;
  const days = summary.data?.days ?? [];
  const week = days.slice(-7);
  return (
    <>
      {confirmDialog}
      <PageHeader title="Weight & activity" description="Weight trends, walks and daily exercise goals. No GPS hardware required." actions={petId && <><Button variant="outline" onClick={() => setActOpen(true)}><Plus /> Log activity</Button><Button onClick={() => setWeightOpen(true)}><Scale /> Log weight</Button></>} />
      <PetScopeBar scope={scope} />
      {petId && (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Current weight" value={weight(pet?.weightKg, units)} hint={w?.trend.changeKg != null ? `${w.trend.changeKg >= 0 ? '+' : ''}${fromKg(w.trend.changeKg, units).toFixed(1)} ${unit} since ${fmtDate(w.trend.since)}` : undefined} />
            <Stat label="Target weight" value={w?.targetWeightKg ? weight(w.targetWeightKg, units) : '—'} hint="Set with your veterinarian" />
            <Stat label="Active minutes (7 days)" value={week.reduce((a, d) => a + d.minutes, 0)} hint={summary.data?.goalMinutes ? `Goal ${summary.data.goalMinutes} min/day` : 'No daily goal set'} />
            <Stat label="Goal days met (7 days)" value={summary.data?.goalMinutes ? `${week.filter((d) => d.goalMet).length}/7` : '—'} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><div><CardTitle>Weight trend</CardTitle><CardDescription>Discuss significant changes with your veterinarian.</CardDescription></div></CardHeader>
              <CardContent>{weights.isLoading ? <CardSkeleton /> : weights.isError ? <ErrorState error={weights.error} onRetry={() => weights.refetch()} /> : <TrendLine label="Weight" unit={unit} target={w?.targetWeightKg != null ? Number(fromKg(w.targetWeightKg, units).toFixed(1)) : null} data={[...(w?.logs ?? [])].reverse().map((l) => ({ x: fmtDate(l.measuredAt, 'd MMM'), y: Number(fromKg(l.weightKg, units).toFixed(2)) }))} />}</CardContent>
            </Card>
            <Card>
              <CardHeader><div><CardTitle>Daily activity (14 days)</CardTitle><CardDescription>Minutes per day{summary.data?.goalMinutes ? `; dashed line is the ${summary.data.goalMinutes}-minute goal` : ''}.</CardDescription></div><Button size="sm" variant="ghost" onClick={() => setGoalOpen(true)}>Set goal</Button></CardHeader>
              <CardContent>{summary.isLoading ? <CardSkeleton /> : summary.isError ? <ErrorState error={summary.error} onRetry={() => summary.refetch()} /> : <DailyBars unit="min" goal={summary.data?.goalMinutes} data={days.map((d) => ({ x: d.date.slice(5), y: d.minutes }))} />}</CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Weight log</CardTitle></CardHeader>
              <CardContent>{!w?.logs.length ? <EmptyState icon={Scale} title="No weight entries" /> : <ul className="divide-y text-sm">{w.logs.slice(0, 12).map((l) => <li key={l.id} className="flex items-center justify-between gap-2 py-2"><span>{weight(l.weightKg, units)}<span className="ml-2 text-xs text-muted-foreground">{fmtDate(l.measuredAt)}{l.source === 'CLINIC' ? ' · clinic' : ''}{l.notes ? ` · ${l.notes}` : ''}</span></span>{l.source !== 'CLINIC' && <Button size="icon" variant="ghost" aria-label="Delete" onClick={() => ask({ title: 'Delete this weight entry?', run: () => delWeight.mutateAsync(l.id) })}><Trash2 /></Button>}</li>)}</ul>}</CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
              <CardContent><QueryBoundary query={acts}>{!acts.data?.length ? <EmptyState title="No activity logged" description="Log walks, runs and play sessions." /> : <ul className="divide-y text-sm">{acts.data.map((a) => <li key={a.id} className="flex items-center justify-between gap-2 py-2"><span>{titleCase(a.type)} · {a.durationMinutes} min{a.distanceKm ? ` · ${units === 'IMPERIAL' ? `${(Number(a.distanceKm) / 1.609).toFixed(1)} mi` : `${a.distanceKm} km`}` : ''}<span className="ml-2 text-xs text-muted-foreground">{fmtDateTime(a.startedAt)}</span></span><Button size="icon" variant="ghost" aria-label="Delete" onClick={() => ask({ title: 'Delete this activity?', run: () => delAct.mutateAsync(a.id) })}><Trash2 /></Button></li>)}</ul>}</QueryBoundary></CardContent>
            </Card>
          </div>
        </>
      )}
      {petId && (
        <>
          <QuickFormDialog open={weightOpen} onOpenChange={setWeightOpen} title={`Log ${pet?.name}'s weight`} fields={[{ name: 'weight', label: `Weight (${unit})`, type: 'number', step: '0.01', required: true }, { name: 'measuredAt', label: 'Measured at', type: 'datetime-local', defaultValue: nowLocal(), max: nowLocal() }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
            onSubmit={async (v) => { await api.post(`/pets/${petId}/weight`, { weightKg: Math.round(toKg(Number(v.weight), units) * 1000) / 1000, measuredAt: localToIso(v.measuredAt), notes: v.notes || undefined }); refresh(); qc.invalidateQueries({ queryKey: petKeys.all }); toast.success('Weight saved'); }} />
          <QuickFormDialog open={actOpen} onOpenChange={setActOpen} title="Log activity" fields={[{ name: 'type', label: 'Type', type: 'select', options: TYPES, required: true, defaultValue: 'WALK' }, { name: 'startedAt', label: 'Started', type: 'datetime-local', defaultValue: nowLocal() }, { name: 'durationMinutes', label: 'Duration (minutes)', type: 'number', required: true }, { name: 'distance', label: `Distance (${units === 'IMPERIAL' ? 'mi' : 'km'})`, type: 'number', step: '0.01' }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
            onSubmit={async (v) => { await api.post(`/pets/${petId}/activity`, { type: v.type, startedAt: localToIso(v.startedAt), durationMinutes: Number(v.durationMinutes), distanceKm: v.distance ? Math.round((units === 'IMPERIAL' ? Number(v.distance) * 1.609 : Number(v.distance)) * 100) / 100 : undefined, notes: v.notes || undefined }); refresh(); toast.success('Activity saved'); }} />
          <QuickFormDialog open={goalOpen} onOpenChange={setGoalOpen} title="Daily activity goal" description="Agree a suitable goal with your veterinarian." fields={[{ name: 'goal', label: 'Minutes per day', type: 'number', defaultValue: String(summary.data?.goalMinutes ?? '') }, { name: 'target', label: `Target weight (${unit})`, type: 'number', step: '0.1', defaultValue: w?.targetWeightKg ? fromKg(w.targetWeightKg, units).toFixed(1) : '' }]}
            onSubmit={async (v) => { await api.patch(`/pets/${petId}`, { dailyActivityGoalMin: v.goal ? Number(v.goal) : undefined, targetWeightKg: v.target ? Math.round(toKg(Number(v.target), units) * 1000) / 1000 : undefined }); refresh(); qc.invalidateQueries({ queryKey: petKeys.all }); toast.success('Goals saved'); }} />
        </>
      )}
    </>
  );
}
export default function ActivityPage() {
  return <Suspense><ActivityInner /></Suspense>;
}

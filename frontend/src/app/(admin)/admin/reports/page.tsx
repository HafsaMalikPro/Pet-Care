'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DailyBars } from '@/components/charts/line-chart';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader, Stat } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { Analytics } from '@/types/admin';

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function AdminReports() {
  const [r, setR] = useState(() => ({ from: iso(new Date(Date.now() - 30 * 86_400_000)), to: iso(new Date()) }));
  const q = useQuery({ queryKey: ['admin', 'analytics', r.from, r.to], queryFn: () => api.get<Analytics>('/admin/analytics', { query: { from: new Date(`${r.from}T00:00:00`).toISOString(), to: new Date(`${r.to}T23:59:59`).toISOString() } }) });
  const p = q.data?.period;
  return (
    <>
      <PageHeader title="Platform reports" actions={<div className="flex items-center gap-2"><Input type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} aria-label="From" /><span>–</span><Input type="date" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} aria-label="To" /></div>} />
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError || !q.data || !p ? <ErrorState error={q.error} /> : <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5"><Stat label="New users" value={p.newUsers} /><Stat label="Appointments" value={p.appointments} tone="accent" /><Stat label="Completion" value={p.appointments ? `${((p.completed / p.appointments) * 100).toFixed(0)}%` : '—'} tone="success" /><Stat label="Cancellation rate" value={`${(p.cancellationRate * 100).toFixed(1)}%`} tone="warning" /><Stat label="No-shows" value={p.noShow} tone="danger" /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader><CardTitle>Sign-ups per day</CardTitle></CardHeader><CardContent>{q.data.series.signups.length ? <DailyBars data={q.data.series.signups.map((s) => ({ x: fmtDate(s.day, 'd MMM'), y: s.count }))} unit="users" /> : <p className="text-sm text-muted-foreground">No sign-ups in this period.</p>}</CardContent></Card>
          <Card><CardHeader><CardTitle>Appointments per day</CardTitle></CardHeader><CardContent>{q.data.series.appointments.length ? <DailyBars data={q.data.series.appointments.map((s) => ({ x: fmtDate(s.day, 'd MMM'), y: s.count }))} unit="appointments" /> : <p className="text-sm text-muted-foreground">No appointments in this period.</p>}</CardContent></Card>
        </div>
        <p className="text-xs text-muted-foreground">Failed notification deliveries in period: {p.failedNotifications}. No-shows: {p.noShow}.</p>
      </div>}
    </>
  );
}

'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader, Stat } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Report { advanced: boolean; appointments: { total: number; completed: number; cancelled: number; noShow: number; cancellationRate: number; noShowRate: number }; newPatients: number; doctors: { doctorId: string; name: string; appointments: number; completed: number; noShows: number; signedConsultations: number }[] | null; services: { serviceId: string; name: string; completed: number }[] | null; invoiced: { total: number; count: number; byDay: { day: string; amount: number }[] } | null }
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function ReportsPage() {
  const clinic = useClinic();
  const [range, setRange] = useState(() => ({ from: iso(new Date(Date.now() - 30 * 86_400_000)), to: iso(new Date()) }));
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'reports', range.from, range.to), queryFn: () => api.get<Report>('/clinic/reports', { clinic: true, query: { from: new Date(`${range.from}T00:00:00`).toISOString(), to: new Date(`${range.to}T23:59:59`).toISOString() } }) });
  const r = q.data;
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  return (
    <>
      <PageHeader title="Reports" description="Live figures from your appointments, consultations and invoices." actions={<div className="flex items-center gap-2"><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="From" /><span>–</span><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="To" /></div>} />
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError || !r ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Appointments" value={r.appointments.total} /><Stat label="Completed" value={r.appointments.completed} tone="success" /><Stat label="Cancellation rate" value={pct(r.appointments.cancellationRate)} tone="warning" /><Stat label="No-show rate" value={pct(r.appointments.noShowRate)} tone="danger" /><Stat label="New patients" value={r.newPatients} tone="accent" />
          </div>
          {r.invoiced && (
            <Card><CardHeader><CardTitle>Invoiced · {money(r.invoiced.total, clinic.currency)} ({r.invoiced.count} invoice{r.invoiced.count === 1 ? '' : 's'})</CardTitle></CardHeader><CardContent>
              {!r.invoiced.byDay.length ? <p className="text-sm text-muted-foreground">No invoices issued in this period.</p> : <div className="h-60" role="img" aria-label="Invoiced amount by day"><ResponsiveContainer><BarChart data={r.invoiced.byDay.map((d) => ({ x: fmtDate(d.day, 'd MMM'), y: Math.round(d.amount * 100) / 100 }))}><CartesianGrid stroke="#ebe8f4" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="x" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={50} /><Tooltip formatter={(v) => [money(Number(v), clinic.currency), 'Invoiced']} /><Bar dataKey="y" fill="#6941c6" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}
              <p className="mt-2 text-xs text-muted-foreground">Issued, non-void invoices. PetCare does not process payments.</p>
            </CardContent></Card>
          )}
          {!r.advanced ? <InlineAlert title="Doctor and service breakdowns">Not enabled for your clinic’s access tier. Contact PetCare support.</InlineAlert> : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHeader><CardTitle>Doctor performance</CardTitle></CardHeader><Table><THead><TR><TH>Doctor</TH><TH>Appts</TH><TH>Completed</TH><TH>No-shows</TH><TH>Signed records</TH></TR></THead><TBody>{r.doctors?.map((d) => <TR key={d.doctorId}><TD>{d.name}</TD><TD>{d.appointments}</TD><TD>{d.completed}</TD><TD>{d.noShows}</TD><TD>{d.signedConsultations}</TD></TR>)}</TBody></Table></Card>
              <Card><CardHeader><CardTitle>Top services</CardTitle></CardHeader><Table><THead><TR><TH>Service</TH><TH>Completed</TH></TR></THead><TBody>{r.services?.map((s) => <TR key={s.serviceId ?? s.name}><TD>{s.name}</TD><TD>{s.completed}</TD></TR>)}</TBody></Table></Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}

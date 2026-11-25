'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck2, ClipboardList, Clock, CreditCard, Stethoscope, UserCheck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader, Stat } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';
import { api } from '@/lib/api';
import { fmtDate, fmtTime, money } from '@/lib/format';

interface Dash {
  timezone: string; date: string;
  today: Record<'total' | 'pending' | 'confirmed' | 'checkedIn' | 'inProgress' | 'completed' | 'cancelled' | 'noShow', number>;
  schedule: { id: string; startAt: string; status: string; pet: { name: string; species: { name: string } }; doctor: { displayName: string }; service: { name: string } | null }[];
  pendingTotal: number;
  doctorAvailability: { id: string; displayName: string; working: boolean; onLeave: boolean; hours: string[]; appointmentsToday: number }[];
  followUps: { id: string; followUpDate: string; followUpInstructions: string | null; pet: { id: string; name: string } }[];
  recentPatients: { completedAt: string; pet: { id: string; name: string; species: { name: string } } }[];
  billing: { issuedInvoices: number; issuedTotal: number; invoicedThisMonth: number } | null;
  lowStock: { id: string; name: string; quantityOnHand: number; reorderLevel: number }[] | null;
}

export default function ClinicDashboardPage() {
  const clinic = useClinic();
  const key = clinicKeys.sub(clinic.clinicId, 'dashboard');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Dash>('/clinic/dashboard', { clinic: true }), refetchInterval: 120_000 });
  useRealtimeInvalidate('appointment.changed', [key]);
  const d = q.data;
  return (
    <>
      <PageHeader title={clinic.name} description={d ? `Today, ${fmtDate(`${d.date}T12:00:00Z`, 'EEEE d MMMM')} (${d.timezone})` : 'Today'} actions={clinic.can('clinic:appointments.manage') && <Button asChild><Link href="/clinic/appointments?new=1">New appointment</Link></Button>} />
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} className="mb-6" />}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {!d ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[92px]" />) : (<>
          <Stat label="Today’s appointments" value={d.today.total} icon={ClipboardList} />
          <Stat label="Awaiting confirmation" value={d.pendingTotal} icon={Clock} tone="warning" hint={`${d.today.pending} today`} />
          <Stat label="Confirmed" value={d.today.confirmed} icon={CalendarCheck2} tone="success" />
          <Stat label="Checked in" value={d.today.checkedIn} icon={UserCheck} />
          <Stat label="In consultation / done" value={`${d.today.inProgress} / ${d.today.completed}`} icon={Stethoscope} tone="accent" />
          <Stat label="Cancelled / no-show" value={`${d.today.cancelled} / ${d.today.noShow}`} icon={XCircle} tone="danger" />
        </>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Today’s schedule</CardTitle><Link href="/clinic/calendar" className="text-xs text-primary hover:underline">Open calendar</Link></CardHeader>
          <CardContent>{!d ? <Skeleton className="h-40" /> : !d.schedule.length ? <p className="text-sm text-muted-foreground">No appointments today.</p> : (
            <ul className="divide-y">{d.schedule.map((a) => (
              <li key={a.id}><Link href={`/clinic/appointments?open=${a.id}`} className="flex flex-wrap items-center gap-3 py-2.5 text-sm hover:bg-muted/30">
                <span className="w-12 font-mono tabular-nums text-muted-foreground">{fmtTime(a.startAt, d.timezone)}</span>
                <span className="min-w-0 flex-1"><span className="font-medium">{a.pet.name}</span> <span className="text-muted-foreground">({a.pet.species.name}) · {a.service?.name} · {a.doctor.displayName}</span></span>
                <StatusBadge status={a.status} />
              </Link></li>
            ))}</ul>
          )}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Doctor availability</CardTitle></CardHeader>
          <CardContent>{d?.doctorAvailability.map((doc) => (
            <div key={doc.id} className="flex items-center justify-between py-1.5 text-sm"><span>{doc.displayName}</span>{doc.onLeave ? <Badge tone="warning">On leave</Badge> : doc.working ? <span className="text-xs text-muted-foreground">{doc.hours.join(', ')} · {doc.appointmentsToday} appt</span> : <Badge>Not working</Badge>}</div>
          ))}</CardContent>
        </Card>
        {d?.billing && (
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><CreditCard className="h-4 w-4" /> Invoicing</CardTitle><Link href="/clinic/billing" className="text-xs text-primary hover:underline">Invoices</Link></CardHeader>
            <CardContent className="space-y-1.5 text-sm"><p className="flex justify-between"><span className="text-muted-foreground">Invoiced this month</span><span className="font-medium">{money(d.billing.invoicedThisMonth, clinic.currency)}</span></p><p className="flex justify-between"><span className="text-muted-foreground">Issued invoices</span><span className="font-medium">{d.billing.issuedInvoices}</span></p><p className="flex justify-between"><span className="text-muted-foreground">Issued total</span><span className="font-medium">{money(d.billing.issuedTotal, clinic.currency)}</span></p></CardContent></Card>
        )}
        {d?.lowStock && (
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" /> Inventory alerts</CardTitle><Link href="/clinic/inventory" className="text-xs text-primary hover:underline">Inventory</Link></CardHeader>
            <CardContent>{!d.lowStock.length ? <p className="text-sm text-muted-foreground">All items above reorder level.</p> : <ul className="space-y-1 text-sm">{d.lowStock.map((i) => <li key={i.id} className="flex justify-between"><span>{i.name}</span><span className="text-danger">{i.quantityOnHand} left (reorder at {i.reorderLevel})</span></li>)}</ul>}</CardContent></Card>
        )}
        <Card><CardHeader><CardTitle>Upcoming follow-ups</CardTitle></CardHeader>
          <CardContent>{!d?.followUps.length ? <p className="text-sm text-muted-foreground">No follow-ups due in the next 2 weeks.</p> : <ul className="space-y-1.5 text-sm">{d.followUps.map((f) => <li key={f.id} className="flex justify-between gap-2"><Link href={`/clinic/patients/${f.pet.id}`} className="hover:underline">{f.pet.name}</Link><span className="text-muted-foreground">{fmtDate(f.followUpDate)}</span></li>)}</ul>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Recent patients</CardTitle></CardHeader>
          <CardContent>{!d?.recentPatients.length ? <p className="text-sm text-muted-foreground">No completed visits yet.</p> : <ul className="space-y-1.5 text-sm">{d.recentPatients.map((r) => <li key={r.pet.id} className="flex justify-between gap-2"><Link href={`/clinic/patients/${r.pet.id}`} className="hover:underline">{r.pet.name} <span className="text-muted-foreground">({r.pet.species.name})</span></Link><span className="text-muted-foreground">{fmtDate(r.completedAt)}</span></li>)}</ul>}</CardContent></Card>
      </div>
    </>
  );
}

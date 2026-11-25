'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, CalendarCheck, ChevronRight, LifeBuoy, PawPrint, ShieldCheck, Star, Users } from 'lucide-react';
import Link from 'next/link';
import { AreaChart, dailySeries, Donut, Sparkline } from '@/components/charts/mini';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton, Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { Analytics } from '@/types/admin';

function Kpi({ label, value, sub, icon: Icon, tone, trend }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon: typeof Users; tone: string; trend?: number[] }) {
  return (
    <div className="rounded-2xl border border-border/80 bg-surface p-5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-3">
        <span className={cn('flex h-11 w-11 items-center justify-center rounded-2xl', tone)}><Icon className="h-5 w-5" /></span>
        <div className="min-w-0"><p className="truncate text-xs font-medium text-muted-foreground">{label}</p><p className="text-2xl font-bold tabular-nums leading-tight">{value}</p></div>
      </div>
      {sub && <p className="mt-2 text-xs text-muted-foreground">{sub}</p>}
      {trend && <Sparkline values={trend} className={cn('mt-2', tone.split(' ').find((c) => c.startsWith('text-')))} />}
    </div>
  );
}

export default function AdminDashboard() {
  const q = useQuery({ queryKey: ['admin', 'analytics', '30d'], queryFn: () => api.get<Analytics>('/admin/analytics') });
  if (q.isLoading) return <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div><CardSkeleton rows={6} /></div>;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { totals: t, period: p, series } = q.data;
  const signups = dailySeries(series.signups);
  const appts = dailySeries(series.appointments);
  const other = Math.max(0, p.appointments - p.completed - p.cancelled - p.noShow);
  const queue = [
    { href: '/admin/verification', label: 'Clinics awaiting verification', n: t.pendingVerification, icon: ShieldCheck, tone: 'bg-primary-soft text-primary' },
    { href: '/admin/reviews', label: 'Reported reviews', n: t.reportedReviews, icon: Star, tone: 'bg-warning-soft text-warning' },
    { href: '/admin/support', label: 'Open support tickets', n: t.openTickets, icon: LifeBuoy, tone: 'bg-info-soft text-info' },
  ];
  return (
    <>
      <PageHeader title="Platform overview" description="Live totals. Activity covers the last 30 days." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Registered users" value={t.users} sub={<><span className="font-semibold text-success">+{p.newUsers}</span> in 30 days</>} icon={Users} tone="bg-primary-soft text-primary" trend={signups.map((s) => s.count)} />
        <Kpi label="Appointments (30 days)" value={p.appointments} sub={<>{p.completed} completed</>} icon={CalendarCheck} tone="bg-success-soft text-success" trend={appts.map((s) => s.count)} />
        <Kpi label="Active pet profiles" value={t.pets} sub="Excludes demo data" icon={PawPrint} tone="bg-accent-soft text-accent" />
        <Kpi label="Clinics" value={t.clinics} sub={<><span className="font-semibold text-success">{t.verifiedClinics}</span> verified · {t.pendingVerification} pending</>} icon={Building2} tone="bg-info-soft text-info" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader><div><CardTitle>Activity</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Daily sign-ups and booked appointments, last 30 days</p></div></CardHeader>
          <CardContent><AreaChart label="Daily sign-ups and appointments over the last 30 days" series={[{ name: 'Appointments', color: '#6941c6', points: appts }, { name: 'Sign-ups', color: '#12804a', points: signups }]} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Needs attention</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-2">{queue.map((x) => (
              <li key={x.href}><Link href={x.href} className="flex items-center gap-3 rounded-xl border border-border/80 p-3 transition-colors hover:border-primary/30 hover:bg-primary-soft/50">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', x.tone)}><x.icon className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{x.label}</span>
                <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', x.n ? 'bg-accent text-white' : 'bg-muted text-muted-foreground')}>{x.n}</span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </Link></li>
            ))}</ul>
            <div className={cn('mt-4 flex items-start gap-3 rounded-xl p-3 text-sm', p.failedNotifications ? 'bg-danger-soft' : 'bg-success-soft')}>
              <AlertTriangle className={cn('mt-0.5 h-4 w-4 shrink-0', p.failedNotifications ? 'text-danger' : 'text-success')} />
              <div><p className="font-semibold">{p.failedNotifications ? `${p.failedNotifications} failed notifications` : 'No failed notifications'}</p><p className="text-xs text-muted-foreground">Email, SMS and push deliveries in the last 30 days</p></div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><div><CardTitle>Appointment outcomes</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Last 30 days</p></div><Link href="/admin/reports" className="text-xs font-semibold text-primary hover:underline">Detailed reports</Link></CardHeader>
          <CardContent>
            <Donut label="Appointment outcomes" centre={String(p.appointments)} caption="appointments" parts={[
              { name: 'Completed', value: p.completed, color: '#12804a' },
              { name: 'Upcoming or in progress', value: other, color: '#6941c6' },
              { name: 'Cancelled', value: p.cancelled, color: '#e8684a' },
              { name: 'No-show', value: p.noShow, color: '#c0262d' },
            ]} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Clinic network</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {[
              { label: 'Verified clinics', value: t.verifiedClinics, of: t.clinics, color: 'bg-success' },
              { label: 'Awaiting verification', value: t.pendingVerification, of: t.clinics, color: 'bg-warning' },
              { label: 'Cancellation rate', value: Math.round(p.cancellationRate * 100), of: 100, color: 'bg-accent', pct: true },
            ].map((r) => (
              <div key={r.label}>
                <div className="mb-1.5 flex justify-between text-sm"><span className="text-muted-foreground">{r.label}</span><span className="font-semibold tabular-nums">{r.pct ? `${r.value}%` : `${r.value} / ${r.of}`}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', r.color)} style={{ width: `${r.of ? Math.min(100, (r.value / r.of) * 100) : 0}%` }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

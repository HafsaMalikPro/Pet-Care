'use client';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Plus, Video } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { Appointment } from '@/types/clinic';

export default function AppointmentsPage() {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['appointments', scope, page], queryFn: () => api.list<Appointment>('/appointments', { query: { scope, page, pageSize: 15 } }) });
  return (
    <>
      <PageHeader title="Appointments" description="Every booking with its current status and clinic time." actions={<Button asChild><Link href="/appointments/new"><Plus /> Book appointment</Link></Button>} />
      <Tabs value={scope} onValueChange={(v) => { setScope(v as 'upcoming' | 'past'); setPage(1); }}><TabsList className="mb-4"><TabsTrigger value="upcoming">Upcoming</TabsTrigger><TabsTrigger value="past">Past & cancelled</TabsTrigger></TabsList></Tabs>
      {q.isLoading ? <CardSkeleton rows={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? (
        <EmptyState icon={CalendarDays} title={scope === 'upcoming' ? 'No upcoming appointments' : 'No past appointments'} action={scope === 'upcoming' ? <Button asChild><Link href="/appointments/new">Book an appointment</Link></Button> : undefined} />
      ) : (
        <Card>
          <ul className="divide-y">{q.data.data.map((a) => (
            <li key={a.id}><Link href={`/appointments/${a.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-muted/40">
              <div className="w-40 shrink-0 text-sm"><p className="font-medium">{fmtDateTime(a.startAt, a.branch.timezone, 'EEE d MMM')}</p><p className="text-muted-foreground">{fmtDateTime(a.startAt, a.branch.timezone, 'HH:mm zzz')}</p></div>
              <div className="min-w-0 flex-1 text-sm"><p className="font-medium">{a.pet.name} · {a.service?.name ?? 'Appointment'} {a.type === 'VIRTUAL' && <Badge tone="info" className="ml-1"><Video className="h-3 w-3" /> Video</Badge>}</p><p className="truncate text-muted-foreground">{a.doctor.displayName} · {a.clinic.name}, {a.branch.name}</p></div>
              <StatusBadge status={a.status} />
            </Link></li>
          ))}</ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </Card>
      )}
    </>
  );
}

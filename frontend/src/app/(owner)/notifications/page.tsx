'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Pagination } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fromNow } from '@/lib/format';
import { cn, titleCase } from '@/lib/utils';
import { deliveryLabel, type ChannelDelivery } from '@/lib/delivery-status';

interface N { id: string; category: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string; deliveries?: ChannelDelivery[] }

export default function NotificationsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(false);
  const q = useQuery({ queryKey: ['notifications', page, unread], queryFn: () => api.list<N>('/notifications', { query: { page, pageSize: 20, unread: unread ? 'true' : undefined } }) });
  const inv = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/notifications/${id}/read`), onSuccess: inv, meta: { silent: true } });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: inv });
  return (
    <>
      <PageHeader title="Notifications" description="Appointment, vaccination, medication, lab and care updates." actions={<><Button variant="outline" onClick={() => setUnread((u) => !u)}>{unread ? 'Show all' : 'Unread only'}</Button><Button variant="outline" onClick={() => readAll.mutate()} loading={readAll.isPending}><CheckCheck /> Mark all read</Button><Button variant="ghost" asChild><Link href="/settings?tab=notifications">Preferences</Link></Button></>} />
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Bell} title={unread ? 'You’re all caught up' : 'No notifications yet'} /> : (
        <Card>
          <ul className="divide-y">{q.data.data.map((n) => {
            const content = (<><div className="flex items-start justify-between gap-3"><p className={cn('text-sm', !n.readAt && 'font-semibold')}>{n.title}</p><span className="shrink-0 text-xs text-muted-foreground">{fromNow(n.createdAt)}</span></div><p className="mt-0.5 text-sm text-muted-foreground">{n.body}</p><p className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground/80">{titleCase(n.category)}</p>{n.deliveries?.length ? <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="delivery-status">{n.deliveries.map(deliveryLabel).join(' · ')}</p> : null}</>);
            return (
              <li key={n.id} className={cn('relative px-5 py-3.5', !n.readAt && 'bg-primary-soft/30')}>
                {!n.readAt && <span className="absolute left-2 top-5 h-1.5 w-1.5 rounded-full bg-primary" aria-label="Unread" />}
                {n.link ? <Link href={n.link} onClick={() => !n.readAt && read.mutate(n.id)} className="block">{content}</Link> : <button className="block w-full text-left" onClick={() => !n.readAt && read.mutate(n.id)}>{content}</button>}
              </li>
            );
          })}</ul>
          <Pagination meta={q.data.meta} onPage={setPage} />
        </Card>
      )}
    </>
  );
}

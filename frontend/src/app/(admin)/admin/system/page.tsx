'use client';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

interface QueueStat { queue: string; counts: Record<'waiting' | 'active' | 'delayed' | 'failed' | 'paused' | 'completed', number>; recentFailures: { id: string; name: string; attemptsMade: number; failedAt: string | null; reason: string }[] }
interface Workers { status: string; workers: number; lastHeartbeatSecondsAgo: number | null }

/** Background processing health: worker heartbeat and per-queue job counts with the latest failures. */
export default function AdminSystemPage() {
  const queues = useQuery({ queryKey: ['admin', 'queues'], queryFn: () => api.get<QueueStat[]>('/admin/queues'), refetchInterval: 15_000 });
  const workers = useQuery({
    queryKey: ['admin', 'workers'], refetchInterval: 15_000, meta: { silent: true },
    // 503 means "no worker running": a state to show, not an error.
    queryFn: () => api.get<Workers>('/health/workers').catch((e) => (e instanceof ApiError && e.status === 503 ? { status: 'down', workers: 0, lastHeartbeatSecondsAgo: null } : Promise.reject(e))),
  });
  const failures = queues.data?.flatMap((q) => q.recentFailures.map((f) => ({ ...f, queue: q.queue }))) ?? [];
  return (
    <>
      <PageHeader title="System health" description="Background workers and job queues. Refreshes every 15 seconds." />
      <div className="space-y-6">
        <Card data-testid="workers">
          <CardHeader><div><CardTitle>Workers</CardTitle><CardDescription>Reminders, emails, document processing and exports run in the worker process.</CardDescription></div>
            {workers.data && <Badge tone={workers.data.status === 'ok' ? 'success' : 'danger'}>{workers.data.status === 'ok' ? `${workers.data.workers} running` : 'No worker running'}</Badge>}</CardHeader>
          <CardContent className="text-sm">
            {workers.isLoading ? <CardSkeleton rows={1} /> : workers.isError ? <ErrorState error={workers.error} onRetry={() => workers.refetch()} /> : workers.data?.status === 'ok'
              ? <p>Last heartbeat {workers.data.lastHeartbeatSecondsAgo}s ago.</p>
              : <InlineAlert tone="danger" title="No background worker is running">Reminders, emails and document processing are queued but not processed until a worker starts.</InlineAlert>}
          </CardContent>
        </Card>
        {queues.isLoading ? <CardSkeleton rows={6} /> : queues.isError ? <ErrorState error={queues.error} onRetry={() => queues.refetch()} /> : (
          <>
            <Card><Table><THead><TR><TH>Queue</TH><TH className="text-right">Waiting</TH><TH className="text-right">Active</TH><TH className="text-right">Delayed</TH><TH className="text-right">Failed</TH></TR></THead><TBody>
              {queues.data!.map((q) => <TR key={q.queue}><TD className="font-mono text-xs">{q.queue}</TD><TD className="text-right">{q.counts.waiting}</TD><TD className="text-right">{q.counts.active}</TD><TD className="text-right">{q.counts.delayed}</TD><TD className={`text-right ${q.counts.failed ? 'font-semibold text-danger' : ''}`}>{q.counts.failed}</TD></TR>)}
            </TBody></Table></Card>
            <Card><CardHeader><CardTitle>Recent failures</CardTitle></CardHeader><CardContent>
              {!failures.length ? <p className="text-sm text-muted-foreground">No failed jobs.</p> : (
                <ul className="divide-y text-sm">{failures.map((f) => <li key={`${f.queue}-${f.id}`} className="py-2"><p><span className="font-mono text-xs">{f.queue}</span> · {f.name} · {f.attemptsMade} attempts{f.failedAt ? ` · ${fmtDateTime(f.failedAt)}` : ''}</p><p className="text-xs text-muted-foreground">{f.reason || 'No reason recorded'}</p></li>)}</ul>
              )}
            </CardContent></Card>
          </>
        )}
      </div>
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy } from 'lucide-react';
import { useState } from 'react';
import { type Ticket, TicketThread } from '@/components/support/ticket-thread';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Checkbox } from '@/components/ui/switch';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { fromNow } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Row { id: string; subject: string; category: string; status: string; priority: string; updatedAt: string; requester: { email: string }; _count: { messages: number } }
const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

function TicketDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'ticket', id], queryFn: () => api.get<Ticket>(`/admin/support/${id}`) });
  const inv = (t: Ticket) => { qc.setQueryData(['admin', 'ticket', id], t); qc.invalidateQueries({ queryKey: ['admin', 'support'] }); };
  const reply = useMutation({ mutationFn: (body: string) => api.post<Ticket>(`/admin/support/${id}/messages`, { body }), meta: { silent: true }, onSuccess: inv });
  const update = useMutation({ mutationFn: (d: Record<string, string>) => api.patch<Ticket>(`/admin/support/${id}`, d), onSuccess: inv });
  const t = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent side="right" title={t?.subject ?? 'Ticket'} description={t ? `${t.requester?.profile ? `${t.requester.profile.firstName} ${t.requester.profile.lastName} · ` : ''}${t.requester?.email} · ${titleCase(t.category)}` : undefined}>
      {!t ? <CardSkeleton /> : <div className="space-y-4">
        <div className="flex flex-wrap gap-2"><Select className="w-40" value={t.status} onChange={(e) => update.mutate({ status: e.target.value })} aria-label="Status">{STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select><Select className="w-36" value={t.priority} onChange={(e) => update.mutate({ priority: e.target.value })} aria-label="Priority">{PRIORITIES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></div>
        <TicketThread t={t} staff onReply={(b) => reply.mutateAsync(b)} sending={reply.isPending} error={reply.error ? errorMessage(reply.error) : null} />
      </div>}
    </DialogContent></Dialog>
  );
}

export default function AdminSupport() {
  const [f, setF] = useState({ status: 'OPEN', priority: '', mine: false });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'support', f, page], queryFn: () => api.list<Row>('/admin/support', { query: { status: f.status || undefined, priority: f.priority || undefined, mine: f.mine || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Support" description="Replies notify the user. Replying to an open ticket assigns it to you." />
      <div className="mb-4 flex flex-wrap items-center gap-2"><Select className="w-40" value={f.status} onChange={(e) => { setF({ ...f, status: e.target.value }); setPage(1); }} aria-label="Status"><option value="">All</option>{STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select><Select className="w-36" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} aria-label="Priority"><option value="">Any priority</option>{PRIORITIES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select><label className="flex items-center gap-2 text-sm"><Checkbox checked={f.mine} onCheckedChange={(c) => setF({ ...f, mine: c === true })} />Assigned to me</label></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={LifeBuoy} title="No tickets" /> : (
        <Card><Table><THead><TR><TH>Subject</TH><TH>From</TH><TH>Category</TH><TH>Priority</TH><TH>Status</TH><TH>Updated</TH></TR></THead><TBody>
          {q.data.data.map((t) => <TR key={t.id} className="cursor-pointer" onClick={() => setSel(t.id)}><TD className="font-medium">{t.subject}<span className="block text-xs text-muted-foreground">{t._count.messages} messages</span></TD><TD>{t.requester.email}</TD><TD>{titleCase(t.category)}</TD><TD>{titleCase(t.priority)}</TD><TD><StatusBadge status={t.status} /></TD><TD>{fromNow(t.updatedAt)}</TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {sel && <TicketDrawer id={sel} onClose={() => setSel(null)} />}
    </>
  );
}

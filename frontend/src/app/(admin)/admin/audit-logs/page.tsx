'use client';
import { useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

interface Log { id: string; action: string; entityType: string; entityId: string | null; clinicId: string | null; actorEmail: string | null; ipAddress: string | null; requestId: string | null; before: unknown; after: unknown; metadata: unknown; createdAt: string }

export default function AuditLogs() {
  const [f, setF] = useState({ action: '', entityType: '', entityId: '' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'audit', f, page], queryFn: () => api.list<Log>('/admin/audit-logs', { query: { action: f.action || undefined, entityType: f.entityType || undefined, entityId: f.entityId || undefined, page, pageSize: 50 } }) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setPage(1); };
  return (
    <>
      <PageHeader title="Audit logs" description="Append-only record of sensitive actions. Secrets are redacted before storage." />
      <div className="mb-4 flex flex-wrap gap-2"><Input className="w-52" placeholder="Action prefix (e.g. admin.)" value={f.action} onChange={set('action')} aria-label="Action" /><Input className="w-44" placeholder="Entity type" value={f.entityType} onChange={set('entityType')} aria-label="Entity type" /><Input className="w-72" placeholder="Entity ID" value={f.entityId} onChange={set('entityId')} aria-label="Entity ID" /></div>
      {q.isLoading ? <CardSkeleton rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={ScrollText} title="No entries" /> : (
        <Card><Table><THead><TR><TH>When</TH><TH>Actor</TH><TH>Action</TH><TH>Entity</TH><TH>IP · request</TH></TR></THead><TBody>
          {q.data.data.map((l) => <Fragment key={l.id}><TR className="cursor-pointer" onClick={() => setOpen(open === l.id ? null : l.id)}><TD className="whitespace-nowrap">{fmtDateTime(l.createdAt)}</TD><TD>{l.actorEmail ?? 'system'}</TD><TD className="font-mono text-xs">{l.action}</TD><TD className="text-xs">{l.entityType}<span className="block font-mono text-muted-foreground">{l.entityId}</span></TD><TD className="font-mono text-xs text-muted-foreground">{l.ipAddress ?? '—'}<span className="block">{l.requestId}</span></TD></TR>
            {open === l.id && <TR><TD colSpan={5}><pre className="max-h-64 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify({ before: l.before, after: l.after, metadata: l.metadata, clinicId: l.clinicId }, null, 2)}</pre></TD></TR>}</Fragment>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
    </>
  );
}

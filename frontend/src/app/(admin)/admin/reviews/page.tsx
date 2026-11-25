'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Rating } from '@/components/clinics/clinic-bits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface R { id: string; rating: number; title: string | null; body: string; status: string; createdAt: string; isVerifiedAppointment: boolean; clinic: { name: string }; author: { email: string }; clinicResponse: string | null; reports: { id: string; reason: string; status: string; createdAt: string }[] }

export default function AdminReviews() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ['admin', 'reviews', status, page], queryFn: () => api.list<R>('/admin/reviews', { query: { status: status || undefined, page, pageSize: 20 } }) });
  const mod = useMutation({ mutationFn: (v: { id: string; action: string }) => api.post(`/admin/reviews/${v.id}/moderate`, { action: v.action, note: notes[v.id] || undefined }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'reviews'] }); toast.success('Moderation saved'); } });
  return (
    <>
      <PageHeader title="Review moderation" description="Reviews are removed only when they break the guidelines, not because a clinic dislikes them." actions={<Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">Needs action</option><option value="PUBLISHED">Published</option><option value="HIDDEN">Hidden</option><option value="REMOVED">Removed</option></Select>} />
      {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Star} title="Nothing to moderate" /> : (
        <div className="space-y-3">{q.data.data.map((r) => (
          <Card key={r.id}><CardContent className="space-y-2 pt-4 text-sm">
            <div className="flex flex-wrap items-center gap-2"><Rating value={r.rating} count={1} /><StatusBadge status={r.status} />{r.isVerifiedAppointment && <Badge tone="success">Verified visit</Badge>}<span className="text-xs text-muted-foreground">{r.clinic.name} · {r.author.email} · {fmtDate(r.createdAt)}</span></div>
            {r.title && <p className="font-medium">{r.title}</p>}<p>{r.body}</p>
            {r.clinicResponse && <p className="rounded bg-muted p-2 text-xs">Clinic response: {r.clinicResponse}</p>}
            {!!r.reports.length && <ul className="rounded border border-warning/30 bg-warning-soft p-2 text-xs">{r.reports.map((x) => <li key={x.id}>Reported {fmtDate(x.createdAt)}: {x.reason} ({x.status.toLowerCase()})</li>)}</ul>}
            <div className="flex flex-wrap items-center gap-2"><Input className="max-w-sm" placeholder="Moderator note (optional)" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} aria-label="Moderator note" />
              {['PUBLISH', 'HIDE', 'REMOVE'].map((a) => <Button key={a} size="sm" variant={a === 'REMOVE' ? 'danger' : a === 'PUBLISH' ? 'default' : 'outline'} loading={mod.isPending && mod.variables?.id === r.id && mod.variables.action === a} onClick={() => mod.mutate({ id: r.id, action: a })}>{a === 'PUBLISH' ? 'Keep published' : a === 'HIDE' ? 'Hide' : 'Remove'}</Button>)}</div>
          </CardContent></Card>
        ))}<Pagination meta={q.data.meta} onPage={setPage} /></div>
      )}
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stethoscope } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Cred { id: string; type: string; title: string; issuingAuthority: string | null; licenseNumber: string | null; country: string | null; validUntil: string | null; status: string; createdAt: string; reviewNotes: string | null; doctor: { id: string; displayName: string; clinic: { id: string; name: string; country: string } } }

export default function AdminDoctors() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const [reject, setReject] = useState<Cred | null>(null);
  const q = useQuery({ queryKey: ['admin', 'credentials', status], queryFn: () => api.get<Cred[]>('/admin/doctor-credentials', { query: { status } }) });
  const approve = useMutation({ mutationFn: (id: string) => api.post(`/admin/doctor-credentials/${id}`, { status: 'VERIFIED' }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'credentials'] }); toast.success('Credential verified'); } });
  return (
    <>
      <PageHeader title="Veterinarian credentials" description="Verify licences against the issuing authority’s public register before approving." actions={<Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="PENDING">Pending</option><option value="VERIFIED">Verified</option><option value="REJECTED">Rejected</option><option value="EXPIRED">Expired</option></Select>} />
      {q.isLoading ? <CardSkeleton rows={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState icon={Stethoscope} title="Nothing here" /> : (
        <Card><Table><THead><TR><TH>Veterinarian</TH><TH>Credential</TH><TH>Authority · licence</TH><TH>Valid until</TH><TH>Status</TH><TH /></TR></THead><TBody>
          {q.data.map((c) => <TR key={c.id}><TD className="font-medium">{c.doctor.displayName}<span className="block text-xs text-muted-foreground">{c.doctor.clinic.name} · {c.doctor.clinic.country}</span></TD><TD>{c.title}<span className="block text-xs text-muted-foreground">{c.type}</span></TD><TD>{c.issuingAuthority ?? '—'}{c.licenseNumber ? ` · #${c.licenseNumber}` : ''}{c.country ? ` (${c.country})` : ''}</TD><TD>{c.validUntil ? fmtDate(c.validUntil) : '—'}</TD><TD><StatusBadge status={c.status} />{c.reviewNotes && <span className="block text-xs text-muted-foreground">{c.reviewNotes}</span>}</TD>
            <TD className="whitespace-nowrap text-right">{c.status === 'PENDING' && <><Button size="sm" loading={approve.isPending && approve.variables === c.id} onClick={() => approve.mutate(c.id)}>Verify</Button><Button size="sm" variant="ghost" onClick={() => setReject(c)}>Reject</Button></>}</TD></TR>)}
        </TBody></Table></Card>
      )}
      <QuickFormDialog key={reject?.id ?? 'none'} open={Boolean(reject)} onOpenChange={(o) => !o && setReject(null)} title="Reject credential" submitLabel="Reject" fields={[{ name: 'notes', label: 'Reason (shared with the clinic)', type: 'textarea', required: true }]} onSubmit={async (v) => { await api.post(`/admin/doctor-credentials/${reject!.id}`, { status: 'REJECTED', notes: v.notes }); qc.invalidateQueries({ queryKey: ['admin', 'credentials'] }); toast.success('Credential rejected'); }} />
    </>
  );
}

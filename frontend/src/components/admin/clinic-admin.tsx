'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Row { id: string; name: string; slug: string; country: string; city: string | null; verificationStatus: string; isDemo: boolean; createdAt: string; doctors: number; appointments: number }
interface Detail { id: string; name: string; slug: string; legalName: string; registrationNumber: string | null; country: string; email: string; phone: string; website: string | null; verificationStatus: string; responsibleVetName: string | null; createdAt: string; branches: { id: string; name: string; addressLine1: string; city: string; country: string; isMain: boolean }[]; verificationReviews: { id: string; fromStatus: string | null; toStatus: string; notes: string | null; createdAt: string }[]; members: { user: { email: string; profile: { firstName: string; lastName: string } | null } }[]; doctors: { id: string; displayName: string; credentials: { id: string; title: string; status: string; licenseNumber: string | null }[] }[]; documents: { id: string; title: string; url: string | null }[] }

const ACTIONS: Record<string, { action: string; label: string; tone?: 'danger' }[]> = {
  PENDING: [{ action: 'START_REVIEW', label: 'Start review' }, { action: 'REJECT', label: 'Reject', tone: 'danger' }],
  UNDER_REVIEW: [{ action: 'APPROVE', label: 'Approve & verify' }, { action: 'REJECT', label: 'Reject', tone: 'danger' }],
  VERIFIED: [{ action: 'SUSPEND', label: 'Suspend', tone: 'danger' }],
  SUSPENDED: [{ action: 'REINSTATE_REVIEW', label: 'Re-open review' }],
  REJECTED: [{ action: 'REINSTATE_REVIEW', label: 'Re-open review' }],
};

function ClinicDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');
  const q = useQuery({ queryKey: ['admin', 'clinic', id], queryFn: () => api.get<Detail>(`/admin/clinics/${id}`) });
  const act = useMutation({ mutationFn: (action: string) => api.post(`/admin/clinics/${id}/verification`, { action, notes: notes || undefined }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin'] }); setNotes(''); toast.success('Verification updated; the clinic has been notified'); } });
  const c = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent side="right" title={c?.name ?? 'Clinic'} description={c ? `${c.legalName} · ${c.country}` : undefined}>
      {!c ? <CardSkeleton /> : <div className="space-y-4 text-sm">
        <div className="flex items-center gap-2"><StatusBadge status={c.verificationStatus} />{c.verificationStatus === 'VERIFIED' && <Link className="inline-flex items-center gap-1 text-primary hover:underline" href={`/clinics/${c.slug}`} target="_blank">Public profile <ExternalLink className="h-3 w-3" /></Link>}</div>
        <dl className="grid grid-cols-[140px_1fr] gap-1"><dt className="text-muted-foreground">Registration no.</dt><dd>{c.registrationNumber ?? '—'}</dd><dt className="text-muted-foreground">Responsible vet</dt><dd>{c.responsibleVetName ?? '—'}</dd><dt className="text-muted-foreground">Contact</dt><dd>{c.email} · {c.phone}</dd><dt className="text-muted-foreground">Website</dt><dd>{c.website ?? '—'}</dd><dt className="text-muted-foreground">Admins</dt><dd>{c.members.map((m) => m.user.profile ? `${m.user.profile.firstName} ${m.user.profile.lastName} (${m.user.email})` : m.user.email).join(', ')}</dd><dt className="text-muted-foreground">Registered</dt><dd>{fmtDate(c.createdAt)}</dd></dl>
        <div><p className="mb-1 font-medium">Branches</p><ul className="text-muted-foreground">{c.branches.map((b) => <li key={b.id}>{b.name}{b.isMain ? ' (main)' : ''}: {b.addressLine1}, {b.city}, {b.country}</li>)}</ul></div>
        <div><p className="mb-1 font-medium">Verification documents</p>{c.documents.length ? <ul>{c.documents.map((d) => <li key={d.id}>{d.url ? <a className="text-primary hover:underline" href={d.url} target="_blank" rel="noreferrer">{d.title}</a> : `${d.title} (unavailable)`}</li>)}</ul> : <InlineAlert tone="warning">No documents uploaded yet.</InlineAlert>}</div>
        <div><p className="mb-1 font-medium">Veterinarians</p><ul className="space-y-0.5">{c.doctors.map((d) => <li key={d.id}>{d.displayName}: {d.credentials.length ? d.credentials.map((cr) => <Badge key={cr.id} tone={cr.status === 'VERIFIED' ? 'success' : cr.status === 'PENDING' ? 'warning' : 'danger'} className="mr-1">{cr.title}{cr.licenseNumber ? ` #${cr.licenseNumber}` : ''}</Badge>) : <span className="text-muted-foreground">no credentials submitted</span>}</li>)}</ul></div>
        {!!ACTIONS[c.verificationStatus]?.length && <div className="space-y-2 border-t pt-3">
          {act.error && <InlineAlert tone="danger">{errorMessage(act.error)}</InlineAlert>}
          <Field label="Notes to the clinic (shown in their verification tab)" htmlFor="cv-notes"><Textarea id="cv-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2">{ACTIONS[c.verificationStatus].map((a) => <Button key={a.action} size="sm" variant={a.tone === 'danger' ? 'danger' : 'default'} loading={act.isPending && act.variables === a.action} disabled={a.tone === 'danger' && !notes.trim()} onClick={() => act.mutate(a.action)}>{a.label}</Button>)}</div>
          <p className="text-xs text-muted-foreground">Rejections and suspensions require a note.</p>
        </div>}
        <div><p className="mb-1 font-medium">History</p><ul className="space-y-1 text-xs text-muted-foreground">{c.verificationReviews.map((r) => <li key={r.id}>{fmtDateTime(r.createdAt)}: {r.fromStatus ? `${titleCase(r.fromStatus)} → ` : ''}{titleCase(r.toStatus)}{r.notes ? ` · “${r.notes}”` : ''}</li>)}</ul></div>
      </div>}
    </DialogContent></Dialog>
  );
}

export function ClinicAdminTable({ statuses }: { statuses: string[] }) {
  const [status, setStatus] = useState(statuses[0] ?? '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'clinics', status, search, page], queryFn: () => api.list<Row>('/admin/clinics', { query: { status: status || undefined, q: search || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Clinic name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search" /><Select className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status">{statuses.map((s) => <option key={s} value={s}>{s ? titleCase(s) : 'All statuses'}</option>)}</Select></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Building2} title="No clinics" /> : (
        <Card><Table><THead><TR><TH>Clinic</TH><TH>Location</TH><TH>Status</TH><TH>Doctors</TH><TH>Appointments</TH><TH>Registered</TH></TR></THead><TBody>
          {q.data.data.map((c) => <TR key={c.id} className="cursor-pointer" onClick={() => setSel(c.id)}><TD className="font-medium">{c.name} {c.isDemo && <DemoBadge />}</TD><TD>{[c.city, c.country].filter(Boolean).join(', ')}</TD><TD><StatusBadge status={c.verificationStatus} /></TD><TD>{c.doctors}</TD><TD>{c.appointments}</TD><TD>{fmtDate(c.createdAt)}</TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {sel && <ClinicDrawer id={sel} onClose={() => setSel(null)} />}
    </>
  );
}

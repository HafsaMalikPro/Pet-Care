'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { PatientPicker, type PatientRow } from '@/components/clinic/new-appointment';
import { LabValuesTable } from '@/components/medical/lab-values';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { LabOrder } from '@/types/ops';

const NEXT: Record<string, { status: string; label: string }[]> = {
  REQUESTED: [{ status: 'SAMPLE_COLLECTED', label: 'Sample collected' }, { status: 'SCHEDULED', label: 'Mark scheduled' }, { status: 'CANCELLED', label: 'Cancel' }],
  SCHEDULED: [{ status: 'SAMPLE_COLLECTED', label: 'Sample collected' }, { status: 'CANCELLED', label: 'Cancel' }],
  SAMPLE_COLLECTED: [{ status: 'PROCESSING', label: 'Start processing' }, { status: 'CANCELLED', label: 'Cancel' }],
};
type ValueRow = { analyte: string; value: string; unit: string; referenceLow: string; referenceHigh: string; referenceText: string; flag: string };
const emptyRow = (): ValueRow => ({ analyte: '', value: '', unit: '', referenceLow: '', referenceHigh: '', referenceText: '', flag: '' });

function NewOrder({ onClose, petId, consultationId }: { onClose: () => void; petId?: string; consultationId?: string }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [patient, setPatient] = useState<PatientRow | null>(petId ? ({ id: petId, name: 'Selected patient', species: { name: '', code: '' }, owner: { name: null, email: '', phone: null }, allergies: [], lastVisit: null, isDemo: false }) : null);
  const [items, setItems] = useState([{ testType: 'BLOOD', testName: '' }]);
  const [meta, setMeta] = useState({ priority: 'ROUTINE', laboratory: '', notes: '' });
  const save = useMutation({ mutationFn: () => api.post('/lab-orders', { petId: patient!.id, consultationId, ...meta, laboratory: meta.laboratory || undefined, notes: meta.notes || undefined, items: items.filter((i) => i.testName.trim()) }, { clinic: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Lab order created'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-2xl" title="New laboratory order">
      <div className="space-y-3">
        {!petId && <PatientPicker value={patient} onChange={setPatient} />}
        {items.map((it, i) => (
          <div key={i} className="flex gap-2"><Select className="w-36" value={it.testType} onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, testType: e.target.value } : y)))} aria-label="Test type">{['BLOOD', 'URINE', 'STOOL', 'IMAGING', 'OTHER'].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select><Input placeholder="Test name, e.g. CBC" value={it.testName} onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, testName: e.target.value } : y)))} aria-label="Test name" /><Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setItems((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button></div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setItems((x) => [...x, { testType: 'BLOOD', testName: '' }])}><Plus /> Test</Button>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Priority" htmlFor="lo-p"><Select id="lo-p" value={meta.priority} onChange={(e) => setMeta({ ...meta, priority: e.target.value })}><option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option><option value="STAT">STAT</option></Select></Field><Field label="Laboratory" htmlFor="lo-l"><Input id="lo-l" value={meta.laboratory} onChange={(e) => setMeta({ ...meta, laboratory: e.target.value })} placeholder="In-house or external lab" /></Field></div>
        <Field label="Notes" htmlFor="lo-n"><Textarea id="lo-n" value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></Field>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!patient || !items.some((i) => i.testName.trim())} loading={save.isPending} onClick={() => save.mutate()}>Create order</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function OrderDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'lab-order', id);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<LabOrder>(`/clinic/lab-orders/${id}`, { clinic: true }) });
  const [rows, setRows] = useState<ValueRow[]>([emptyRow()]);
  const [entering, setEntering] = useState(false);
  const [lab, setLab] = useState('');
  const [comments, setComments] = useState('');
  const inv = () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); };
  const move = useMutation({ mutationFn: (status: string) => api.post(`/clinic/lab-orders/${id}/status`, { status }, { clinic: true }), onSuccess: inv });
  const results = useMutation({ mutationFn: () => api.post(`/lab-orders/${id}/results`, { resultDate: new Date().toISOString(), laboratory: lab || undefined, values: rows.filter((r) => r.analyte && r.value).map((r) => ({ analyte: r.analyte, value: r.value, unit: r.unit || undefined, referenceLow: r.referenceLow ? Number(r.referenceLow) : undefined, referenceHigh: r.referenceHigh ? Number(r.referenceHigh) : undefined, referenceText: r.referenceText || undefined, flag: r.flag || undefined })) }, { clinic: true }), onSuccess: () => { inv(); setEntering(false); setRows([emptyRow()]); toast.success('Results saved; the ordering vet was notified'); } });
  const review = useMutation({ mutationFn: (resultId: string) => api.post(`/clinic/lab-results/${resultId}/review`, { vetComments: comments || undefined }, { clinic: true }), onSuccess: () => { inv(); toast.success('Reviewed and released to the owner'); } });
  const o = q.data;
  const latest = o?.results?.[0];
  const upd = (i: number, p: Partial<ValueRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}><DialogContent side="right" className="max-w-2xl" title={o ? `${o.pet.name} · ${o.items.map((i) => i.testName).join(', ')}` : 'Lab order'} description={o ? `${titleCase(o.priority)} · ordered by ${o.doctor.displayName} · ${fmtDateTime(o.requestedAt)}` : undefined}>
      {q.isLoading ? <CardSkeleton /> : q.isError ? <ErrorState error={q.error} /> : o && (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} />{o.laboratory && <Badge>{o.laboratory}</Badge>}</div>
          {o.notes && <p className="text-muted-foreground">{o.notes}</p>}
          {clinic.can('clinic:lab.process', 'clinic:lab.order') && NEXT[o.status] && <div className="flex flex-wrap gap-2">{NEXT[o.status].map((n) => <Button key={n.status} size="sm" variant={n.status === 'CANCELLED' ? 'ghost' : 'outline'} loading={move.isPending && move.variables === n.status} onClick={() => move.mutate(n.status)}>{n.label}</Button>)}</div>}
          {clinic.can('clinic:lab.process') && ['SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY', 'REVIEWED'].includes(o.status) && !entering && <Button size="sm" onClick={() => { setEntering(true); if (latest) setRows(latest.values.map((v) => ({ analyte: v.analyte, value: v.value, unit: v.unit ?? '', referenceLow: v.referenceLow?.toString() ?? '', referenceHigh: v.referenceHigh?.toString() ?? '', referenceText: v.referenceText ?? '', flag: v.flag === 'ABNORMAL' || v.flag === 'CRITICAL' ? v.flag : '' }))); }}>{latest ? 'Correct results (new version)' : 'Enter results'}</Button>}
          {entering && (
            <div className="space-y-2 rounded-lg border p-3">
              {results.error && <InlineAlert tone="danger">{errorMessage(results.error)}</InlineAlert>}
              <Field label="Laboratory / reference source" htmlFor="lr-lab"><Input id="lr-lab" value={lab} onChange={(e) => setLab(e.target.value)} /></Field>
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-2 gap-1.5 sm:grid-cols-[1.6fr_1fr_0.8fr_0.8fr_0.8fr_1fr_auto]">
                  <Input placeholder="Analyte" aria-label="Analyte" value={r.analyte} onChange={(e) => upd(i, { analyte: e.target.value })} />
                  <Input placeholder="Value" aria-label="Value" value={r.value} onChange={(e) => upd(i, { value: e.target.value })} />
                  <Input placeholder="Unit" aria-label="Unit" value={r.unit} onChange={(e) => upd(i, { unit: e.target.value })} />
                  <Input placeholder="Low" aria-label="Reference low" type="number" step="any" value={r.referenceLow} onChange={(e) => upd(i, { referenceLow: e.target.value })} />
                  <Input placeholder="High" aria-label="Reference high" type="number" step="any" value={r.referenceHigh} onChange={(e) => upd(i, { referenceHigh: e.target.value })} />
                  <Select aria-label="Lab flag" value={r.flag} onChange={(e) => upd(i, { flag: e.target.value })}><option value="">Auto</option><option value="ABNORMAL">Abnormal</option><option value="CRITICAL">Critical</option></Select>
                  <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
              ))}
              <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setRows((x) => [...x, emptyRow()])}><Plus /> Value</Button><Button size="sm" onClick={() => results.mutate()} loading={results.isPending}>Save results</Button><Button size="sm" variant="ghost" onClick={() => setEntering(false)}>Cancel</Button></div>
              <p className="text-xs text-muted-foreground">Numeric values are flagged automatically against the range you enter. Text results can be flagged manually.</p>
            </div>
          )}
          {latest && (
            <div className="space-y-2">
              <p className="text-xs font-semibold">Results (version {latest.version}){latest.reviewedAt ? ` · reviewed ${fmtDateTime(latest.reviewedAt)}` : ''}</p>
              <LabValuesTable values={latest.values} />
              {latest.vetComments && <p className="rounded-md bg-muted p-2">{latest.vetComments}</p>}
              {o.status === 'RESULT_READY' && clinic.can('clinic:lab.review') && (
                <div className="space-y-2 rounded-lg border p-3"><Field label="Comments for the owner" htmlFor="lr-c"><Textarea id="lr-c" value={comments} onChange={(e) => setComments(e.target.value)} /></Field><Button size="sm" loading={review.isPending} onClick={() => review.mutate(latest.id)}>Review & release to owner</Button></div>
              )}
              {(o.results?.length ?? 0) > 1 && <p className="text-xs text-muted-foreground">Earlier versions: {o.results!.slice(1).map((r) => `v${r.version}`).join(', ')} (kept for audit).</p>}
            </div>
          )}
          <div><p className="mb-1 text-xs font-semibold">History</p><ol className="space-y-1 text-xs">{o.statusHistory?.map((h) => <li key={h.id} className="flex gap-2"><span className="w-36 text-muted-foreground">{fmtDateTime(h.createdAt)}</span><StatusBadge status={h.toStatus} /><span className="text-muted-foreground">{h.note}</span></li>)}</ol></div>
        </div>
      )}
    </DialogContent></Dialog>
  );
}

function Inner() {
  const clinic = useClinic();
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'lab-orders', status, page), queryFn: () => api.list<LabOrder>('/clinic/lab-orders', { clinic: true, query: { status: status || undefined, page, pageSize: 25 } }) });
  const close = () => router.replace('/clinic/laboratory', { scroll: false });
  return (
    <>
      <PageHeader title="Laboratory" description="Orders, sample tracking, results and veterinary review." actions={clinic.can('clinic:lab.order') && <Button onClick={() => router.replace('/clinic/laboratory?new=1')}><Plus /> New order</Button>} />
      <Select className="mb-4 w-56" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">All statuses</option>{['REQUESTED', 'SCHEDULED', 'SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY', 'REVIEWED', 'CANCELLED'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select>
      {q.isLoading ? <CardSkeleton rows={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={FlaskConical} title="No lab orders" /> : (
        <Card><Table><THead><TR><TH>Requested</TH><TH>Patient</TH><TH>Tests</TH><TH>Priority</TH><TH>Status</TH></TR></THead><TBody>
          {q.data.data.map((o) => <TR key={o.id} className="cursor-pointer" onClick={() => router.replace(`/clinic/laboratory?open=${o.id}`, { scroll: false })}><TD className="whitespace-nowrap">{fmtDateTime(o.requestedAt)}</TD><TD className="font-medium">{o.pet.name}</TD><TD>{o.items.map((i) => i.testName).join(', ')}</TD><TD>{o.priority !== 'ROUTINE' ? <Badge tone="danger">{o.priority}</Badge> : 'Routine'}</TD><TD><StatusBadge status={o.status} /></TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {params.get('open') && <OrderDrawer id={params.get('open')!} onClose={close} />}
      {params.get('new') && <NewOrder onClose={close} petId={params.get('pet') ?? undefined} consultationId={params.get('consultation') ?? undefined} />}
    </>
  );
}
export default function ClinicLabPage() {
  return <Suspense><Inner /></Suspense>;
}

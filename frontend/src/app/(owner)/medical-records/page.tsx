'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, History, Plus } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { DocumentsPanel } from '@/components/medical/documents-panel';
import { RecordImportPanel } from '@/components/medical/record-import-panel';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { MedicalRecord } from '@/types/domain';

const TYPES = ['NOTE', 'CONSULTATION_NOTE', 'DIAGNOSIS', 'TREATMENT', 'PROCEDURE', 'SURGERY', 'IMAGING', 'OTHER'];

interface RecordDetail extends MedicalRecord {
  authorName: string | null;
  versions: { id: string; version: number; title: string; content: MedicalRecord['content']; changedByName: string | null; changeReason: string | null; createdAt: string }[];
  amendments: { id: string; reason: string; authorName: string | null; createdAt: string }[];
}

function RecordForm({ petId, record, onDone }: { petId: string; record?: RecordDetail; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ recordType: record?.recordType ?? 'NOTE', title: record?.title ?? '', occurredAt: (record?.occurredAt ?? new Date().toISOString()).slice(0, 10), summary: record?.content.summary ?? '', details: record?.content.details ?? '', clinicName: record?.content.clinicName ?? '', veterinarianName: record?.content.veterinarianName ?? '', changeReason: '' });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, occurredAt: new Date(`${v.occurredAt}T12:00:00`).toISOString(), changeReason: record ? v.changeReason || undefined : undefined };
      return record ? api.patch(`/medical-records/${record.id}`, body) : api.post(`/pets/${petId}/medical-records`, { ...body, changeReason: undefined });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'records') }); qc.invalidateQueries({ queryKey: ['record'] }); toast.success('Record saved'); onDone(); },
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (v.title.trim()) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type" htmlFor="r-type"><Select id="r-type" value={v.recordType} onChange={set('recordType')}>{TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
        <Field label="Date" htmlFor="r-date"><Input id="r-date" type="date" max={new Date().toISOString().slice(0, 10)} value={v.occurredAt} onChange={set('occurredAt')} /></Field>
      </div>
      <Field label="Title" htmlFor="r-title" required><Input id="r-title" value={v.title} onChange={set('title')} placeholder="e.g. Ear infection treated" /></Field>
      <Field label="Summary" htmlFor="r-sum"><Textarea id="r-sum" value={v.summary} onChange={set('summary')} /></Field>
      <Field label="Details" htmlFor="r-det"><Textarea id="r-det" rows={4} value={v.details} onChange={set('details')} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Clinic (if any)" htmlFor="r-clinic"><Input id="r-clinic" value={v.clinicName} onChange={set('clinicName')} /></Field>
        <Field label="Veterinarian" htmlFor="r-vet"><Input id="r-vet" value={v.veterinarianName} onChange={set('veterinarianName')} /></Field>
      </div>
      {record && <Field label="Reason for change" htmlFor="r-reason" hint="Kept in the record’s version history."><Input id="r-reason" value={v.changeReason} onChange={set('changeReason')} /></Field>}
      <DialogFooter><Button type="button" variant="outline" onClick={onDone}>Cancel</Button><Button type="submit" loading={save.isPending}>Save record</Button></DialogFooter>
    </form>
  );
}

function RecordDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['record', id], queryFn: () => api.get<RecordDetail>(`/medical-records/${id}`) });
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.delete(`/medical-records/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(q.data?.petId ?? '', 'records') }); qc.invalidateQueries({ queryKey: petKeys.sub(q.data?.petId ?? '', 'timeline') }); toast.success('Record deleted'); onClose(); },
  });
  const r = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent side="right" title={r?.title ?? 'Medical record'} description={r ? `${titleCase(r.recordType)} · ${fmtDate(r.occurredAt)}` : undefined}>
        {q.isLoading ? <CardSkeleton /> : q.isError ? <ErrorState error={q.error} /> : r && (editing ? <RecordForm petId={r.petId} record={r} onDone={() => setEditing(false)} /> : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2"><Badge tone={r.source === 'CLINIC' ? 'primary' : 'neutral'}>{r.source === 'CLINIC' ? 'Clinic record' : 'Owner-entered'}</Badge><StatusBadge status={r.verificationStatus} /></div>
            {r.content.summary && <div><p className="text-xs text-muted-foreground">Summary</p><p>{r.content.summary}</p></div>}
            {r.content.details && <div><p className="text-xs text-muted-foreground">Details</p><p className="whitespace-pre-wrap">{r.content.details}</p></div>}
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-xs text-muted-foreground">Clinic</p><p>{r.clinic?.name ?? r.content.clinicName ?? '—'}</p></div>
              <div><p className="text-xs text-muted-foreground">Veterinarian</p><p>{r.doctor?.displayName ?? r.content.veterinarianName ?? '—'}</p></div>
              <div><p className="text-xs text-muted-foreground">Recorded by</p><p>{r.authorName ?? '—'}</p></div>
            </div>
            {r.amendments.length > 0 && <div><p className="mb-1 text-xs font-semibold">Clinic amendments</p>{r.amendments.map((a) => <p key={a.id} className="text-xs text-muted-foreground">{fmtDateTime(a.createdAt)} · {a.authorName}: {a.reason}</p>)}</div>}
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold"><History className="h-3.5 w-3.5" /> Version history</p>
              <ul className="space-y-1">{r.versions.map((v) => <li key={v.id} className="text-xs text-muted-foreground">v{v.version} · {fmtDateTime(v.createdAt)} · {v.changedByName ?? 'Unknown'}{v.changeReason ? `: ${v.changeReason}` : ''}</li>)}</ul>
            </div>
            {r.source === 'OWNER' && <div className="flex gap-2"><Button variant="outline" onClick={() => setEditing(true)}>Edit record</Button><Button variant="ghost" onClick={() => setConfirmDelete(true)}>Delete</Button></div>}
            {r.source === 'CLINIC' && <p className="text-xs text-muted-foreground">Clinic records can’t be edited here. Corrections are added by the clinic as amendments, and the original is always kept.</p>}
          </div>
        ))}
      </DialogContent>
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete this record?" description="Your own entry is removed from the history. Clinic records are never deleted." confirmLabel="Delete record" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </Dialog>
  );
}

function RecordsInner() {
  const scope = usePetScope();
  const petId = scope.petId;
  const [source, setSource] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const records = useQuery({ queryKey: [...petKeys.sub(petId ?? '', 'records'), source], queryFn: () => api.get<MedicalRecord[]>(`/pets/${petId}/medical-records`, { query: { source: source || undefined } }), enabled: Boolean(petId) });
  const isOwner = scope.pet?.primaryOwnerId !== undefined && scope.pet?.isOwner !== false;
  return (
    <>
      <PageHeader title="Medical records" description="Your pet’s independent medical history. Owner-entered notes are clearly separated from clinic-verified records." actions={petId && <Button onClick={() => setAdding(true)}><Plus /> Add record</Button>} />
      <PetScopeBar scope={scope} />
      {petId && (
        <Tabs defaultValue="records">
          <TabsList><TabsTrigger value="records">Records</TabsTrigger><TabsTrigger value="documents">Documents</TabsTrigger><TabsTrigger value="import">Import with AI</TabsTrigger></TabsList>
          <TabsContent value="records">
            <div className="mb-3 flex items-center gap-2"><Select className="w-48" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source"><option value="">All sources</option><option value="CLINIC">Clinic-verified</option><option value="OWNER">Owner-entered</option></Select></div>
            {records.isLoading ? <CardSkeleton rows={4} /> : records.isError ? <ErrorState error={records.error} onRetry={() => records.refetch()} /> : !records.data?.length ? (
              <EmptyState icon={FileText} title="No records yet" description="Add past visits, procedures or notes. Records from clinics on PetCare appear here automatically." action={<Button onClick={() => setAdding(true)}><Plus /> Add record</Button>} />
            ) : (
              <Card><ul className="divide-y">{records.data.map((r) => (
                <li key={r.id}><button onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3.5 text-left hover:bg-muted/40 cursor-pointer">
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{r.title}</p><p className="text-xs text-muted-foreground">{titleCase(r.recordType)} · {fmtDate(r.occurredAt)}{r.clinic ? ` · ${r.clinic.name}` : r.content.clinicName ? ` · ${r.content.clinicName}` : ''}{r.documents.length ? ` · ${r.documents.length} attachment(s)` : ''}</p></div>
                  <Badge tone={r.source === 'CLINIC' ? 'primary' : 'neutral'}>{r.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-entered'}</Badge>
                  {r.version > 1 && <Badge tone="outline">v{r.version}</Badge>}
                </button></li>
              ))}</ul></Card>
            )}
          </TabsContent>
          <TabsContent value="documents"><DocumentsPanel petId={petId} canUpload={isOwner} /></TabsContent>
          <TabsContent value="import"><RecordImportPanel petId={petId} isOwner={isOwner} /></TabsContent>
        </Tabs>
      )}
      {adding && petId && <Dialog open onOpenChange={(o) => !o && setAdding(false)}><DialogContent title="Add a medical record" description="Saved as owner-entered."><RecordForm petId={petId} onDone={() => setAdding(false)} /></DialogContent></Dialog>}
      {open && <RecordDrawer id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export default function MedicalRecordsPage() {
  return <Suspense><RecordsInner /></Suspense>;
}

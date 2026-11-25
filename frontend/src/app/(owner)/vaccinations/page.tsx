'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, Plus, Syringe, Trash2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { API_BASE } from '@/lib/config';
import { api, errorMessage } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import type { Vaccination } from '@/types/domain';

function VaccinationForm({ petId, speciesCode, existing, onDone }: { petId: string; speciesCode?: string; existing?: Vaccination; onDone: () => void }) {
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['vaccines', speciesCode], queryFn: () => api.get<{ id: string; name: string; source: string }[]>('/vaccines', { query: { species: speciesCode } }) });
  const [v, setV] = useState({ vaccineId: existing?.vaccineId ?? '', vaccineName: existing?.vaccineId ? '' : existing?.vaccineName ?? '', administeredAt: existing?.administeredAt.slice(0, 10) ?? '', nextDueAt: existing?.nextDueAt?.slice(0, 10) ?? '', manufacturer: existing?.manufacturer ?? '', batchNumber: existing?.batchNumber ?? '', administeredByName: existing?.administeredByName ?? '', clinicName: existing?.clinicName ?? '', notes: existing?.notes ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, vaccineId: v.vaccineId || undefined, vaccineName: v.vaccineId ? undefined : v.vaccineName, nextDueAt: v.nextDueAt || null };
      return existing ? api.patch(`/vaccinations/${existing.id}`, body) : api.post(`/pets/${petId}/vaccinations`, body);
    },
    meta: { silent: true },
    onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'vaccinations') }); qc.invalidateQueries({ queryKey: ['vaccinations'] }); toast.success('Vaccination saved. Reminders updated.'); onDone(); },
    onError: (e) => setErr(errorMessage(e)),
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setErr(null); if (!v.administeredAt) return setErr('Enter the administration date'); if (!v.vaccineId && !v.vaccineName.trim()) return setErr('Choose a vaccine or type its name'); save.mutate(); }}>
      {err && <InlineAlert tone="danger">{err}</InlineAlert>}
      {!existing && (
        <Field label="Vaccine" htmlFor="v-cat" hint={catalog.data?.[0] ? `Catalog source: ${catalog.data[0].source}` : undefined}>
          <Select id="v-cat" value={v.vaccineId} onChange={set('vaccineId')}><option value="">Other (type below)</option>{catalog.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </Field>
      )}
      {!v.vaccineId && !existing?.vaccineId && <Field label="Vaccine name" htmlFor="v-name"><Input id="v-name" value={v.vaccineName} onChange={set('vaccineName')} disabled={!!existing} /></Field>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date given" htmlFor="v-adm" required><Input id="v-adm" type="date" max={new Date().toISOString().slice(0, 10)} value={v.administeredAt} onChange={set('administeredAt')} /></Field>
        <Field label="Next due" htmlFor="v-due" hint="As advised by your veterinarian. Schedules vary by pet and location."><Input id="v-due" type="date" value={v.nextDueAt} onChange={set('nextDueAt')} /></Field>
        <Field label="Manufacturer" htmlFor="v-man"><Input id="v-man" value={v.manufacturer} onChange={set('manufacturer')} /></Field>
        <Field label="Batch number" htmlFor="v-batch"><Input id="v-batch" value={v.batchNumber} onChange={set('batchNumber')} /></Field>
        <Field label="Administered by" htmlFor="v-by"><Input id="v-by" value={v.administeredByName} onChange={set('administeredByName')} /></Field>
        <Field label="Clinic" htmlFor="v-clinic"><Input id="v-clinic" value={v.clinicName} onChange={set('clinicName')} /></Field>
      </div>
      <Field label="Notes" htmlFor="v-notes"><Textarea id="v-notes" value={v.notes} onChange={set('notes')} /></Field>
      <DialogFooter><Button type="button" variant="outline" onClick={onDone}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></DialogFooter>
    </form>
  );
}

function VaccinationsInner() {
  const scope = usePetScope();
  const { petId, pet } = scope;
  const qc = useQueryClient();
  const [form, setForm] = useState<{ existing?: Vaccination } | null>(null);
  const list = useQuery({ queryKey: petKeys.sub(petId ?? '', 'vaccinations'), queryFn: () => api.get<Vaccination[]>(`/pets/${petId}/vaccinations`), enabled: Boolean(petId) });
  const upcoming = useQuery({ queryKey: ['vaccinations', 'upcoming'], queryFn: () => api.get<{ dueSoon: Vaccination[]; overdue: Vaccination[] }>('/vaccinations/upcoming') });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/vaccinations/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(petId!, 'vaccinations') }); qc.invalidateQueries({ queryKey: ['vaccinations'] }); toast.success('Vaccination removed'); } });
  const { ask, dialog: confirmDialog } = useConfirm();
  const certificate = async () => {
    try {
      const res = await fetch(`${API_BASE}/pets/${petId}/vaccinations/certificate`, { credentials: 'include' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Could not generate the certificate');
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `${pet?.name ?? 'pet'}-vaccinations.pdf` });
      a.click(); URL.revokeObjectURL(url);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Download failed'); }
  };
  const isOwner = pet?.isOwner !== false;
  return (
    <>
      {confirmDialog}
      <PageHeader title="Vaccinations" description="Vaccination history, upcoming boosters and overdue alerts for every pet." actions={petId && (<><Button variant="outline" onClick={certificate}><Download /> Vaccination certificate</Button>{isOwner && <Button onClick={() => setForm({})}><Plus /> Add vaccination</Button>}</>)} />
      {upcoming.data && (upcoming.data.overdue.length > 0 || upcoming.data.dueSoon.length > 0) && (
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <Card className={upcoming.data.overdue.length ? 'border-danger/30' : ''}><CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-danger" /> Overdue</CardTitle></CardHeader>
            <CardContent>{!upcoming.data.overdue.length ? <p className="text-sm text-muted-foreground">Nothing overdue.</p> : <ul className="space-y-1.5 text-sm">{upcoming.data.overdue.map((v) => <li key={v.id} className="flex justify-between"><span>{v.pet?.name}: {v.vaccineName}</span><span className="text-danger">{fmtDay(v.nextDueAt)}</span></li>)}</ul>}</CardContent></Card>
          <Card><CardHeader><CardTitle>Due in the next 90 days</CardTitle></CardHeader>
            <CardContent>{!upcoming.data.dueSoon.length ? <p className="text-sm text-muted-foreground">Nothing due soon.</p> : <ul className="space-y-1.5 text-sm">{upcoming.data.dueSoon.map((v) => <li key={v.id} className="flex justify-between"><span>{v.pet?.name}: {v.vaccineName}</span><span className="text-muted-foreground">{fmtDay(v.nextDueAt)}</span></li>)}</ul>}</CardContent></Card>
        </div>
      )}
      <PetScopeBar scope={scope} />
      {petId && (list.isLoading ? <CardSkeleton rows={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? (
        <EmptyState icon={Syringe} title={`No vaccinations recorded for ${pet?.name}`} description="Add past vaccinations to get reminders before boosters are due." action={isOwner && <Button onClick={() => setForm({})}><Plus /> Add vaccination</Button>} />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Vaccine</TH><TH>Given</TH><TH>Next due</TH><TH className="hidden md:table-cell">Batch</TH><TH className="hidden md:table-cell">Administered by</TH><TH>Status</TH><TH /></TR></THead>
            <TBody>{list.data.map((v) => {
              const overdue = v.nextDueAt && new Date(v.nextDueAt) < new Date();
              return (
                <TR key={v.id}>
                  <TD className="font-medium">{v.vaccineName}</TD>
                  <TD>{fmtDay(v.administeredAt)}</TD>
                  <TD className={overdue ? 'font-medium text-danger' : ''}>{fmtDay(v.nextDueAt)}</TD>
                  <TD className="hidden md:table-cell">{v.batchNumber ?? '—'}</TD>
                  <TD className="hidden md:table-cell">{[v.administeredByName, v.clinicName].filter(Boolean).join(' · ') || '—'}</TD>
                  <TD><Badge tone={v.source === 'CLINIC' ? 'primary' : 'neutral'}>{v.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-entered'}</Badge></TD>
                  <TD className="text-right">{isOwner && v.source !== 'CLINIC' && (<div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setForm({ existing: v })}>Edit</Button><Button size="icon" variant="ghost" aria-label="Delete" onClick={() => ask({ title: 'Delete this vaccination record?', description: 'It is removed from the pet’s history and its reminders stop.', run: () => del.mutateAsync(v.id) })}><Trash2 /></Button></div>)}</TD>
                </TR>
              );
            })}</TBody>
          </Table>
        </Card>
      ))}
      {form && petId && <Dialog open onOpenChange={(o) => !o && setForm(null)}><DialogContent title={form.existing ? 'Edit vaccination' : 'Add vaccination'}><VaccinationForm petId={petId} speciesCode={pet?.species.code} existing={form.existing} onDone={() => setForm(null)} /></DialogContent></Dialog>}
    </>
  );
}

export default function VaccinationsPage() {
  return <Suspense><VaccinationsInner /></Suspense>;
}

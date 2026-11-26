'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, PenLine, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { emptyItem, ItemValues, MedicationItemsEditor, toPayload, validateItems } from '@/components/medical/medication-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, ApiError, errorMessage } from '@/lib/api';
import { fmtDateTime, petAge } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { readDraft, removeDraft, writeDraft } from '@/lib/clinical-drafts';
import { type InteractionCheck, InteractionWarnings } from '@/components/clinic/interaction-warnings';

const FIELDS = [
  ['chiefComplaint', 'Chief complaint', 1], ['historyOfPresentIllness', 'History of present illness', 3], ['previousHistory', 'Previous medical history', 2],
  ['subjective', 'S: Subjective', 3], ['physicalExamination', 'Physical examination', 3], ['objective', 'O: Objective', 3], ['clinicalObservations', 'Clinical observations', 2],
  ['assessment', 'A: Assessment', 3], ['plan', 'P: Plan', 3], ['treatmentPlan', 'Treatment plan', 2], ['followUpInstructions', 'Follow-up instructions', 2],
] as const;
type FieldKey = (typeof FIELDS)[number][0];
type Notes = Record<FieldKey, string> & { followUpDate: string };

interface Consultation extends Record<FieldKey, string | null> {
  id: string; status: 'IN_PROGRESS' | 'SIGNED'; version: number; startedAt: string; signedAt: string | null; followUpDate: string | null; type: string; petId: string;
  pet: { id: string; name: string; species: { name: string }; breed: { name: string } | null; dateOfBirth: string | null; weightKg: number | null; allergies: { allergen: string; severity: string }[]; conditions: { name: string }[] };
  doctor: { displayName: string }; appointment: { id: string; reference: string; reason: string | null } | null;
  observations: { id: string; temperatureC: number | null; heartRateBpm: number | null; respiratoryRate: number | null; weightKg: number | null; notes: string | null; recordedAt: string }[];
  diagnoses: { id: string; name: string; code: string | null; isDifferential: boolean; notes: string | null }[];
  treatments: { id: string; type: string; name: string; description: string | null; status: string }[];
  prescriptions: { id: string; status: string; items: { medicationName: string; strength: string | null; dosage: string; frequency: string }[] }[];
  labOrders: { id: string; status: string; items: { testName: string }[] }[];
  amendments: { id: string; reason: string; authorName: string | null; createdAt: string; previousValue: { field: string; value: string | null } | null; newValue: { field: string; value: string | null } | null }[];
}

const toNotes = (c: Consultation): Notes => ({ ...(Object.fromEntries(FIELDS.map(([k]) => [k, c[k] ?? ''])) as Record<FieldKey, string>), followUpDate: c.followUpDate?.slice(0, 10) ?? '' });

export default function ConsultationPage() {
  const { consultationId: id } = useParams<{ consultationId: string }>();
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'consultation', id);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Consultation>(`/clinic/consultations/${id}`, { clinic: true }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const c = q.data;
  if (q.isLoading) return <CardSkeleton rows={8} />;
  if (q.isError || !c) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <Editor key={`${c.id}-${c.status}`} c={c} refresh={refresh} />;
}

function Editor({ c, refresh }: { c: Consultation; refresh: () => void }) {
  const clinic = useClinic();
  const open = c.status === 'IN_PROGRESS';
  const canSign = clinic.can('clinic:clinical.sign');
  const [notes, setNotes] = useState<Notes>(() => {
    const d = readDraft<{ version: number; notes: Notes }>(c.id);
    if (d && d.version === c.version && open) return d.notes;
    return toNotes(c);
  });
  const version = useRef(c.version);
  const [save, setSave] = useState<'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'>('saved');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async (n: Notes) => {
    setSave('saving');
    try {
      const r = await api.patch<{ version: number }>(`/clinic/consultations/${c.id}`, { version: version.current, ...Object.fromEntries(FIELDS.map(([k]) => [k, n[k] || null])), followUpDate: n.followUpDate || null }, { clinic: true });
      version.current = r.version;
      removeDraft(c.id);
      setSave('saved');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'STALE_CONSULTATION') setSave('conflict');
      else if (e instanceof ApiError) { setSave('dirty'); toast.error(errorMessage(e)); }
      else setSave('offline');
    }
  }, [c.id]);
  const change = (k: keyof Notes, v: string) => {
    const next = { ...notes, [k]: v };
    setNotes(next);
    setSave('dirty');
    writeDraft(c.id, { version: version.current, notes: next });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(next), 1200);
  };
  useEffect(() => {
    const retry = () => { if (save === 'offline') void flush(notes); };
    window.addEventListener('online', retry);
    const t = save === 'offline' ? setInterval(retry, 15_000) : undefined;
    return () => { window.removeEventListener('online', retry); if (t) clearInterval(t); };
  }, [save, notes, flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save !== 'saved') e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [save]);

  const [dialog, setDialog] = useState<'vitals' | 'dx' | 'tx' | 'rx' | 'amend' | 'sign' | null>(null);
  const [rxItems, setRxItems] = useState<ItemValues[]>([emptyItem()]);
  const [rxError, setRxError] = useState<string | null>(null);
  const [amend, setAmend] = useState<{ field: string; value: string; reason: string }>({ field: 'assessment', value: '', reason: '' });
  const call = (path: string, body: unknown, method: 'post' | 'patch' | 'delete' = 'post') => (method === 'delete' ? api.delete(path, { clinic: true }) : api[method](path, body, { clinic: true }));
  const sign = useMutation({ mutationFn: async () => { if (save !== 'saved') await flush(notes); return api.post(`/clinic/consultations/${c.id}/sign`, {}, { clinic: true }); }, onSuccess: () => { toast.success('Signed. The record is now in the pet’s medical history.'); refresh(); } });
  const [interaction, setInteraction] = useState<InteractionCheck | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const editRx = (items: ItemValues[]) => { setRxItems(items); setInteraction(null); setOverrideReason(''); };
  const rx = useMutation({
    meta: { silent: true }, // errors are shown inside the dialog
    mutationFn: () => {
      const blocking = interaction?.warnings.filter((w) => w.blocking) ?? [];
      return api.post('/prescriptions', { petId: c.petId, consultationId: c.id, items: toPayload(rxItems), interactionAcknowledgement: blocking.length ? { reason: overrideReason, interactionIds: blocking.map((w) => w.interactionId) } : undefined }, { clinic: true });
    },
    onSuccess: () => { setDialog(null); editRx([emptyItem()]); refresh(); toast.success('Prescription issued; owner reminders scheduled'); },
    onError: (e) => { if (e instanceof ApiError && e.code === 'INTERACTION_ACKNOWLEDGEMENT_REQUIRED') setInteraction(e.details as InteractionCheck); },
  });
  /** Shows interaction warnings first (if any); a second submit issues the prescription. */
  const submitRx = async () => {
    if (!interaction) {
      const r = await api.post<InteractionCheck>(`/clinic/pets/${c.petId}/interaction-check`, { items: toPayload(rxItems).map((i) => ({ medicationName: i.medicationName })) }, { clinic: true }).catch(() => null);
      if (r?.warnings.length) { setInteraction(r); return; }
    }
    rx.mutate();
  };
  const doAmend = useMutation({ mutationFn: () => api.post(`/clinic/consultations/${c.id}/amendments`, { field: amend.field, value: amend.value || null, reason: amend.reason }, { clinic: true }), onSuccess: () => { setDialog(null); setAmend({ field: 'assessment', value: '', reason: '' }); refresh(); toast.success('Amendment saved; the original is preserved'); } });
  const delDx = useMutation({ mutationFn: (dx: string) => api.delete(`/clinic/consultations/${c.id}/diagnoses/${dx}`, { clinic: true }), onSuccess: refresh });
  const txStatus = useMutation({ mutationFn: (v: { id: string; status: string }) => api.patch(`/clinic/consultations/treatments/${v.id}`, { status: v.status }, { clinic: true }), onSuccess: () => { refresh(); toast.success('Treatment updated'); } });
  const canWriteClinical = clinic.can('clinic:clinical.write');

  const status = { saved: [CheckCircle2, 'All changes saved', 'text-success'], dirty: [PenLine, 'Unsaved changes…', 'text-muted-foreground'], saving: [Loader2, 'Saving…', 'text-muted-foreground'], offline: [CloudOff, 'Offline: saved on this device, will retry', 'text-warning'], conflict: [AlertTriangle, 'Changed elsewhere. Reload to continue.', 'text-danger'] }[save] as [typeof CheckCircle2, string, string];
  const StatusIcon = status[0];
  return (
    <>
      <PageHeader eyebrow={<Link href={`/clinic/patients/${c.pet.id}`} className="hover:underline">{c.pet.name}</Link>} title={`Consultation · ${c.pet.name}`}
        description={`${c.pet.species.name}${c.pet.breed ? ` · ${c.pet.breed.name}` : ''} · ${petAge(c.pet.dateOfBirth, null)} · ${c.doctor.displayName} · ${fmtDateTime(c.startedAt)}`}
        actions={<div className="flex items-center gap-3">
          {open ? <span role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${status[2]}`}><StatusIcon className={`h-3.5 w-3.5 ${save === 'saving' ? 'animate-spin' : ''}`} />{status[1]}</span> : <StatusBadge status={c.amendments.length ? 'AMENDED' : 'VERIFIED'} />}
          {open && canSign && <Button onClick={() => setDialog('sign')} disabled={save === 'conflict'}>Sign record</Button>}
          {!open && canSign && <Button variant="outline" onClick={() => setDialog('amend')}>Add amendment</Button>}
        </div>} />
      {save === 'conflict' && <InlineAlert tone="danger" className="mb-4" title="This record was changed elsewhere">Your text is kept on this device. <button className="underline" onClick={() => window.location.reload()}>Reload</button> to see the latest version.</InlineAlert>}
      {c.pet.allergies.length > 0 && <div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-soft/60 p-3 text-sm"><AlertTriangle className="h-4 w-4 text-danger" /><strong>Allergies:</strong> {c.pet.allergies.map((a) => a.allergen).join(', ')}{c.pet.conditions.length ? <span className="ml-3 text-muted-foreground">Conditions: {c.pet.conditions.map((x) => x.name).join(', ')}</span> : null}</div>}
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card><CardHeader><CardTitle>Clinical notes (SOAP)</CardTitle></CardHeader><CardContent className="space-y-3">
          {FIELDS.map(([k, label, rows]) => (
            <Field key={k} label={label} htmlFor={`f-${k}`}>{rows === 1 ? <Input id={`f-${k}`} value={notes[k]} disabled={!open} onChange={(e) => change(k, e.target.value)} /> : <Textarea id={`f-${k}`} rows={rows} value={notes[k]} disabled={!open} onChange={(e) => change(k, e.target.value)} />}</Field>
          ))}
          <Field label="Follow-up date" htmlFor="f-fu" hint="The owner is reminded the day before and on the day."><Input id="f-fu" type="date" value={notes.followUpDate} disabled={!open} onChange={(e) => change('followUpDate', e.target.value)} /></Field>
        </CardContent></Card>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle>Vitals</CardTitle>{open && <Button size="sm" variant="ghost" onClick={() => setDialog('vitals')}><Plus /></Button>}</CardHeader><CardContent className="space-y-2 text-sm">
            {!c.observations.length ? <p className="text-muted-foreground">No vitals recorded.</p> : c.observations.map((o) => <div key={o.id} className="rounded-md bg-muted/50 p-2"><p>{[o.temperatureC && `${o.temperatureC} °C`, o.heartRateBpm && `HR ${o.heartRateBpm}`, o.respiratoryRate && `RR ${o.respiratoryRate}`, o.weightKg && `${o.weightKg} kg`].filter(Boolean).join(' · ')}</p><p className="text-xs text-muted-foreground">{fmtDateTime(o.recordedAt, undefined, 'HH:mm')}{o.notes ? ` · ${o.notes}` : ''}</p></div>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Diagnoses</CardTitle>{open && canSign && <Button size="sm" variant="ghost" onClick={() => setDialog('dx')}><Plus /></Button>}</CardHeader><CardContent className="space-y-1.5 text-sm">
            {!c.diagnoses.length ? <p className="text-muted-foreground">None yet.</p> : c.diagnoses.map((d) => <div key={d.id} className="flex items-start justify-between gap-2"><p>{d.isDifferential && <Badge className="mr-1">Differential</Badge>}{d.name}{d.code ? <span className="text-xs text-muted-foreground"> ({d.code})</span> : null}</p>{open && canSign && <Button size="icon" variant="ghost" aria-label="Remove diagnosis" onClick={() => delDx.mutate(d.id)}><Trash2 /></Button>}</div>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Treatments & procedures</CardTitle>{open && <Button size="sm" variant="ghost" onClick={() => setDialog('tx')}><Plus /></Button>}</CardHeader><CardContent className="space-y-1.5 text-sm">
            {!c.treatments.length ? <p className="text-muted-foreground">None.</p> : c.treatments.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2"><Badge className="mr-1">{titleCase(t.type)}</Badge>{t.name}
                {canWriteClinical ? (
                  <Select className="h-7 w-32 text-xs" aria-label={`Status of ${t.name}`} value={t.status} disabled={txStatus.isPending} onChange={(e) => txStatus.mutate({ id: t.id, status: e.target.value })}>
                    {['PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED'].map((st) => <option key={st} value={st}>{titleCase(st)}</option>)}
                  </Select>
                ) : <span className="text-xs text-muted-foreground">({t.status.toLowerCase()})</span>}
              </div>
            ))}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Prescriptions</CardTitle>{clinic.can('clinic:prescriptions.write') && <Button size="sm" variant="ghost" aria-label="Add prescription" onClick={() => setDialog('rx')}><Plus /></Button>}</CardHeader><CardContent className="space-y-1.5 text-sm">
            {!c.prescriptions.length ? <p className="text-muted-foreground">None issued.</p> : c.prescriptions.map((p) => <div key={p.id} className="flex justify-between gap-2"><span>{p.items.map((i) => `${i.medicationName} ${i.strength ?? ''}: ${i.dosage}, ${i.frequency}`).join('; ')}</span><StatusBadge status={p.status} /></div>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Lab orders</CardTitle>{clinic.can('clinic:lab.order') && <Button size="sm" variant="ghost" asChild><Link href={`/clinic/laboratory?new=1&pet=${c.petId}&consultation=${c.id}`}><Plus /></Link></Button>}</CardHeader><CardContent className="space-y-1.5 text-sm">
            {!c.labOrders.length ? <p className="text-muted-foreground">None.</p> : c.labOrders.map((l) => <div key={l.id} className="flex justify-between gap-2"><span>{l.items.map((i) => i.testName).join(', ')}</span><StatusBadge status={l.status} /></div>)}
          </CardContent></Card>
          {c.amendments.length > 0 && <Card><CardHeader><CardTitle>Amendments</CardTitle></CardHeader><CardContent className="space-y-2 text-xs">{c.amendments.filter((a) => a.previousValue).map((a) => <div key={a.id} className="rounded-md bg-muted/50 p-2"><p className="font-medium">{titleCase(a.previousValue?.field ?? '')}: {a.reason}</p><p className="text-muted-foreground line-through">{a.previousValue?.value || '(empty)'}</p><p>{a.newValue?.value || '(empty)'}</p><p className="mt-1 text-muted-foreground">{a.authorName} · {fmtDateTime(a.createdAt)}</p></div>)}</CardContent></Card>}
        </div>
      </div>

      <QuickFormDialog open={dialog === 'vitals'} onOpenChange={(o) => !o && setDialog(null)} title="Record vitals" fields={[{ name: 'temperatureC', label: 'Temperature (°C)', type: 'number', step: '0.1' }, { name: 'heartRateBpm', label: 'Heart rate (bpm)', type: 'number' }, { name: 'respiratoryRate', label: 'Respiratory rate (/min)', type: 'number' }, { name: 'weightKg', label: 'Weight (kg)', type: 'number', step: '0.01' }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await call(`/clinic/consultations/${c.id}/observations`, Object.fromEntries(Object.entries({ temperatureC: v.temperatureC, heartRateBpm: v.heartRateBpm, respiratoryRate: v.respiratoryRate, weightKg: v.weightKg }).filter(([, x]) => x).map(([k, x]) => [k, Number(x)]).concat(v.notes ? [['notes', v.notes]] : []))); refresh(); toast.success('Vitals recorded'); }} />
      <QuickFormDialog open={dialog === 'dx'} onOpenChange={(o) => !o && setDialog(null)} title="Add diagnosis" fields={[{ name: 'name', label: 'Diagnosis', required: true }, { name: 'code', label: 'Code (optional)' }, { name: 'isDifferential', label: 'Differential diagnosis', type: 'checkbox' }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await call(`/clinic/consultations/${c.id}/diagnoses`, { name: v.name, code: v.code || undefined, isDifferential: v.isDifferential === 'true', notes: v.notes || undefined }); refresh(); }} />
      <QuickFormDialog open={dialog === 'tx'} onOpenChange={(o) => !o && setDialog(null)} title="Add treatment" fields={[{ name: 'type', label: 'Type', type: 'select', required: true, options: ['MEDICATION', 'PROCEDURE', 'SURGERY', 'THERAPY', 'OTHER'].map((t) => [t, titleCase(t)]) }, { name: 'name', label: 'Name', required: true }, { name: 'status', label: 'Status', type: 'select', options: [['PLANNED', 'Planned'], ['ACTIVE', 'Active'], ['COMPLETED', 'Completed']] }, { name: 'startDate', label: 'Date', type: 'date' }, { name: 'description', label: 'Description', type: 'textarea' }]}
        onSubmit={async (v) => { await call(`/clinic/consultations/${c.id}/treatments`, { type: v.type, name: v.name, status: v.status || undefined, startDate: v.startDate || undefined, description: v.description || undefined }); refresh(); }} />
      <Dialog open={dialog === 'rx'} onOpenChange={(o) => !o && setDialog(null)}><DialogContent className="max-w-2xl" title="Issue prescription" description={`For ${c.pet.name}. Verify dosage against current professional guidance and local regulations.`}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const v = validateItems(rxItems); setRxError(v); if (!v) void submitRx(); }}>
          <MedicationItemsEditor items={rxItems} onChange={editRx} error={rxError} />
          {interaction && interaction.warnings.length > 0 && <InteractionWarnings check={interaction} reason={overrideReason} onReason={setOverrideReason} />}
          {rx.error && !(rx.error instanceof ApiError && rx.error.code === 'INTERACTION_ACKNOWLEDGEMENT_REQUIRED') && <InlineAlert tone="danger">{errorMessage(rx.error)}</InlineAlert>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancel</Button><Button type="submit" loading={rx.isPending} disabled={Boolean(interaction?.warnings.some((w) => w.blocking)) && overrideReason.trim().length < 10}>{interaction?.warnings.length ? 'Issue despite warnings' : 'Issue prescription'}</Button></DialogFooter>
        </form>
      </DialogContent></Dialog>
      <Dialog open={dialog === 'amend'} onOpenChange={(o) => !o && setDialog(null)}><DialogContent title="Amend signed record" description="The original text is preserved with your name, reason and time.">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); doAmend.mutate(); }}>
          {doAmend.error && <InlineAlert tone="danger">{errorMessage(doAmend.error)}</InlineAlert>}
          <Field label="Field" htmlFor="am-f"><Select id="am-f" value={amend.field} onChange={(e) => setAmend({ ...amend, field: e.target.value, value: e.target.value === 'followUpDate' ? c.followUpDate?.slice(0, 10) ?? '' : (c[e.target.value as FieldKey] ?? '') })}>{[...FIELDS.map(([k, l]) => [k, l]), ['followUpDate', 'Follow-up date']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Corrected value" htmlFor="am-v">{amend.field === 'followUpDate' ? <Input id="am-v" type="date" value={amend.value} onChange={(e) => setAmend({ ...amend, value: e.target.value })} /> : <Textarea id="am-v" rows={4} value={amend.value} onChange={(e) => setAmend({ ...amend, value: e.target.value })} />}</Field>
          <Field label="Reason (required)" htmlFor="am-r"><Input id="am-r" required minLength={3} value={amend.reason} onChange={(e) => setAmend({ ...amend, reason: e.target.value })} /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancel</Button><Button type="submit" loading={doAmend.isPending}>Save amendment</Button></DialogFooter>
        </form>
      </DialogContent></Dialog>
      <ConfirmDialog open={dialog === 'sign'} onOpenChange={(o) => !o && setDialog(null)} title="Sign this consultation?" description="Signed records are locked. Later corrections are added as amendments and the original is kept. The appointment is marked completed and follow-up reminders are scheduled." confirmLabel="Sign record" loading={sign.isPending} onConfirm={() => sign.mutate()} />
    </>
  );
}

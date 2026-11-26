'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bug, History, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { localToIso, nowLocal, QuickFormDialog } from '@/components/forms/quick-form';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, QueryBoundary } from '@/components/ui/states';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api, ApiError } from '@/lib/api';
import { everyLabel, INTERVALS, KIND_LABEL, type PreventivePlan, type PreventiveStatus } from '@/features/preventive/types';
import { fmtDate } from '@/lib/format';

const STATUS: Record<PreventiveStatus, { label: string; tone: 'danger' | 'warning' | 'success' | 'neutral' | 'info' }> = {
  OVERDUE: { label: 'Overdue', tone: 'danger' }, DUE_SOON: { label: 'Due soon', tone: 'warning' }, UP_TO_DATE: { label: 'Up to date', tone: 'success' },
  COMPLETED: { label: 'Course complete', tone: 'info' }, STOPPED: { label: 'Stopped', tone: 'neutral' },
};
const dayToIso = (d: string) => new Date(`${d}T09:00:00`).toISOString();

function PreventiveInner() {
  const scope = usePetScope();
  const { petId } = scope;
  const qc = useQueryClient();
  const key = petKeys.sub(petId ?? '', 'preventive-care');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<PreventivePlan[]>(`/pets/${petId}/preventive-care`), enabled: Boolean(petId) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const [dialog, setDialog] = useState<{ mode: 'add' } | { mode: 'edit' | 'dose'; plan: PreventivePlan } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const { ask, dialog: confirmDialog } = useConfirm();
  const toggle = useMutation({ mutationFn: (p: PreventivePlan) => api.patch(`/preventive-care/${p.id}`, { active: !p.active }), onSuccess: (_d, p) => { refresh(); toast.success(p.active ? 'Plan stopped; reminders cancelled' : 'Plan restarted'); } });
  const delDose = useMutation({ mutationFn: (id: string) => api.delete(`/preventive-doses/${id}`), onSuccess: () => { refresh(); toast.success('Dose removed; due date recalculated'); } });

  const recordDose = async (plan: PreventivePlan, givenAt: string, notes?: string, confirmDuplicate = false) => {
    try {
      await api.post(`/preventive-care/${plan.id}/doses`, { givenAt, notes, confirmDuplicate });
      refresh();
      toast.success(`${KIND_LABEL[plan.kind]} recorded`);
    } catch (e) {
      // Someone (maybe another household member) already recorded a dose: ask instead of double-dosing silently.
      if (e instanceof ApiError && e.code === 'RECENT_DOSE') {
        ask({ title: 'A dose was already recorded', description: `${e.message} Only continue if ${plan.productName} was really given again.`, confirmLabel: 'Record anyway', run: () => recordDose(plan, givenAt, notes, true) });
        return;
      }
      throw e;
    }
  };

  const plans = q.data ?? [];
  const attention = plans.filter((p) => p.status === 'OVERDUE' || p.status === 'DUE_SOON').length;
  return (
    <>
      {confirmDialog}
      <PageHeader title="Preventive care" description="Deworming, flea & tick and heartworm prevention. Record each dose and the next one is scheduled, with a reminder 3 days before and on the day."
        actions={petId && <Button onClick={() => setDialog({ mode: 'add' })}><Plus /> Add plan</Button>} />
      <PetScopeBar scope={scope} />
      {petId && (
        <QueryBoundary query={q}>
          {!plans.length ? (
            <EmptyState icon={ShieldCheck} title="No preventive care yet" description="Add the deworming, flea & tick or heartworm product your vet recommended. PetCare works out when the next dose is due." action={<Button onClick={() => setDialog({ mode: 'add' })}><Plus /> Add plan</Button>} />
          ) : (
            <>
              {attention > 0 && <p className="mb-3 text-sm font-medium text-warning" role="status">{attention} treatment{attention > 1 ? 's need' : ' needs'} attention</p>}
              <div className="grid gap-4 md:grid-cols-2">
                {plans.map((p) => (
                  <Card key={p.id} data-testid="preventive-plan" className={p.active ? undefined : 'opacity-75'}>
                    <CardHeader>
                      <div className="min-w-0">
                        <CardTitle className="flex items-center gap-2"><Bug className="h-4 w-4 text-primary" aria-hidden />{KIND_LABEL[p.kind]}</CardTitle>
                        <p className="truncate text-sm text-muted-foreground">{p.productName} · {everyLabel(p.intervalDays)}</p>
                      </div>
                      <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <dl className="grid grid-cols-2 gap-2">
                        <div><dt className="text-xs text-muted-foreground">Next due</dt><dd className="font-medium" data-testid="next-due">{p.nextDueAt ? fmtDate(p.nextDueAt) : '—'}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">Last given</dt><dd className="font-medium">{fmtDate(p.lastGivenAt)}</dd></div>
                        {p.endsOn && <div><dt className="text-xs text-muted-foreground">Course ends</dt><dd>{fmtDate(p.endsOn)}</dd></div>}
                      </dl>
                      {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                      <div className="flex flex-wrap gap-2">
                        {p.active && <Button size="sm" onClick={() => setDialog({ mode: 'dose', plan: p })}>Record dose</Button>}
                        <Button size="sm" variant="outline" onClick={() => setDialog({ mode: 'edit', plan: p })}><Pencil /> Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setHistory(history === p.id ? null : p.id)} aria-expanded={history === p.id}><History /> History ({p.doses.length})</Button>
                        <Button size="sm" variant="ghost" loading={toggle.isPending && toggle.variables?.id === p.id}
                          onClick={() => (p.active ? ask({ title: `Stop ${KIND_LABEL[p.kind].toLowerCase()}?`, description: 'Reminders stop. The dose history is kept and you can restart the plan later.', confirmLabel: 'Stop plan', run: () => toggle.mutateAsync(p) }) : toggle.mutate(p))}>
                          {p.active ? 'Stop' : 'Restart'}
                        </Button>
                      </div>
                      {history === p.id && (
                        !p.doses.length ? <p className="text-xs text-muted-foreground">No doses recorded yet.</p> : (
                          <ul className="divide-y rounded-md border text-xs" aria-label="Dose history">
                            {p.doses.map((d) => (
                              <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                                <span>{fmtDate(d.givenAt)}{d.notes ? ` · ${d.notes}` : ''}</span>
                                <Button size="icon" variant="ghost" aria-label="Remove dose" onClick={() => ask({ title: 'Remove this dose?', description: 'Use this only for a dose recorded by mistake. The next due date is recalculated.', confirmLabel: 'Remove', run: () => delDose.mutateAsync(d.id) })}><Trash2 /></Button>
                              </li>
                            ))}
                          </ul>
                        )
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </>
          )}
        </QueryBoundary>
      )}

      {petId && dialog?.mode === 'add' && (
        <QuickFormDialog open onOpenChange={(o) => !o && setDialog(null)} title="Add preventive care" description="If you have already given a dose, enter its date and PetCare schedules the next one."
          fields={[
            { name: 'kind', label: 'Type', type: 'select', options: Object.entries(KIND_LABEL) as [string, string][], required: true, defaultValue: 'DEWORMING' },
            { name: 'productName', label: 'Product', required: true, hint: 'e.g. Milbemax, Bravecto, NexGard Spectra' },
            { name: 'intervalDays', label: 'How often', type: 'select', options: INTERVALS, required: true, defaultValue: '30' },
            { name: 'lastGivenAt', label: 'Last given (optional)', type: 'date', max: new Date().toISOString().slice(0, 10) },
            { name: 'endsOn', label: 'Course ends (optional)', type: 'date' },
            { name: 'notes', label: 'Notes', type: 'textarea' },
          ]}
          onSubmit={async (v) => {
            await api.post(`/pets/${petId}/preventive-care`, { kind: v.kind, productName: v.productName, intervalDays: Number(v.intervalDays), lastGivenAt: v.lastGivenAt ? dayToIso(v.lastGivenAt) : undefined, endsOn: v.endsOn || undefined, notes: v.notes || undefined });
            refresh(); toast.success('Plan added');
          }} />
      )}
      {dialog?.mode === 'edit' && (
        <QuickFormDialog open onOpenChange={(o) => !o && setDialog(null)} title={`Edit ${KIND_LABEL[dialog.plan.kind].toLowerCase()}`} description="Changing how often re-calculates the next due date from the last dose."
          fields={[
            { name: 'productName', label: 'Product', required: true, defaultValue: dialog.plan.productName },
            { name: 'intervalDays', label: 'How often (days)', type: 'number', required: true, defaultValue: String(dialog.plan.intervalDays) },
            { name: 'nextDueAt', label: 'Next due (set by hand)', type: 'date', defaultValue: dialog.plan.nextDueAt?.slice(0, 10) ?? '' },
            { name: 'endsOn', label: 'Course ends', type: 'date', defaultValue: dialog.plan.endsOn?.slice(0, 10) ?? '' },
            { name: 'notes', label: 'Notes', type: 'textarea', defaultValue: dialog.plan.notes ?? '' },
          ]}
          onSubmit={async (v) => {
            const p = dialog.plan;
            const interval = Number(v.intervalDays);
            const due = v.nextDueAt && v.nextDueAt !== p.nextDueAt?.slice(0, 10) ? dayToIso(v.nextDueAt) : undefined;
            await api.patch(`/preventive-care/${p.id}`, { productName: v.productName, intervalDays: interval !== p.intervalDays ? interval : undefined, nextDueAt: due, endsOn: (v.endsOn || null) !== (p.endsOn?.slice(0, 10) ?? null) ? v.endsOn || null : undefined, notes: v.notes });
            refresh(); toast.success('Plan updated');
          }} />
      )}
      {dialog?.mode === 'dose' && (
        <QuickFormDialog open onOpenChange={(o) => !o && setDialog(null)} title={`Record ${KIND_LABEL[dialog.plan.kind].toLowerCase()}`} description={dialog.plan.productName} submitLabel="Record dose"
          fields={[{ name: 'givenAt', label: 'Given at', type: 'datetime-local', required: true, defaultValue: nowLocal(), max: nowLocal() }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
          onSubmit={(v) => recordDose(dialog.plan, localToIso(v.givenAt), v.notes || undefined)} />
      )}
    </>
  );
}

export default function PreventiveCarePage() {
  return <Suspense><PreventiveInner /></Suspense>;
}

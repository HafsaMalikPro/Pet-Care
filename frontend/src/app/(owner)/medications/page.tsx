'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pill, Plus } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { emptyItem, itemFrom, ItemValues, MedicationItemsEditor, toPayload, validateItems } from '@/components/medical/medication-form';
import { TodayDoses } from '@/components/medical/today-doses';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtDay } from '@/lib/format';
import type { Prescription } from '@/types/domain';

function MedicationDialog({ petId, existing, onClose }: { petId: string; existing?: Prescription; onClose: () => void }) {
  const qc = useQueryClient();
  const [items, setItems] = useState<ItemValues[]>(existing ? existing.items.filter((i) => i.schedules[0]?.status === 'ACTIVE').map(itemFrom) : [emptyItem()]);
  const [prescriber, setPrescriber] = useState(existing?.prescriberName ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => existing ? api.patch(`/prescriptions/${existing.id}`, { items: toPayload(items), reason: reason || undefined }) : api.post(`/pets/${petId}/medications`, { items: toPayload(items), prescriberName: prescriber || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'prescriptions') }); qc.invalidateQueries({ queryKey: ['doses'] }); toast.success(existing ? 'Schedule updated. Old reminders were replaced.' : 'Medication added with reminders'); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl" title={existing ? 'Change medication schedule' : 'Add a medication'} description={existing ? 'The previous schedule is kept in history and its reminders stop.' : 'For medicines prescribed outside PetCare. Saved as owner-entered.'}>
        <form onSubmit={(e) => { e.preventDefault(); const v = validateItems(items); setError(v); if (!v) save.mutate(); }} className="space-y-4">
          {!existing && <Field label="Prescribed by" htmlFor="rx-by"><Input id="rx-by" value={prescriber} onChange={(e) => setPrescriber(e.target.value)} placeholder="e.g. Dr Patel, Riverside Vets" /></Field>}
          <MedicationItemsEditor items={items} onChange={setItems} error={error} />
          {existing && <Field label="Reason for change" htmlFor="rx-reason"><Input id="rx-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PrescriptionCard({ rx, canEdit, onEdit }: { rx: Prescription; canEdit: boolean; onEdit: () => void }) {
  const qc = useQueryClient();
  const [stop, setStop] = useState(false);
  const discontinue = useMutation({ mutationFn: () => api.post(`/prescriptions/${rx.id}/discontinue`, { reason: 'Stopped by owner' }), onSuccess: () => { qc.invalidateQueries({ queryKey: petKeys.sub(rx.petId, 'prescriptions') }); qc.invalidateQueries({ queryKey: ['doses'] }); setStop(false); toast.success('Medication stopped. Future reminders cancelled.'); } });
  const activeItems = rx.items.filter((i) => rx.status !== 'ACTIVE' || i.schedules[0]?.status === 'ACTIVE');
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{activeItems.map((i) => `${i.medicationName}${i.strength ? ` ${i.strength}` : ''}`).join(', ')}</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">{rx.source === 'CLINIC' ? `Prescribed by ${rx.doctor?.displayName ?? 'clinic'} · ${rx.clinic?.name}` : `Owner-entered${rx.prescriberName ? ` · prescribed by ${rx.prescriberName}` : ''}`} · {fmtDate(rx.issuedAt)}</p>
        </div>
        <div className="flex items-center gap-2"><Badge tone={rx.source === 'CLINIC' ? 'primary' : 'neutral'}>{rx.source === 'CLINIC' ? 'Clinic prescription' : 'Owner-entered'}</Badge><StatusBadge status={rx.status} /></div>
      </CardHeader>
      <CardContent className="space-y-3">
        {activeItems.map((i) => (
          <div key={i.id} className="rounded-md bg-muted/50 p-3 text-sm">
            <p><span className="font-medium">{i.dosage}</span> · {i.route} · {i.frequency}</p>
            <p className="text-xs text-muted-foreground">At {i.timesOfDay.join(', ')}{i.intervalDays > 1 ? ` every ${i.intervalDays} days` : ''} · from {fmtDay(i.startDate)}{i.endDate ? ` to ${fmtDay(i.endDate)}` : ' (ongoing)'}{i.refillsAllowed ? ` · ${i.refillsAllowed} refill(s) permitted` : ''}</p>
            {i.instructions && <p className="mt-1 text-xs">{i.instructions}</p>}
          </div>
        ))}
        {rx.discontinueReason && <p className="text-xs text-muted-foreground">Discontinued {fmtDate(rx.discontinuedAt)}: {rx.discontinueReason}</p>}
        {canEdit && rx.status === 'ACTIVE' && rx.source === 'OWNER' && (
          <div className="flex gap-2"><Button size="sm" variant="outline" onClick={onEdit}>Change schedule</Button><Button size="sm" variant="ghost" onClick={() => setStop(true)}>Stop medication</Button></div>
        )}
        {rx.source === 'CLINIC' && rx.status === 'ACTIVE' && <p className="text-xs text-muted-foreground">Changes to clinic prescriptions are made by the prescribing veterinarian and update your reminders automatically.</p>}
      </CardContent>
      <ConfirmDialog open={stop} onOpenChange={setStop} title="Stop this medication?" description="All future dose reminders will be cancelled. History is kept." confirmLabel="Stop medication" tone="danger" loading={discontinue.isPending} onConfirm={() => discontinue.mutate()} />
    </Card>
  );
}

function MedicationsInner() {
  const scope = usePetScope();
  const { petId, pet } = scope;
  const [dialog, setDialog] = useState<{ existing?: Prescription } | null>(null);
  const rxs = useQuery({ queryKey: petKeys.sub(petId ?? '', 'prescriptions'), queryFn: () => api.get<Prescription[]>(`/pets/${petId}/prescriptions`), enabled: Boolean(petId) });
  const logs = useQuery({ queryKey: petKeys.sub(petId ?? '', 'med-logs'), queryFn: () => api.get<{ id: string; scheduledFor: string; status: string; administeredAt: string | null; sideEffects: string | null; notes: string | null; loggedByName: string | null; schedule: { item: { medicationName: string; dosage: string } } }[]>(`/pets/${petId}/medication-logs`), enabled: Boolean(petId) });
  const canEdit = pet?.isOwner !== false;
  const active = rxs.data?.filter((r) => r.status === 'ACTIVE') ?? [];
  const past = rxs.data?.filter((r) => r.status !== 'ACTIVE') ?? [];
  return (
    <>
      <PageHeader title="Medications & prescriptions" description="Prescription-linked dose tracking. Reminders follow every change your veterinarian makes." actions={petId && canEdit && <Button onClick={() => setDialog({})}><Plus /> Add medication</Button>} />
      <Card className="mb-6"><CardHeader><CardTitle>Today, all pets</CardTitle></CardHeader><CardContent><TodayDoses /></CardContent></Card>
      <PetScopeBar scope={scope} />
      {petId && (
        <Tabs defaultValue="active">
          <TabsList><TabsTrigger value="active">Active ({active.length})</TabsTrigger><TabsTrigger value="past">Past ({past.length})</TabsTrigger><TabsTrigger value="history">Dose history</TabsTrigger></TabsList>
          <TabsContent value="active">
            {rxs.isLoading ? <CardSkeleton /> : rxs.isError ? <ErrorState error={rxs.error} onRetry={() => rxs.refetch()} /> : !active.length ? <EmptyState icon={Pill} title="No active medications" description="Prescriptions from clinics on PetCare appear automatically. You can also add medicines yourself." /> : (
              <div className="grid gap-4 lg:grid-cols-2">{active.map((r) => <PrescriptionCard key={r.id} rx={r} canEdit={canEdit} onEdit={() => setDialog({ existing: r })} />)}</div>
            )}
          </TabsContent>
          <TabsContent value="past">{!past.length ? <EmptyState title="No past medications" /> : <div className="grid gap-4 lg:grid-cols-2">{past.map((r) => <PrescriptionCard key={r.id} rx={r} canEdit={false} onEdit={() => undefined} />)}</div>}</TabsContent>
          <TabsContent value="history">
            {logs.isLoading ? <CardSkeleton /> : !logs.data?.length ? <EmptyState icon={History} title="No doses logged yet" /> : (
              <Card><ul className="divide-y">{logs.data.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="w-44 text-muted-foreground">{fmtDateTime(l.scheduledFor)}</span>
                  <span className="min-w-0 flex-1">{l.schedule.item.medicationName} · {l.schedule.item.dosage}{l.sideEffects ? <span className="block text-xs text-warning">Side effects: {l.sideEffects}</span> : null}</span>
                  <span className="text-xs text-muted-foreground">{l.loggedByName}</span><StatusBadge status={l.status} />
                </li>
              ))}</ul></Card>
            )}
          </TabsContent>
        </Tabs>
      )}
      {dialog && petId && <MedicationDialog petId={petId} existing={dialog.existing} onClose={() => setDialog(null)} />}
    </>
  );
}

export default function MedicationsPage() {
  return <Suspense><MedicationsInner /></Suspense>;
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { itemFrom, ItemValues, MedicationItemsEditor, toPayload, validateItems } from '@/components/medical/medication-form';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtDay } from '@/lib/format';
import type { Prescription } from '@/types/domain';

type Detail = Prescription;

/** Clinic view of one prescription: details and change history; prescribers can change the schedule or discontinue it. */
export function PrescriptionManageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'prescription', id);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Detail>(`/clinic/prescriptions/${id}`, { clinic: true }) });
  const [editing, setEditing] = useState<ItemValues[] | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [stop, setStop] = useState(false);
  const [stopReason, setStopReason] = useState('');
  const canWrite = clinic.can('clinic:prescriptions.write');
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: clinicKeys.sub(clinic.clinicId, 'prescriptions') }); };
  const save = useMutation({
    mutationFn: () => api.patch(`/clinic/prescriptions/${id}`, { items: toPayload(editing!), reason: reason || undefined }, { clinic: true }),
    onSuccess: () => { refresh(); setEditing(null); setReason(''); toast.success('Prescription updated. The owner’s dose reminders were replaced.'); },
  });
  const discontinue = useMutation({
    mutationFn: () => api.post(`/clinic/prescriptions/${id}/discontinue`, { reason: stopReason || undefined }, { clinic: true }),
    onSuccess: () => { refresh(); setStop(false); toast.success('Prescription discontinued'); },
  });
  const rx = q.data;
  const active = rx ? rx.items.filter((i) => rx.status !== 'ACTIVE' || i.schedules[0]?.status === 'ACTIVE') : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl" title={editing ? 'Change prescription' : 'Prescription'} description={rx ? `${rx.pet?.name ?? ''} · issued ${fmtDate(rx.issuedAt)}` : undefined}>
        {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !rx ? null : editing ? (
          <form onSubmit={(e) => { e.preventDefault(); const v = validateItems(editing); setError(v); if (!v) save.mutate(); }} className="space-y-4">
            <MedicationItemsEditor items={editing} onChange={setEditing} error={error} />
            <Field label="Reason for change" htmlFor="crx-reason"><Input id="crx-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Dose reduced after recheck" /></Field>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setEditing(null)}>Back</Button><Button type="submit" loading={save.isPending}>Save changes</Button></DialogFooter>
          </form>
        ) : (
          <div className="space-y-4 text-sm" data-testid="rx-detail">
            <div className="flex items-center gap-2"><StatusBadge status={rx.status} />{rx.doctor && <span className="text-muted-foreground">Prescribed by {rx.doctor.displayName}</span>}</div>
            {active.map((i) => (
              <div key={i.id} className="rounded-md bg-muted/50 p-3">
                <p className="font-medium">{i.medicationName}{i.strength ? ` ${i.strength}` : ''}</p>
                <p>{i.dosage} · {i.route} · {i.frequency}</p>
                <p className="text-xs text-muted-foreground">At {i.timesOfDay.join(', ')} · from {fmtDay(i.startDate)}{i.endDate ? ` to ${fmtDay(i.endDate)}` : ' (ongoing)'}</p>
              </div>
            ))}
            {rx.discontinueReason && <p className="text-xs text-muted-foreground">Discontinued {fmtDate(rx.discontinuedAt)}: {rx.discontinueReason}</p>}
            {!!rx.changes?.length && (
              <div><p className="mb-1 font-medium">History</p><ul className="space-y-0.5 text-xs text-muted-foreground">{rx.changes.map((c) => <li key={c.id}>{fmtDateTime(c.createdAt)} · {c.changeType.toLowerCase()}{c.reason ? `: ${c.reason}` : ''}</li>)}</ul></div>
            )}
            {canWrite && rx.status === 'ACTIVE' && (
              <DialogFooter>
                <Button variant="ghost" onClick={() => setStop(true)}>Discontinue</Button>
                <Button onClick={() => setEditing(active.map(itemFrom))}>Change schedule</Button>
              </DialogFooter>
            )}
          </div>
        )}
      </DialogContent>
      <ConfirmDialog open={stop} onOpenChange={setStop} title="Discontinue this prescription?" description="All future dose reminders for the owner are cancelled. The history is kept." confirmLabel="Discontinue" tone="danger" loading={discontinue.isPending} onConfirm={() => discontinue.mutate()}>
        <Field label="Reason (shown to the owner)" htmlFor="crx-stop"><Input id="crx-stop" value={stopReason} onChange={(e) => setStopReason(e.target.value)} /></Field>
      </ConfirmDialog>
    </Dialog>
  );
}

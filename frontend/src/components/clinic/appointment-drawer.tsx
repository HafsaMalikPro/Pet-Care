'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Paperclip, Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { SlotPicker } from '@/components/appointments/slot-picker';
import { openDocument } from '@/components/forms/file-upload';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { Appointment } from '@/types/clinic';

type Action = 'confirm' | 'check-in' | 'start' | 'complete' | 'no-show' | 'cancel' | 'request-reschedule';
const ACTIONS: Record<string, { action: Action; label: string; variant?: 'default' | 'outline' | 'danger' }[]> = {
  PENDING: [{ action: 'confirm', label: 'Confirm' }, { action: 'request-reschedule', label: 'Request new time', variant: 'outline' }, { action: 'cancel', label: 'Cancel', variant: 'danger' }],
  CONFIRMED: [{ action: 'check-in', label: 'Check in' }, { action: 'start', label: 'Start consultation', variant: 'outline' }, { action: 'request-reschedule', label: 'Request new time', variant: 'outline' }, { action: 'no-show', label: 'Mark no-show', variant: 'outline' }, { action: 'cancel', label: 'Cancel', variant: 'danger' }],
  CHECKED_IN: [{ action: 'start', label: 'Start consultation' }, { action: 'complete', label: 'Complete', variant: 'outline' }],
  IN_PROGRESS: [{ action: 'complete', label: 'Complete visit' }],
  RESCHEDULE_REQUESTED: [{ action: 'cancel', label: 'Cancel', variant: 'danger' }],
};

export function AppointmentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'appointment', id);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Appointment & { canClinical: boolean }>(`/clinic/appointments/${id}`, { clinic: true }) });
  const [prompt, setPrompt] = useState<Action | 'move' | null>(null);
  const [reason, setReason] = useState('');
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [video, setVideo] = useState<string | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); };
  const act = useMutation({
    mutationFn: (a: Action) => api.post(`/clinic/appointments/${id}/${a}`, { reason: reason || undefined, proposedStartAt: a === 'request-reschedule' ? slot ?? undefined : undefined }, { clinic: true }),
    onSuccess: (_d, a) => { refresh(); setPrompt(null); setReason(''); setSlot(null); toast.success(a === 'confirm' ? 'Confirmed. The owner was notified.' : 'Updated'); },
  });
  const move = useMutation({ mutationFn: () => api.post(`/clinic/appointments/${id}/reschedule`, { startAt: slot, reason: reason || undefined }, { clinic: true }), onSuccess: () => { refresh(); setPrompt(null); setSlot(null); toast.success('Appointment moved. The owner was notified.'); } });
  const addNote = useMutation({ mutationFn: () => api.post(`/clinic/appointments/${id}/notes`, { content: note }, { clinic: true }), onSuccess: () => { setNote(''); qc.invalidateQueries({ queryKey: key }); } });
  const saveVideo = useMutation({ mutationFn: () => api.patch(`/clinic/appointments/${id}/video`, { videoUrl: video || null }, { clinic: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: key }); toast.success('Video link saved'); } });
  const a = q.data;
  const can = clinic.can('clinic:appointments.manage');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent side="right" className="max-w-lg" title={a ? `${a.pet.name} · ${a.service?.name ?? 'Appointment'}` : 'Appointment'} description={a ? `${fmtDateTime(a.startAt, a.branch.timezone, 'EEE d MMM yyyy, HH:mm zzz')} · ${a.reference}` : undefined}>
        {q.isLoading ? <CardSkeleton /> : q.isError ? <ErrorState error={q.error} /> : a && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={a.status} />{a.pet.isDemo && <DemoBadge />}{a.type === 'VIRTUAL' && <Badge tone="info">Video consultation</Badge>}{a.lateCancellation && <Badge tone="warning">Late cancellation</Badge>}</div>
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-xs text-muted-foreground">Owner</p><p className="font-medium">{a.bookedBy?.profile ? `${a.bookedBy.profile.firstName} ${a.bookedBy.profile.lastName}` : '—'}</p><p className="text-xs text-muted-foreground">{a.bookedBy?.profile?.phone ?? a.bookedBy?.email}</p></div>
              <div><p className="text-xs text-muted-foreground">Doctor · branch</p><p className="font-medium">{a.doctor.displayName}</p><p className="text-xs text-muted-foreground">{a.branch.name}</p></div>
            </div>
            {!!a.pet.allergies?.length && <p className="flex items-center gap-1.5 rounded-md bg-danger-soft p-2 text-xs"><AlertTriangle className="h-3.5 w-3.5 text-danger" />Allergies: {a.pet.allergies.map((x) => x.allergen).join(', ')}</p>}
            {a.reason && <div><p className="text-xs text-muted-foreground">Reason for visit</p><p>{a.reason}</p></div>}
            {a.ownerNotes && <div><p className="text-xs text-muted-foreground">Owner notes</p><p>{a.ownerNotes}</p></div>}
            {!!a.attachedDocuments?.length && <div><p className="mb-1 text-xs text-muted-foreground">Attached by owner</p><div className="flex flex-wrap gap-2">{a.attachedDocuments.map((d) => <button key={d.id} onClick={() => openDocument(d.id, { clinic: true })} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs hover:bg-secondary cursor-pointer"><Paperclip className="h-3 w-3" />{d.title}</button>)}</div></div>}
            {a.cancellationReason && <p className="text-muted-foreground">Cancellation reason: {a.cancellationReason}</p>}
            {can && ACTIONS[a.status] && (
              <div className="flex flex-wrap gap-2">
                {ACTIONS[a.status].map((x) => <Button key={x.action} size="sm" variant={x.variant ?? 'default'} loading={act.isPending && act.variables === x.action} onClick={() => (x.action === 'cancel' || x.action === 'request-reschedule' ? setPrompt(x.action) : act.mutate(x.action))}>{x.label}</Button>)}
                {['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'].includes(a.status) && <Button size="sm" variant="ghost" onClick={() => setPrompt('move')}>Move (agreed with owner)</Button>}
              </div>
            )}
            {a.canClinical && ['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED'].includes(a.status) && <Button variant="outline" asChild><Link href={a.consultation ? `/clinic/consultations/${a.consultation.id}` : `/clinic/consultations/new?appointment=${a.id}`}><Stethoscope /> {a.consultation ? 'Open consultation record' : 'Start consultation record'}</Link></Button>}
            <Button variant="link" asChild className="px-0"><Link href={`/clinic/patients/${a.pet.id}`}>Open patient record</Link></Button>
            {a.type === 'VIRTUAL' && can && (
              <div className="flex items-end gap-2"><Field label="Video link (https)" htmlFor="vid" className="flex-1"><Input id="vid" value={video ?? a.videoUrl ?? ''} onChange={(e) => setVideo(e.target.value)} placeholder="https://meet.example.com/…" /></Field><Button size="sm" onClick={() => saveVideo.mutate()} loading={saveVideo.isPending}>Save</Button></div>
            )}
            <div>
              <p className="mb-1 text-xs font-semibold">Internal notes</p>
              <ul className="mb-2 space-y-1.5">{a.notes?.map((n) => <li key={n.id} className="rounded-md bg-muted/60 p-2 text-xs"><p>{n.content}</p><p className="mt-0.5 text-muted-foreground">{n.authorName} · {fmtDateTime(n.createdAt)}</p></li>)}</ul>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(); }}><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (not visible to the owner)" aria-label="Internal note" /><Button size="sm" type="submit" loading={addNote.isPending}>Add</Button></form>
            </div>
            <div><p className="mb-1 text-xs font-semibold">History</p><ol className="space-y-1">{a.statusHistory?.map((h) => <li key={h.id} className="flex items-center gap-2 text-xs"><span className="w-36 text-muted-foreground">{fmtDateTime(h.createdAt)}</span><StatusBadge status={h.toStatus} />{h.reason && <span className="truncate text-muted-foreground">{h.reason}</span>}</li>)}</ol></div>
          </div>
        )}
        {a && prompt && (
          <Dialog open onOpenChange={(o) => !o && setPrompt(null)}>
            <DialogContent className="max-w-2xl" title={prompt === 'cancel' ? 'Cancel appointment' : prompt === 'move' ? 'Move appointment' : 'Ask the owner to reschedule'} description={prompt === 'cancel' ? 'The owner is notified immediately with your reason.' : prompt === 'move' ? 'Use when the new time was agreed with the owner.' : 'Optionally propose a new time the owner can accept with one tap.'}>
              {prompt !== 'cancel' && a.branch.id && a.service?.id && <SlotPicker clinicId={clinic.clinicId} branchId={a.branch.id} serviceId={a.service.id} doctorId={a.doctor.id} value={slot} onChange={(s) => setSlot(s.startAt)} />}
              <Field label={prompt === 'cancel' ? 'Reason (required)' : 'Message to the owner'} htmlFor="p-reason" className="mt-3"><Textarea id="p-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPrompt(null)}>Back</Button>
                {prompt === 'move' ? <Button disabled={!slot} loading={move.isPending} onClick={() => move.mutate()}>Move appointment</Button>
                  : <Button variant={prompt === 'cancel' ? 'danger' : 'default'} disabled={prompt === 'cancel' && !reason.trim()} loading={act.isPending} onClick={() => act.mutate(prompt)}>{prompt === 'cancel' ? 'Cancel appointment' : 'Send request'}</Button>}
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}

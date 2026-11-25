'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MapPin, Phone, Star, Video, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { SlotPicker } from '@/components/appointments/slot-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { api } from '@/lib/api';
import { fmtDateTime, money } from '@/lib/format';
import type { Appointment } from '@/types/clinic';

const ACTIVE = ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'];

export default function AppointmentPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const qc = useQueryClient();
  const [now] = useState(Date.now);
  const key = ['appointment', appointmentId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Appointment>(`/appointments/${appointmentId}`) });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [resOpen, setResOpen] = useState(false);
  const [slot, setSlot] = useState<string | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['appointments'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const cancel = useMutation({ mutationFn: () => api.post(`/appointments/${appointmentId}/cancel`, { reason: reason || undefined }), onSuccess: () => { refresh(); setCancelOpen(false); toast.success('Appointment cancelled. Reminders stopped.'); } });
  const resched = useMutation({ mutationFn: () => api.post(`/appointments/${appointmentId}/reschedule`, { startAt: slot }), onSuccess: () => { refresh(); setResOpen(false); setSlot(null); toast.success('New time sent to the clinic'); }, onError: () => qc.invalidateQueries({ queryKey: ['availability'] }) });
  const accept = useMutation({ mutationFn: () => api.post(`/appointments/${appointmentId}/accept-proposal`), onSuccess: () => { refresh(); toast.success('New time confirmed'); } });

  if (q.isLoading) return <CardSkeleton rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  const tz = a.branch.timezone;
  const active = ACTIVE.includes(a.status);
  const hoursUntil = (new Date(a.startAt).getTime() - now) / 3_600_000;
  const late = a.policy && hoursUntil < a.policy.cancellationWindowHours;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs text-muted-foreground">Reference {a.reference}</p>
          <h1 className="text-2xl font-semibold tracking-tight">{a.service?.name ?? 'Appointment'} for {a.pet.name}</h1>
          <p className="mt-1 text-muted-foreground">{fmtDateTime(a.startAt, tz, 'EEEE d MMMM yyyy, HH:mm zzz')}</p>
        </div>
        <StatusBadge status={a.status} className="self-start text-sm" />
      </div>
      {a.status === 'PENDING' && <InlineAlert className="mb-4" title="Waiting for the clinic">{a.clinic.name} will confirm this time or suggest another. You’ll get a notification.</InlineAlert>}
      {a.status === 'RESCHEDULE_REQUESTED' && (
        <InlineAlert tone="warning" className="mb-4" title="The clinic asked to reschedule">
          {a.proposedStartAt ? <>Suggested new time: <strong>{fmtDateTime(a.proposedStartAt, tz, 'EEEE d MMM, HH:mm zzz')}</strong>.</> : 'Please choose a new time.'}
          <div className="mt-2 flex gap-2">{a.proposedStartAt && <Button size="sm" onClick={() => accept.mutate()} loading={accept.isPending}>Accept new time</Button>}<Button size="sm" variant="outline" onClick={() => setResOpen(true)}>Pick another time</Button></div>
        </InlineAlert>
      )}
      {a.status.startsWith('CANCELLED') && <InlineAlert tone="danger" className="mb-4" title={a.status === 'CANCELLED_BY_CLINIC' ? 'Cancelled by the clinic' : 'You cancelled this appointment'}>{a.cancellationReason}{a.lateCancellation ? ' (late cancellation)' : ''}</InlineAlert>}
      <div className="grid gap-4 md:grid-cols-[1fr_300px]">
        <Card>
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div><p className="text-xs text-muted-foreground">Veterinarian</p><p className="font-medium">{a.doctor.displayName}</p></div>
            <div><p className="text-xs text-muted-foreground">Duration</p><p className="font-medium">{a.service?.durationMinutes ?? '—'} minutes</p></div>
            <div><p className="text-xs text-muted-foreground">Price</p><p className="font-medium">{a.service?.price != null ? money(a.service.price, a.clinic.currency) : '—'}</p></div>
            <div><p className="text-xs text-muted-foreground">Booked</p><p className="font-medium">{a.source === 'CLINIC' ? 'By the clinic' : 'Online'}</p></div>
            {a.reason && <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Reason</p><p>{a.reason}</p></div>}
            {a.type === 'VIRTUAL' && <div className="sm:col-span-2">{a.videoUrl && a.status === 'CONFIRMED' ? <Button asChild><a href={a.videoUrl} target="_blank" rel="noopener noreferrer"><Video /> Join video consultation</a></Button> : <p className="text-muted-foreground"><Video className="mr-1 inline h-4 w-4" />The clinic will add the video link before the appointment.</p>}</div>}
            {a.consultation?.status === 'SIGNED' && <div className="sm:col-span-2"><Link href={`/pets/${a.pet.id}`} className="text-primary hover:underline">View visit records in {a.pet.name}’s timeline</Link></div>}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle>{a.clinic.name}</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
            <p className="flex gap-2"><MapPin className="h-4 w-4 text-muted-foreground" />{a.branch.name}, {a.branch.addressLine1}, {a.branch.city}</p>
            {(a.branch.phone || a.clinic.phone) && <p className="flex gap-2"><Phone className="h-4 w-4 text-muted-foreground" /><a href={`tel:${a.branch.phone ?? a.clinic.phone}`}>{a.branch.phone ?? a.clinic.phone}</a></p>}
            <Link href={`/clinics/${a.clinic.slug}`} className="text-primary hover:underline">Clinic profile</Link>
          </CardContent></Card>
          {active && a.canManage && (
            <Card><CardContent className="space-y-2 pt-5">
              {a.policy?.allowOwnerReschedule && <Button variant="outline" className="w-full" onClick={() => setResOpen(true)}><CalendarClock /> Reschedule</Button>}
              <Button variant="ghost" className="w-full text-danger" onClick={() => setCancelOpen(true)}><XCircle /> Cancel appointment</Button>
              {a.policy && <p className="text-xs text-muted-foreground">Free cancellation up to {a.policy.cancellationWindowHours} hours before.</p>}
            </CardContent></Card>
          )}
          {a.status === 'COMPLETED' && !a.review && <Button className="w-full" variant="outline" asChild><Link href={`/appointments/${a.id}/review`}><Star /> Leave a verified review</Link></Button>}
        </div>
      </div>
      <Card className="mt-4"><CardHeader><CardTitle>Status history</CardTitle></CardHeader><CardContent>
        <ol className="space-y-2 text-sm">{a.statusHistory?.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-2"><span className="w-44 text-muted-foreground">{fmtDateTime(h.createdAt)}</span><StatusBadge status={h.toStatus} />{h.reason && <span className="text-muted-foreground">{h.reason}</span>}</li>)}</ol>
      </CardContent></Card>
      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Cancel this appointment?" description={late ? `This is within ${a.policy?.cancellationWindowHours} hours of the appointment and counts as a late cancellation under the clinic’s policy.` : 'The clinic will be notified and the time released.'} confirmLabel="Cancel appointment" tone="danger" loading={cancel.isPending} onConfirm={() => cancel.mutate()}>
        <Field label="Reason (optional)" htmlFor="c-reason"><Textarea id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </ConfirmDialog>
      <Dialog open={resOpen} onOpenChange={setResOpen}><DialogContent className="max-w-2xl" title="Choose a new time" description="Your current time is kept until the new one is saved.">
        {a.branch.id && a.service?.id && <SlotPicker clinicId={a.clinic.id} branchId={a.branch.id} serviceId={a.service.id} value={slot} onChange={(s) => setSlot(s.startAt)} />}
        <DialogFooter><Button variant="outline" onClick={() => setResOpen(false)}>Keep current time</Button><Button disabled={!slot} loading={resched.isPending} onClick={() => resched.mutate()}>Move appointment</Button></DialogFooter>
      </DialogContent></Dialog>
    </div>
  );
}

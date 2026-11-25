'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { petKeys } from '@/features/pets/hooks';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Transfer { id: string; status: string; toEmail: string; message: string | null; keepClinicAccess: boolean; expiresAt: string; createdAt: string }
export interface IncomingTransfer extends Transfer { pet: { id: string; name: string; species: { name: string }; breed: { name: string } | null }; from: { firstName: string; lastName: string } | null }

/** Owner side: start, view and cancel an ownership transfer for one pet. */
export function PetTransferControl({ petId, petName }: { petId: string; petName: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ email: '', message: '', keepClinicAccess: false, confirm: false });
  const list = useQuery({ queryKey: petKeys.sub(petId, 'transfers'), queryFn: () => api.get<Transfer[]>(`/pets/${petId}/transfers`) });
  const pending = list.data?.find((t) => t.status === 'PENDING');
  const inv = () => qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'transfers') });
  const start = useMutation({ mutationFn: () => api.post(`/pets/${petId}/transfers`, { email: v.email, message: v.message || undefined, keepClinicAccess: v.keepClinicAccess }), meta: { silent: true }, onSuccess: () => { inv(); setOpen(false); toast.success(`Transfer request sent to ${v.email}`); } });
  const cancel = useMutation({ mutationFn: (id: string) => api.delete(`/pet-transfers/${id}`), onSuccess: () => { inv(); toast.success('Transfer cancelled'); } });
  return (
    <>
      {pending ? (
        <InlineAlert tone="warning" className="mb-4" title="Ownership transfer pending">
          Waiting for {pending.toEmail} to accept (expires {fmtDate(pending.expiresAt)}). <Button size="sm" variant="link" className="h-auto p-0" loading={cancel.isPending} onClick={() => cancel.mutate(pending.id)}>Cancel transfer</Button>
        </InlineAlert>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => { setV({ email: '', message: '', keepClinicAccess: false, confirm: false }); start.reset(); setOpen(true); }}><ArrowRightLeft /> Transfer</Button>
      )}
      {open && <Dialog open onOpenChange={setOpen}><DialogContent title={`Transfer ${petName} to a new owner`} description="For rehoming, adoption or a breeder handover. The new owner accepts with their own PetCare account.">
        {start.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(start.error)}</InlineAlert>}
        <div className="space-y-3 text-sm">
          <Field label="New owner’s email" htmlFor="tr-email"><Input id="tr-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
          <Field label="Message (optional)" htmlFor="tr-msg"><Textarea id="tr-msg" rows={3} maxLength={1000} value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} /></Field>
          <label className="flex items-start gap-2"><Checkbox className="mt-0.5" checked={v.keepClinicAccess} onCheckedChange={(c) => setV({ ...v, keepClinicAccess: c === true })} /><span>Let clinics that can currently see {petName}’s history keep that access. Otherwise the new owner decides.</span></label>
          <ul className="list-disc space-y-1 rounded-md bg-muted p-3 pl-7 text-xs text-muted-foreground"><li>{petName}’s complete medical history moves with {petName}.</li><li>When accepted, you and everyone you shared {petName} with lose access, and care tasks end.</li><li><Link className="text-primary underline" href="/reports">Download the medical passport</Link> first if you want to keep a copy.</li></ul>
          <label className="flex items-start gap-2 font-medium"><Checkbox className="mt-0.5" checked={v.confirm} onCheckedChange={(c) => setV({ ...v, confirm: c === true })} /><span>I understand I will lose access to {petName} when the transfer is accepted.</span></label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={start.isPending} disabled={!v.email || !v.confirm} onClick={() => start.mutate()}>Send transfer request</Button></DialogFooter>
      </DialogContent></Dialog>}
    </>
  );
}

/** Recipient side: pending transfers addressed to the signed-in user. */
export function IncomingTransfers() {
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['pet-transfers', 'incoming'], queryFn: () => api.get<IncomingTransfer[]>('/pet-transfers/incoming') });
  const act = useMutation({
    mutationFn: (x: { id: string; action: 'accept' | 'decline' }) => api.post<{ petId?: string }>(`/pet-transfers/${x.id}/${x.action}`),
    onSuccess: (r, x) => { qc.invalidateQueries({ queryKey: ['pet-transfers'] }); qc.invalidateQueries({ queryKey: petKeys.all }); if (x.action === 'accept' && r.petId) { toast.success('Welcome to your new pet!'); router.push(`/pets/${r.petId}`); } else toast.success('Transfer declined'); },
  });
  if (!q.data?.length) return null;
  return (
    <Card className="mb-6 border-primary/40"><CardHeader><CardTitle>Pets being transferred to you</CardTitle></CardHeader><CardContent>
      <ul className="divide-y text-sm">{q.data.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><p className="font-medium">{t.pet.name} · {t.pet.species.name}{t.pet.breed ? ` (${t.pet.breed.name})` : ''}</p><p className="text-xs text-muted-foreground">From {t.from ? `${t.from.firstName} ${t.from.lastName}` : 'a PetCare user'} · expires {fmtDate(t.expiresAt)}</p>{t.message && <p className="mt-1 text-xs italic">“{t.message}”</p>}</div>
          <div className="flex gap-2"><Button size="sm" loading={act.isPending && act.variables?.id === t.id && act.variables.action === 'accept'} onClick={() => act.mutate({ id: t.id, action: 'accept' })}>Accept</Button><Button size="sm" variant="outline" onClick={() => act.mutate({ id: t.id, action: 'decline' })}>Decline</Button></div>
        </li>
      ))}</ul>
    </CardContent></Card>
  );
}

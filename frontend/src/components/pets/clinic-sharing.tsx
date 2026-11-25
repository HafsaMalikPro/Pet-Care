'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { petKeys } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Shares {
  grants: { id: string; clinic: { id: string; name: string }; scope: 'FULL' | 'BASIC'; expiresAt: string | null; revokedAt: string | null; createdAt: string; active: boolean }[];
  clinicsVisited: { id: string; name: string }[];
}

/** Owner-controlled, revocable, optionally time-limited sharing of medical history with clinics. */
export function ClinicSharing({ petId, isOwner }: { petId: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: petKeys.sub(petId, 'shares'), queryFn: () => api.get<Shares>(`/pets/${petId}/clinic-access`), enabled: isOwner });
  const [clinicId, setClinicId] = useState('');
  const [scope, setScope] = useState<'FULL' | 'BASIC'>('FULL');
  const [expiresAt, setExpiresAt] = useState('');
  const invalidate = () => qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'shares') });
  const grant = useMutation({ mutationFn: () => api.post(`/pets/${petId}/clinic-access`, { clinicId, scope, expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : undefined }), onSuccess: () => { invalidate(); toast.success('Access granted'); setClinicId(''); } });
  const revoke = useMutation({ mutationFn: (cid: string) => api.delete(`/pets/${petId}/clinic-access/${cid}`), onSuccess: () => { invalidate(); toast.success('Access revoked'); } });
  const { ask, dialog: confirmDialog } = useConfirm();
  if (!isOwner) return <InlineAlert>Only the pet’s owner can manage clinic sharing.</InlineAlert>;
  if (q.isLoading) return <CardSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const activeIds = new Set(q.data!.grants.filter((g) => g.active).map((g) => g.clinic.id));
  const candidates = q.data!.clinicsVisited.filter((c) => !activeIds.has(c.id));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      {confirmDialog}
      <Card>
        <CardHeader><div><CardTitle>Who can see this pet’s history</CardTitle><CardDescription>Clinics you book with can always see the records they created plus allergies, conditions and vaccinations. Grant full access to share the complete history.</CardDescription></div></CardHeader>
        <CardContent>
          {!q.data!.grants.length ? <p className="text-sm text-muted-foreground">You haven’t shared full history with any clinic.</p> : (
            <ul className="divide-y">
              {q.data!.grants.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">{g.clinic.name}</p>
                    <p className="text-muted-foreground">{g.scope === 'FULL' ? 'Full medical history' : 'Basic safety profile'} · since {fmtDate(g.createdAt)}{g.expiresAt ? ` · until ${fmtDate(g.expiresAt)}` : ''}</p>
                  </div>
                  {g.active ? <Button size="sm" variant="outline" onClick={() => ask({ title: `Stop sharing with ${g.clinic.name}?`, description: 'The clinic loses access to this pet’s history straight away. Records it created stay with the clinic. You can share again later.', confirmLabel: 'Revoke access', run: () => revoke.mutateAsync(g.clinic.id) })} loading={revoke.isPending && revoke.variables === g.clinic.id}>Revoke</Button> : <Badge>{g.revokedAt ? 'Revoked' : 'Expired'}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Share with a clinic</CardTitle></CardHeader>
        <CardContent>
          {!candidates.length ? <p className="text-sm text-muted-foreground">Clinics you have booked with will appear here.</p> : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (clinicId) grant.mutate(); }}>
              <Field label="Clinic" htmlFor="share-clinic"><Select id="share-clinic" value={clinicId} onChange={(e) => setClinicId(e.target.value)}><option value="">Select…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Access" htmlFor="share-scope"><Select id="share-scope" value={scope} onChange={(e) => setScope(e.target.value as 'FULL' | 'BASIC')}><option value="FULL">Full medical history</option><option value="BASIC">Basic safety profile only</option></Select></Field>
              <Field label="Expires (optional)" htmlFor="share-exp" hint="Leave empty to share until you revoke."><Input id="share-exp" type="date" min={new Date().toISOString().slice(0, 10)} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
              <Button type="submit" className="w-full" loading={grant.isPending} disabled={!clinicId}>Grant access</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

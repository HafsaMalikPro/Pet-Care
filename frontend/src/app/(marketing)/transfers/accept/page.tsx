'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Preview { id: string; toEmail: string; message: string | null; expiresAt: string; keepClinicAccess: boolean; from: string | null; pet: { name: string; species: string; breed: string | null; dateOfBirth: string | null } }

function Inner() {
  const token = useSearchParams().get('token') ?? '';
  const router = useRouter();
  const qc = useQueryClient();
  const { me, isLoading } = useSession();
  const p = useQuery({ queryKey: ['pet-transfer', token], queryFn: () => api.get<Preview>('/pet-transfers/preview', { query: { token } }), enabled: Boolean(token), retry: false });
  const accept = useMutation({ mutationFn: () => api.post<{ petId: string }>('/pet-transfers/accept', { token }), meta: { silent: true }, onSuccess: (r) => { qc.invalidateQueries(); toast.success('Transfer accepted'); router.replace(`/pets/${r.petId}`); } });
  const decline = useMutation({ mutationFn: () => api.post('/pet-transfers/decline', { token }), meta: { silent: true }, onSuccess: () => { toast.success('Transfer declined'); router.replace('/dashboard'); } });
  const next = `/transfers/accept?token=${encodeURIComponent(token)}`;
  if (!token) return <ErrorState error={new Error('This transfer link is incomplete.')} />;
  if (p.isLoading || isLoading) return <CardSkeleton />;
  if (p.isError || !p.data) return <ErrorState error={p.error} />;
  const v = p.data;
  const wrong = me && me.email.toLowerCase() !== v.toEmail.toLowerCase();
  const err = accept.error ?? decline.error;
  return (
    <Card><CardHeader><CardTitle>Accept {v.pet.name}?</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
      <p>{v.from ?? 'A PetCare user'} wants to transfer ownership of <strong>{v.pet.name}</strong> ({v.pet.species}{v.pet.breed ? `, ${v.pet.breed}` : ''}{v.pet.dateOfBirth ? `, born ${fmtDate(v.pet.dateOfBirth)}` : ''}) to you.</p>
      {v.message && <p className="rounded-md bg-muted p-3 italic">“{v.message}”</p>}
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground"><li>{v.pet.name}’s medical history comes with them.</li><li>{v.keepClinicAccess ? 'Clinics that currently have access will keep it. You can change this later.' : 'No clinic will have access to the history until you share it.'}</li><li>{v.pet.name} counts toward your plan’s pet limit.</li></ul>
      <p className="text-xs text-muted-foreground">This link expires on {fmtDate(v.expiresAt)}.</p>
      {err && <InlineAlert tone="danger">{errorMessage(err)}</InlineAlert>}
      {!me ? <div className="flex gap-2"><Button asChild><Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in to respond</Link></Button><Button asChild variant="outline"><Link href={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></Button></div>
        : wrong ? <InlineAlert tone="warning">This transfer was sent to {v.toEmail}, but you’re signed in as {me.email}. <Link className="underline" href={`/login?switch=1&next=${encodeURIComponent(next)}`}>Switch account</Link></InlineAlert>
        : <div className="flex gap-2"><Button onClick={() => accept.mutate()} loading={accept.isPending}>Accept {v.pet.name}</Button><Button variant="outline" onClick={() => decline.mutate()} loading={decline.isPending}>Decline</Button></div>}
    </CardContent></Card>
  );
}
export default function AcceptTransferPage() { return <div className="mx-auto max-w-lg px-4 py-12"><Suspense><Inner /></Suspense></div>; }

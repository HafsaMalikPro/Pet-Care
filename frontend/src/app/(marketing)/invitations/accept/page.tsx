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
import { HOUSEHOLD_ROLES, PET_PERMISSIONS } from '@/types/household';

interface Preview { household: string; role: string; email: string; pets: string[]; permissions: string[]; accessExpiresAt: string | null; invitedBy: string | null }

function Inner() {
  const token = useSearchParams().get('token') ?? '';
  const router = useRouter();
  const qc = useQueryClient();
  const { me, isLoading } = useSession();
  const p = useQuery({ queryKey: ['invitation', token], queryFn: () => api.get<Preview>('/invitations/preview', { query: { token } }), enabled: Boolean(token), retry: false });
  const accept = useMutation({ mutationFn: () => api.post('/invitations/accept', { token }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries(); toast.success('You’ve joined the household'); router.replace('/caregivers'); } });
  const next = `/invitations/accept?token=${encodeURIComponent(token)}`;
  if (!token) return <ErrorState error={new Error('This invitation link is incomplete.')} />;
  if (p.isLoading || isLoading) return <CardSkeleton />;
  if (p.isError || !p.data) return <ErrorState error={p.error} />;
  const v = p.data;
  const wrongAccount = me && me.email.toLowerCase() !== v.email.toLowerCase();
  return (
    <Card><CardHeader><CardTitle>Join “{v.household}”</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
      <p>{v.invitedBy ?? 'A PetCare user'} invited you as <strong>{HOUSEHOLD_ROLES.find(([r]) => r === v.role)?.[1] ?? v.role}</strong>{v.pets.length ? <> for <strong>{v.pets.join(', ')}</strong></> : ' with full access to all pets'}.</p>
      {!!v.permissions.length && <ul className="list-disc pl-5 text-muted-foreground">{v.permissions.map((c) => <li key={c}>{PET_PERMISSIONS.find(([x]) => x === c)?.[1] ?? c}</li>)}</ul>}
      {v.accessExpiresAt && <p className="text-muted-foreground">Access ends on {fmtDate(v.accessExpiresAt)}.</p>}
      <p className="text-xs text-muted-foreground">You use your own account; the owner can change or end your access at any time.</p>
      {accept.error && <InlineAlert tone="danger">{errorMessage(accept.error)}</InlineAlert>}
      {!me ? <div className="flex gap-2"><Button asChild><Link href={`/login?next=${encodeURIComponent(next)}`}>Sign in to accept</Link></Button><Button asChild variant="outline"><Link href={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></Button></div>
        : wrongAccount ? <InlineAlert tone="warning">This invitation was sent to {v.email}, but you’re signed in as {me.email}. <Link className="underline" href={`/login?switch=1&next=${encodeURIComponent(next)}`}>Switch account</Link></InlineAlert>
        : <Button onClick={() => accept.mutate()} loading={accept.isPending}>Accept invitation</Button>}
    </CardContent></Card>
  );
}

export default function AcceptInvitationPage() {
  return <div className="mx-auto max-w-lg px-4 py-12"><Suspense><Inner /></Suspense></div>;
}

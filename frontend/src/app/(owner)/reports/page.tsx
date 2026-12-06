'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileJson, FileText, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { usePets } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

interface Exp { id: string; kind: string; format: string; status: string; error: string | null; createdAt: string; completedAt: string | null; expiresAt: string | null; pet: { id: string; name: string } | null }

export default function ReportsPage() {
  const qc = useQueryClient();
  const pets = usePets();
  const list = useQuery({ queryKey: ['exports'], queryFn: () => api.get<Exp[]>('/exports'), refetchInterval: (q) => (q.state.data?.some((e) => e.status === 'QUEUED' || e.status === 'PROCESSING') ? 3000 : false) });
  const done = () => { qc.invalidateQueries({ queryKey: ['exports'] }); toast.success('Export started. It will appear below when ready.'); };
  const passport = useMutation({ mutationFn: (v: { petId: string; format: 'PDF' | 'JSON' }) => api.post(`/pets/${v.petId}/medical-passport/export`, { format: v.format }), onSuccess: done });
  const account = useMutation({ mutationFn: () => api.post('/account/export'), onSuccess: done });
  const download = async (id: string) => { const r = await api.get<{ url: string }>(`/exports/${id}/download`); window.location.assign(r.url); };
  return (
    <>
      <PageHeader title="Reports & medical passport" description="Take your pets’ complete history anywhere: to a new vet, when travelling, or for insurance. Exports are free on every plan." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader><div><CardTitle>Medical passport</CardTitle><CardDescription>Vaccinations, prescriptions, consultations, lab results, allergies and documents, with clinic-verified vs owner-entered marked clearly.</CardDescription></div></CardHeader><CardContent>
          {pets.isLoading ? <CardSkeleton /> : pets.isError ? <ErrorState error={pets.error} onRetry={() => pets.refetch()} /> : !pets.data?.length ? <EmptyState icon={ScrollText} title="No pets yet" /> : <ul className="divide-y">{pets.data.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span className="font-medium">{p.name}</span><span className="flex gap-2"><Button size="sm" variant="outline" loading={passport.isPending && passport.variables?.petId === p.id && passport.variables.format === 'PDF'} onClick={() => passport.mutate({ petId: p.id, format: 'PDF' })}><FileText /> PDF</Button><Button size="sm" variant="ghost" loading={passport.isPending && passport.variables?.petId === p.id && passport.variables.format === 'JSON'} onClick={() => passport.mutate({ petId: p.id, format: 'JSON' })}><FileJson /> JSON</Button></span></li>)}</ul>}
        </CardContent></Card>
        <Card><CardHeader><div><CardTitle>Your account data</CardTitle><CardDescription>Everything PetCare stores about you and your pets, in machine-readable JSON.</CardDescription></div></CardHeader><CardContent><Button variant="outline" onClick={() => account.mutate()} loading={account.isPending}><Download /> Export my data</Button></CardContent></Card>
      </div>
      <Card className="mt-4"><CardHeader><CardTitle>Your exports</CardTitle></CardHeader><CardContent>
        {list.isLoading ? <CardSkeleton /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <p className="text-sm text-muted-foreground">No exports yet.</p> : <ul className="divide-y text-sm">{list.data.map((e) => {
          const expired = e.expiresAt && new Date(e.expiresAt) < new Date();
          return <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{e.kind === 'ACCOUNT' ? 'Account data' : `${e.pet?.name ?? 'Pet'} passport`} <Badge tone="neutral">{e.format}</Badge><span className="block text-xs text-muted-foreground">{fmtDateTime(e.createdAt)}{e.error ? ` · ${e.error}` : ''}{e.expiresAt ? ` · link ${expired ? 'expired' : `valid until ${fmtDateTime(e.expiresAt)}`}` : ''}</span></span><span className="flex items-center gap-2"><StatusBadge status={e.status} />{e.status === 'READY' && !expired && <Button size="sm" variant="outline" onClick={() => download(e.id)}><Download /> Download</Button>}</span></li>;
        })}</ul>}
      </CardContent></Card>
    </>
  );
}

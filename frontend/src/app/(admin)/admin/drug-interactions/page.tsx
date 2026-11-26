'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pill, Upload } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Source { id: string; name: string; version: string; licenceReference: string; licensee: string; effectiveDate: string; isActive: boolean; _count: { interactions: number } }
interface Row { id: string; substanceA: string; substanceB: string; severity: string; species: string[]; summary: string; management: string | null; citation: string; reviewStatus: string; source: { name: string; version: string } }

/**
 * Licensed drug-interaction data. Import (catalog rights) and veterinary review (clinical reviewer, never the
 * importer) are separate steps; nothing is used for prescribing until approved. PetCare ships no data of its own.
 */
export default function DrugInteractionsAdmin() {
  const qc = useQueryClient();
  const { me } = useSession();
  const canReview = Boolean(me?.permissions?.includes('platform:clinical.review'));
  const canImport = Boolean(me?.permissions?.includes('platform:catalog.manage'));
  const sources = useQuery({ queryKey: ['admin', 'ddi', 'sources'], queryFn: () => api.get<Source[]>('/admin/drug-interactions/sources'), enabled: canImport });
  const pending = useQuery({ queryKey: ['admin', 'ddi', 'pending'], queryFn: () => api.get<Row[]>('/admin/drug-interactions', { query: { reviewStatus: 'PENDING_REVIEW' } }), enabled: canReview });
  const [json, setJson] = useState('');
  const [sig, setSig] = useState({ reviewerName: '', reviewerCredentials: '' });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin', 'ddi'] });
  const importer = useMutation({
    mutationFn: () => { let body: unknown; try { body = JSON.parse(json); } catch { throw new Error('The file is not valid JSON'); } return api.post<{ imported: number }>('/admin/drug-interactions/sources', body); },
    onSuccess: (r) => { toast.success(`${r.imported} entries imported, pending veterinary review`); setJson(''); refresh(); },
  });
  const review = useMutation({
    mutationFn: (v: { id: string; decision: 'APPROVED' | 'REJECTED' }) => api.post(`/admin/drug-interactions/${v.id}/review`, { decision: v.decision, ...sig }),
    onSuccess: refresh,
  });
  const signed = sig.reviewerName.trim().length >= 2 && sig.reviewerCredentials.trim().length >= 2;
  return (
    <>
      <PageHeader title="Drug interactions" description="Licensed veterinary interaction data, used at prescribing only after a veterinarian other than the importer approves each entry." />
      <InlineAlert tone="info" className="mb-4">PetCare contains no interaction data of its own and never generates any. Until a licensed source is imported and reviewed, prescribing shows “no interaction data loaded”.</InlineAlert>
      {canImport && (
        <Card className="mb-6 space-y-3 p-5">
          <h2 className="text-sm font-semibold">Sources</h2>
          {sources.isLoading ? <CardSkeleton rows={2} /> : sources.isError ? <ErrorState error={sources.error} onRetry={() => sources.refetch()} /> : !sources.data?.length ? <p className="text-sm text-muted-foreground">No source imported.</p> : (
            <ul className="divide-y text-sm">{sources.data.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2 py-2"><span className="font-medium">{s.name} {s.version}</span><span className="text-muted-foreground">Licence {s.licenceReference} · {s.licensee} · effective {fmtDate(s.effectiveDate)} · {s._count.interactions} entries</span><Badge tone={s.isActive ? 'primary' : 'outline'}>{s.isActive ? 'Active' : 'Inactive'}</Badge></li>)}</ul>
          )}
          <label className="block text-sm">Import from a licensed source (JSON: <code>{'{ source: {…}, interactions: [ … ] }'}</code>)<Textarea rows={5} value={json} onChange={(e) => setJson(e.target.value)} aria-label="Interaction data JSON" /></label>
          {importer.error && <InlineAlert tone="danger">{errorMessage(importer.error)}</InlineAlert>}
          <Button onClick={() => importer.mutate()} disabled={!json.trim() || importer.isPending}><Upload /> Import for review</Button>
        </Card>
      )}
      {canReview && (
        <Card className="space-y-3 p-5">
          <h2 className="text-sm font-semibold">Pending veterinary review</h2>
          <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">Your name<Input value={sig.reviewerName} onChange={(e) => setSig({ ...sig, reviewerName: e.target.value })} aria-label="Reviewer name" /></label><label className="text-xs">Credentials<Input value={sig.reviewerCredentials} onChange={(e) => setSig({ ...sig, reviewerCredentials: e.target.value })} aria-label="Reviewer credentials" placeholder="e.g. DVM" /></label></div>
          {pending.isLoading ? <CardSkeleton rows={3} /> : pending.isError ? <ErrorState error={pending.error} onRetry={() => pending.refetch()} /> : !pending.data?.length ? <EmptyState icon={Pill} title="Nothing to review" description="Imported entries appear here." /> : (
            <ul className="divide-y">{pending.data.map((r) => (
              <li key={r.id} className="space-y-1 py-3 text-sm" data-testid="ddi-pending">
                <p className="font-medium">{r.substanceA} + {r.substanceB} <Badge tone="neutral">{r.severity.toLowerCase()}</Badge>{r.species.length > 0 && <span className="ml-2 text-xs text-muted-foreground">{r.species.join(', ')}</span>}</p>
                <p>{r.summary}</p>{r.management && <p className="text-muted-foreground">{r.management}</p>}
                <p className="text-xs text-muted-foreground">{r.source.name} {r.source.version} · {r.citation}</p>
                <div className="flex gap-2 pt-1"><Button size="sm" disabled={!signed || review.isPending} onClick={() => review.mutate({ id: r.id, decision: 'APPROVED' })}>Approve</Button><Button size="sm" variant="outline" disabled={!signed || review.isPending} onClick={() => review.mutate({ id: r.id, decision: 'REJECTED' })}>Reject</Button></div>
              </li>
            ))}</ul>
          )}
        </Card>
      )}
    </>
  );
}

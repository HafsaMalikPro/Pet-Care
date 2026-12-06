'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Link2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/switch';
import { QueryBoundary } from '@/components/ui/states';
import { petKeys } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';

interface ShareLink { id: string; label: string | null; scope?: 'SUMMARY' | 'VACCINATIONS'; includeDocuments?: boolean; status: 'ACTIVE' | 'EXPIRED' | 'REVOKED'; expiresAt: string; createdAt: string; includeOwnerContact: boolean; accessCount: number; lastAccessedAt: string | null; accesses: { accessedAt: string; userAgent: string | null }[] }
const TONE = { ACTIVE: 'success', EXPIRED: 'neutral', REVOKED: 'danger' } as const;

/**
 * Share a read-only medical summary with a vet who does not use PetCare: an expiring, revocable link. The full
 * link is shown only once, right after it is created (PetCare stores only a fingerprint of it).
 */
export function VetShareLinks({ petId }: { petId: string }) {
  const qc = useQueryClient();
  const key = petKeys.sub(petId, 'share-links');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ShareLink[]>(`/pets/${petId}/share-links`) });
  const [label, setLabel] = useState('');
  const [days, setDays] = useState('7');
  const [contact, setContact] = useState(false);
  const [scope, setScope] = useState<'SUMMARY' | 'VACCINATIONS'>('SUMMARY');
  const [docs, setDocs] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const create = useMutation({
    mutationFn: () => api.post<{ path: string }>(`/pets/${petId}/share-links`, { label: label || undefined, expiresInDays: Number(days), includeOwnerContact: contact, scope, includeDocuments: scope === 'SUMMARY' && docs }),
    onSuccess: (r) => { setFresh(`${window.location.origin}${r.path}`); setLabel(''); qc.invalidateQueries({ queryKey: key }); },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api.post(`/share-links/${id}/revoke`), onSuccess: () => { qc.invalidateQueries({ queryKey: key }); toast.success('Link revoked'); } });
  const copy = async (url: string) => { await navigator.clipboard?.writeText(url); toast.success('Link copied'); };

  return (
    <Card data-testid="vet-share-links">
      {dialog}
      <CardHeader><div><CardTitle className="flex items-center gap-2"><Link2 className="h-4 w-4" aria-hidden />Share with any vet or boarding facility</CardTitle><CardDescription>For a clinic that is not on PetCare, or a kennel, groomer or daycare that needs vaccination proof: a read-only summary (profile, allergies, conditions, vaccinations, medications, visits and lab results) that expires. You see every time it is opened, and can revoke it at any time.</CardDescription></div></CardHeader>
      <CardContent className="space-y-4">
        <form className="grid gap-3 sm:grid-cols-[1fr_10rem]" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Field label="Who is it for? (optional)" htmlFor="share-label"><Input id="share-label" value={label} maxLength={120} placeholder="e.g. Dr Smith, Riverside Vets" onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label="Expires after" htmlFor="share-days"><Select id="share-days" value={days} onChange={(e) => setDays(e.target.value)}>{[['1', '1 day'], ['7', '7 days'], ['14', '14 days'], ['30', '30 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="What to share" htmlFor="share-scope" className="sm:col-span-2"><Select id="share-scope" value={scope} onChange={(e) => setScope(e.target.value as 'SUMMARY' | 'VACCINATIONS')}><option value="SUMMARY">Medical summary (for a vet)</option><option value="VACCINATIONS">Vaccination proof only (boarding, groomer, daycare)</option></Select></Field>
          {scope === 'SUMMARY' && <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={docs} onCheckedChange={(c) => setDocs(c === true)} aria-label="Include documents and images" /> Include documents and images (X-rays, lab reports, certificates). Each opening is logged.</label>}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={contact} onCheckedChange={(c) => setContact(c === true)} /> Include my name, email, phone and emergency contacts</label>
          <div className="sm:col-span-2"><Button type="submit" loading={create.isPending}>Create link</Button></div>
        </form>
        {fresh && (
          <div className="rounded-md border border-primary/30 bg-primary-soft/40 p-3 text-sm" role="status" data-testid="fresh-share-link">
            <p className="mb-2 font-medium">Copy this link now. For your security it is not shown again.</p>
            <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-surface px-2 py-1 text-xs">{fresh}</code><Button size="sm" variant="outline" onClick={() => copy(fresh)}><Copy /> Copy</Button><a className="inline-flex items-center gap-1 text-xs text-primary hover:underline" href={fresh} target="_blank" rel="noreferrer noopener"><ExternalLink className="h-3 w-3" />Preview</a></div>
          </div>
        )}
        <QueryBoundary query={q}>
          {!q.data?.length ? <p className="text-sm text-muted-foreground">No links yet.</p> : (
            <ul className="divide-y text-sm" aria-label="Share links">
              {q.data.map((l) => (
                <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">{l.label ?? 'Unnamed link'} {l.scope === 'VACCINATIONS' && <Badge tone="info">Vaccinations only</Badge>}{l.includeDocuments && <Badge tone="info">With documents</Badge>} <Badge tone={TONE[l.status]}>{l.status === 'ACTIVE' ? 'Active' : l.status === 'EXPIRED' ? 'Expired' : 'Revoked'}</Badge></p>
                    <p className="text-xs text-muted-foreground">Created {fmtDate(l.createdAt)} · {l.status === 'ACTIVE' ? `expires ${fmtDate(l.expiresAt)}` : `ended`} · {l.includeOwnerContact ? 'with contact details' : 'no contact details'}</p>
                    <p className="text-xs text-muted-foreground">{l.accessCount ? `Opened ${l.accessCount} time${l.accessCount > 1 ? 's' : ''}, last ${fmtDateTime(l.lastAccessedAt)}` : 'Not opened yet'}</p>
                  </div>
                  {l.status === 'ACTIVE' && <Button size="sm" variant="outline" onClick={() => ask({ title: 'Revoke this link?', description: 'Anyone with the link loses access immediately.', confirmLabel: 'Revoke', run: () => revoke.mutateAsync(l.id) })}>Revoke</Button>}
                </li>
              ))}
            </ul>
          )}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
}

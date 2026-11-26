'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { MedicalDocument } from '@/types/domain';

export interface Suggestion { id: string; kind: string; status: 'PENDING' | 'CONFIRMED' | 'REJECTED'; data: Record<string, unknown>; sourceExcerpt: string | null; issues: string[] }
export interface RecordImport { id: string; status: 'QUEUED' | 'PROCESSING' | 'READY_FOR_REVIEW' | 'FAILED'; error: string | null; documentTitle: string | null; createdAt: string; suggestions: Suggestion[] }
const IMPORTABLE = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const KIND: Record<string, string> = { VACCINATION: 'Vaccination', MEDICATION: 'Medication (history)', ALLERGY: 'Allergy', CONDITION: 'Condition', WEIGHT: 'Weight', LAB_RESULT: 'Lab result', VISIT_NOTE: 'Visit note' };
/** Editable fields per kind, in the shape of manual entry. Dates are edited as YYYY-MM-DD. */
const FIELDS: Record<string, [string, string, 'text' | 'date' | 'number'][]> = {
  VACCINATION: [['vaccineName', 'Vaccine', 'text'], ['administeredAt', 'Given on', 'date'], ['nextDueAt', 'Next due', 'date']],
  MEDICATION: [['title', 'Medication', 'text'], ['summary', 'As written', 'text'], ['occurredAt', 'Date', 'date']],
  ALLERGY: [['allergen', 'Allergen', 'text'], ['reaction', 'Reaction', 'text']],
  CONDITION: [['name', 'Condition', 'text'], ['diagnosedAt', 'Diagnosed on', 'date']],
  WEIGHT: [['weightKg', 'Weight (kg)', 'number'], ['measuredAt', 'Measured on', 'date']],
  LAB_RESULT: [['laboratory', 'Laboratory', 'text'], ['resultDate', 'Result date', 'date']],
  VISIT_NOTE: [['title', 'Title', 'text'], ['summary', 'Summary', 'text'], ['occurredAt', 'Date', 'date']],
};
const toDay = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '');
const fromDay = (v: string) => (v ? `${v}T12:00:00.000Z` : undefined);

function SuggestionCard({ s, onChanged }: { s: Suggestion; onChanged: () => void }) {
  const [draft, setDraft] = useState<Record<string, unknown>>(s.data);
  const dirty = JSON.stringify(draft) !== JSON.stringify(s.data);
  const save = useMutation({ mutationFn: () => api.patch(`/import-suggestions/${s.id}`, { data: draft }), onSuccess: onChanged });
  const confirm = useMutation({ mutationFn: async () => { if (dirty) await api.patch(`/import-suggestions/${s.id}`, { data: draft }); return api.post(`/import-suggestions/${s.id}/confirm`, {}); }, onSuccess: () => { toast.success('Added to the records as owner-entered'); onChanged(); } });
  const reject = useMutation({ mutationFn: () => api.post(`/import-suggestions/${s.id}/reject`, {}), onSuccess: onChanged });
  const values = Array.isArray(s.data.values) ? (s.data.values as { analyte: string; value: string; unit?: string; referenceLow?: number; referenceHigh?: number }[]) : [];
  return (
    <li className="space-y-2 px-5 py-4" data-testid="import-suggestion" data-kind={s.kind} data-status={s.status}>
      <div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium">{KIND[s.kind] ?? s.kind}</p>
        <Badge tone={s.status === 'CONFIRMED' ? 'primary' : s.status === 'REJECTED' ? 'outline' : 'neutral'}>{s.status === 'PENDING' ? 'Needs your review' : s.status === 'CONFIRMED' ? 'Added' : 'Rejected'}</Badge></div>
      {s.sourceExcerpt && <blockquote className="border-l-2 pl-3 text-xs text-muted-foreground">“{s.sourceExcerpt}”</blockquote>}
      {s.status === 'PENDING' ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {(FIELDS[s.kind] ?? []).map(([k, label, type]) => (
              <label key={k} className="text-xs">{label}{s.issues.includes(k) && <span className="text-danger"> · required or invalid</span>}
                <Input type={type} value={type === 'date' ? toDay(draft[k]) : String(draft[k] ?? '')} aria-label={label} step={type === 'number' ? 'any' : undefined}
                  onChange={(e) => setDraft((d) => ({ ...d, [k]: type === 'date' ? fromDay(e.target.value) : type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value || undefined }))} /></label>
            ))}
            {s.kind === 'ALLERGY' && <label className="text-xs">Severity<Select value={String(draft.severity ?? '')} onChange={(e) => setDraft((d) => ({ ...d, severity: e.target.value || undefined }))} aria-label="Severity"><option value="">Not stated</option>{['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN'].map((v) => <option key={v} value={v}>{v.toLowerCase()}</option>)}</Select></label>}
          </div>
          {values.length > 0 && <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Test</th><th>Value</th><th>Reference</th></tr></thead><tbody>{values.map((v, i) => <tr key={i}><td>{v.analyte}</td><td>{v.value} {v.unit ?? ''}</td><td>{v.referenceLow ?? '–'} – {v.referenceHigh ?? '–'}</td></tr>)}</tbody></table>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => confirm.mutate()} disabled={confirm.isPending || (!dirty && s.issues.length > 0)}><Check /> Confirm and add</Button>
            {dirty && <Button size="sm" variant="outline" onClick={() => save.mutate()} disabled={save.isPending}>Save changes</Button>}
            <Button size="sm" variant="ghost" onClick={() => reject.mutate()} disabled={reject.isPending}><X /> Reject</Button>
          </div>
        </>
      ) : null}
    </li>
  );
}

/**
 * AI-assisted import of a historical document. Everything found stays pending until the owner checks it against the
 * excerpt and confirms it; confirmed items are added as owner-entered, unverified records.
 */
export function RecordImportPanel({ petId, isOwner }: { petId: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const key = ['pets', petId, 'imports'];
  const docs = useQuery({ queryKey: ['pets', petId, 'documents'], queryFn: () => api.get<MedicalDocument[]>(`/pets/${petId}/documents`) });
  const imports = useQuery({ queryKey: key, queryFn: () => api.get<RecordImport[]>(`/pets/${petId}/imports`), refetchInterval: (q) => (q.state.data?.some((i) => i.status === 'QUEUED' || i.status === 'PROCESSING') ? 3000 : false) });
  const [docId, setDocId] = useState('');
  const importable = (docs.data ?? []).filter((d) => d.status === 'AVAILABLE' && IMPORTABLE.includes(d.versions[0]?.mimeType ?? ''));
  const start = useMutation({
    mutationFn: () => api.post<RecordImport>(`/pets/${petId}/imports`, { documentId: docId }),
    onSuccess: () => { setDocId(''); void qc.invalidateQueries({ queryKey: key }); },
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ['pets', petId] }); };
  return (
    <div className="space-y-4">
      <InlineAlert tone="info">AI reads the document and suggests entries with the exact words it found them in. <strong>Nothing is added until you confirm it.</strong> Check each item against the original; confirmed items are saved as owner-entered, not clinic-verified. AI does not diagnose or suggest doses.</InlineAlert>
      {isOwner && (
        <Card className="flex flex-wrap items-end gap-2 p-4">
          <label className="min-w-[14rem] flex-1 text-sm">Document to read<Select value={docId} onChange={(e) => setDocId(e.target.value)} aria-label="Document to import"><option value="">Choose a PDF or photo…</option>{importable.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select></label>
          <Button onClick={() => start.mutate()} disabled={!docId || start.isPending}><Sparkles /> Find entries</Button>
        </Card>
      )}
      {imports.isLoading ? <CardSkeleton rows={3} /> : imports.isError ? <ErrorState error={imports.error} onRetry={() => imports.refetch()} /> : !imports.data?.length ? (
        <EmptyState icon={Sparkles} title="No imports yet" description="Upload an old record in Documents, then choose it here." />
      ) : imports.data.map((imp) => (
        <Card key={imp.id} data-testid="record-import" data-status={imp.status}>
          <div className="border-b px-5 py-3"><p className="text-sm font-medium">{imp.documentTitle ?? 'Document'}</p><p className="text-xs text-muted-foreground">{fmtDateTime(imp.createdAt)} · {imp.status === 'READY_FOR_REVIEW' ? `${imp.suggestions.filter((s) => s.status === 'PENDING').length} to review` : imp.status === 'FAILED' ? `Failed: ${imp.error ?? ''}` : 'Reading the document…'}</p></div>
          {imp.status === 'READY_FOR_REVIEW' && !imp.suggestions.length && <p className="px-5 py-4 text-sm text-muted-foreground">No entries were found in this document.</p>}
          <ul className="divide-y">{imp.suggestions.map((s) => (isOwner || s.status !== 'PENDING' ? <SuggestionCard key={`${s.id}-${s.status}`} s={s} onChanged={refresh} /> : null))}</ul>
        </Card>
      ))}
    </div>
  );
}

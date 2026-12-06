'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Paperclip, Plus, Trash2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { openDocument } from '@/components/forms/file-upload';
import { LabValuesTable } from '@/components/medical/lab-values';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { buildLabComparison, chartableRows, seriesFor } from '@/lib/lab-compare';
import { LabTrend } from '@/components/charts/line-chart';
import { fmtDate } from '@/lib/format';
import type { LabResult } from '@/types/ops';

type Row = { analyte: string; value: string; unit: string; referenceLow: string; referenceHigh: string };

function AddExternal({ petId, onClose }: { petId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [meta, setMeta] = useState({ resultDate: new Date().toISOString().slice(0, 10), laboratory: '', summary: '' });
  const [rows, setRows] = useState<Row[]>([{ analyte: '', value: '', unit: '', referenceLow: '', referenceHigh: '' }]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const upd = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-2xl" title="Add results from another laboratory" description="Saved as owner-entered. Upload the original report in Medical records → Documents.">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        const values = rows.filter((r) => r.analyte && r.value).map((r) => ({ analyte: r.analyte, value: r.value, unit: r.unit || undefined, referenceLow: r.referenceLow ? Number(r.referenceLow) : undefined, referenceHigh: r.referenceHigh ? Number(r.referenceHigh) : undefined, referenceSource: meta.laboratory || undefined }));
        if (!values.length) return setErr('Add at least one test value');
        setBusy(true);
        try { await api.post(`/pets/${petId}/lab-results`, { ...meta, resultDate: new Date(`${meta.resultDate}T12:00:00`).toISOString(), laboratory: meta.laboratory || undefined, summary: meta.summary || undefined, values }); qc.invalidateQueries({ queryKey: petKeys.sub(petId, 'lab') }); toast.success('Results saved'); onClose(); } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); }
      }}>
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Date" htmlFor="lx-date"><Input id="lx-date" type="date" value={meta.resultDate} onChange={(e) => setMeta({ ...meta, resultDate: e.target.value })} /></Field><Field label="Laboratory" htmlFor="lx-lab"><Input id="lx-lab" value={meta.laboratory} onChange={(e) => setMeta({ ...meta, laboratory: e.target.value })} /></Field></div>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
            <Input placeholder="Test" aria-label="Test" value={r.analyte} onChange={(e) => upd(i, { analyte: e.target.value })} />
            <Input placeholder="Value" aria-label="Value" value={r.value} onChange={(e) => upd(i, { value: e.target.value })} />
            <Input placeholder="Unit" aria-label="Unit" value={r.unit} onChange={(e) => upd(i, { unit: e.target.value })} />
            <Input placeholder="Ref low" aria-label="Reference low" type="number" step="any" value={r.referenceLow} onChange={(e) => upd(i, { referenceLow: e.target.value })} />
            <Input placeholder="Ref high" aria-label="Reference high" type="number" step="any" value={r.referenceHigh} onChange={(e) => upd(i, { referenceHigh: e.target.value })} />
            <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setRows((x) => [...x, { analyte: '', value: '', unit: '', referenceLow: '', referenceHigh: '' }])}><Plus /> Row</Button>
        <Field label="Notes" htmlFor="lx-sum"><Textarea id="lx-sum" value={meta.summary} onChange={(e) => setMeta({ ...meta, summary: e.target.value })} /></Field>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save results</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

function LabComparison({ results }: { results: LabResult[] }) {
  const c = buildLabComparison(results);
  const charts = chartableRows(c);
  const [picked, setPicked] = useState<string | null>(null);
  if (c.dates.length < 2 || !c.rows.length) return null;
  const row = charts.find((r) => r.analyte === picked) ?? charts[0];
  const arrow = { UP: '↑', DOWN: '↓', SAME: '→' } as const;
  return (
    <Card data-testid="lab-comparison">
      <CardHeader><div><CardTitle>Compare across visits</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Oldest to newest. Values outside the reference range are highlighted; the arrow compares the last two visits. Ask your veterinarian what a change means.</p></div></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3 font-medium">Test</th>{c.dates.map((d) => <th key={d.id} className="py-1 pr-3 font-medium">{fmtDate(d.date)}</th>)}<th className="py-1 font-medium">Trend</th></tr></thead>
          <tbody>{c.rows.map((row) => (
            <tr key={row.analyte} className="border-t">
              <td className="py-1.5 pr-3"><p className="font-medium">{row.analyte}</p><p className="text-[11px] text-muted-foreground">{row.unit ?? ''}{row.referenceLow != null || row.referenceHigh != null ? ` · ref ${row.referenceLow ?? ''}–${row.referenceHigh ?? ''}` : ''}</p></td>
              {row.cells.map((cell, i) => <td key={i} className={cn('py-1.5 pr-3', cell?.flag && 'font-semibold text-danger')}>{cell ? `${cell.value}${cell.flag ? (cell.flag === 'HIGH' ? ' (high)' : ' (low)') : ''}` : '—'}</td>)}
              <td className="py-1.5" aria-label={row.trend ? `Trend ${row.trend.toLowerCase()}` : 'No trend'}>{row.trend ? arrow[row.trend] : ''}</td>
            </tr>
          ))}</tbody>
        </table>
        {row && (
          <div className="mt-4 space-y-2">
            <label className="flex items-center gap-2 text-sm">Chart <select className="rounded-md border bg-surface px-2 py-1 text-sm" aria-label="Test to chart" value={row.analyte} onChange={(e) => setPicked(e.target.value)}>{charts.map((r) => <option key={r.analyte} value={r.analyte}>{r.analyte}</option>)}</select></label>
            <LabTrend data={seriesFor(c, row, (d) => fmtDate(d, 'd MMM yy'))} unit={row.unit} low={row.referenceLow} high={row.referenceHigh} label={row.analyte} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Inner() {
  const scope = usePetScope();
  const { petId, pet } = scope;
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: petKeys.sub(petId ?? '', 'lab'), queryFn: () => api.get<{ results: LabResult[]; pending: { id: string; status: string; requestedAt: string; items: { testName: string }[]; clinic: { name: string } }[] }>(`/pets/${petId}/lab-results`), enabled: Boolean(petId) });
  return (
    <>
      <PageHeader title="Laboratory results" description="Results appear after your veterinarian has reviewed them. Every version is kept." actions={petId && pet?.isOwner !== false && <Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add external results</Button>} />
      <PetScopeBar scope={scope} />
      {petId && (q.isLoading ? <CardSkeleton rows={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-4">
          {q.data!.pending.length > 0 && <Card><CardHeader><CardTitle>In progress</CardTitle></CardHeader><CardContent><ul className="space-y-1.5 text-sm">{q.data!.pending.map((p) => <li key={p.id} className="flex items-center justify-between gap-2"><span>{p.items.map((i) => i.testName).join(', ')} · {p.clinic.name} · ordered {fmtDate(p.requestedAt)}</span><StatusBadge status={p.status} /></li>)}</ul></CardContent></Card>}
          <LabComparison results={q.data!.results} />
          {!q.data!.results.length ? <EmptyState icon={FlaskConical} title="No lab results yet" /> : q.data!.results.map((r) => (
            <Card key={r.id}><CardHeader><div><CardTitle>{r.order?.items.map((i) => i.testName).join(', ') ?? r.laboratory ?? 'Laboratory results'}</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">{fmtDate(r.resultDate)}{r.laboratory ? ` · ${r.laboratory}` : ''}{r.order ? ` · ordered by ${r.order.doctor.displayName}, ${r.order.clinic.name}` : ''}</p></div>
              <div className="flex gap-1.5">{r.source === 'OWNER' ? <Badge>Owner-entered</Badge> : <Badge tone="primary">Clinic-verified</Badge>}{r.version > 1 && <Badge tone="outline">Version {r.version}</Badge>}</div></CardHeader>
              <CardContent className="space-y-3">
                <LabValuesTable values={r.values} />
                {r.vetComments && <div className="rounded-md bg-primary-soft/50 p-3 text-sm"><p className="text-xs font-semibold text-primary">Veterinarian’s comments</p><p>{r.vetComments}</p></div>}
                {r.summary && <p className="text-sm text-muted-foreground">{r.summary}</p>}
                {r.attachments.length > 0 && <div className="flex flex-wrap gap-2">{r.attachments.map((a) => <button key={a.document.id} onClick={() => openDocument(a.document.id)} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs hover:bg-secondary cursor-pointer"><Paperclip className="h-3 w-3" />{a.document.title}</button>)}</div>}
              </CardContent></Card>
          ))}
        </div>
      ))}
      {adding && petId && <AddExternal petId={petId} onClose={() => setAdding(false)} />}
    </>
  );
}
export default function LaboratoryPage() {
  return <Suspense><Inner /></Suspense>;
}

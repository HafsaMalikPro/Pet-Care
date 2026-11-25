'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PatientPicker, type PatientRow } from '@/components/clinic/new-appointment';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, errorMessage } from '@/lib/api';
import { money } from '@/lib/format';

export interface Line { type: string; description: string; quantity: number; unitPrice: number; discountAmount: number; taxRatePercent: number; inventoryItemId?: string }
const blank = (): Line => ({ type: 'CONSULTATION', description: '', quantity: 1, unitPrice: 0, discountAmount: 0, taxRatePercent: 0 });

/** Invoice line editor with a live total that matches the server’s minor-unit arithmetic. */
export function InvoiceEditor({ initial, onClose, onSaved }: { initial?: { invoiceId?: string; petId?: string; petName?: string; appointmentId?: string; consultationId?: string | null; items: Line[]; notes?: string; warning?: string | null }; onClose: () => void; onSaved: (id: string) => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [patient, setPatient] = useState<PatientRow | null>(initial?.petId ? ({ id: initial.petId, name: initial.petName ?? 'Patient', species: { name: '', code: '' }, owner: { name: null, email: '', phone: null }, allergies: [], lastVisit: null, isDemo: false }) : null);
  const [lines, setLines] = useState<Line[]>(initial?.items.length ? initial.items : [blank()]);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const upd = (i: number, p: Partial<Line>) => setLines((x) => x.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const c = (n: number) => Math.round(n * 100);
  const totals = lines.reduce((t, l) => { const gross = Math.round(c(l.unitPrice) * l.quantity); const disc = Math.min(c(l.discountAmount), gross); const tax = Math.round(((gross - disc) * l.taxRatePercent) / 100); return { sub: t.sub + gross, disc: t.disc + disc, tax: t.tax + tax }; }, { sub: 0, disc: 0, tax: 0 });
  const save = useMutation({
    mutationFn: () => {
      const body = { items: lines.filter((l) => l.description.trim()), notes: notes || undefined };
      return initial?.invoiceId ? api.patch<{ id: string }>(`/clinic/invoices/${initial.invoiceId}`, body, { clinic: true }) : api.post<{ id: string }>('/clinic/invoices', { ...body, petId: patient!.id, appointmentId: initial?.appointmentId, consultationId: initial?.consultationId ?? undefined }, { clinic: true });
    },
    meta: { silent: true },
    onSuccess: (inv) => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Invoice saved as draft'); onSaved(inv.id); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-3xl" title={initial?.invoiceId ? 'Edit draft invoice' : 'New invoice'} description={`Currency: ${clinic.currency}`}>
      <div className="space-y-3">
        {save.error && <InlineAlert tone="danger">{errorMessage(save.error)}</InlineAlert>}
        {initial?.warning && <InlineAlert tone="warning">{initial.warning}</InlineAlert>}
        {!initial?.petId && !initial?.invoiceId && <PatientPicker value={patient} onChange={setPatient} />}
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 gap-1.5 sm:grid-cols-[1fr_2fr_0.6fr_0.9fr_0.9fr_0.6fr_auto]">
              <Select aria-label="Type" value={l.type} onChange={(e) => upd(i, { type: e.target.value })}>{[['CONSULTATION', 'Consultation'], ['PROCEDURE', 'Procedure'], ['MEDICATION', 'Medication'], ['LABORATORY', 'Laboratory'], ['OTHER', 'Other']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
              <Input aria-label="Description" placeholder="Description" value={l.description} onChange={(e) => upd(i, { description: e.target.value })} />
              <Input aria-label="Quantity" type="number" min={0.01} step="0.01" value={l.quantity} onChange={(e) => upd(i, { quantity: Number(e.target.value) })} />
              <Input aria-label="Unit price" type="number" min={0} step="0.01" value={l.unitPrice} onChange={(e) => upd(i, { unitPrice: Number(e.target.value) })} />
              <Input aria-label="Discount" type="number" min={0} step="0.01" value={l.discountAmount} onChange={(e) => upd(i, { discountAmount: Number(e.target.value) })} />
              <Input aria-label="Tax %" type="number" min={0} max={100} step="0.01" value={l.taxRatePercent} onChange={(e) => upd(i, { taxRatePercent: Number(e.target.value) })} />
              <Button size="icon" variant="ghost" aria-label="Remove line" onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground">Columns: type · description · qty · unit price · discount · tax %</p>
          <Button size="sm" variant="outline" onClick={() => setLines((x) => [...x, blank()])}><Plus /> Line</Button>
        </div>
        <dl className="ml-auto grid w-60 grid-cols-2 gap-1 text-sm"><dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{money(totals.sub / 100, clinic.currency)}</dd><dt className="text-muted-foreground">Discounts</dt><dd className="text-right">−{money(totals.disc / 100, clinic.currency)}</dd><dt className="text-muted-foreground">Tax</dt><dd className="text-right">{money(totals.tax / 100, clinic.currency)}</dd><dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{money((totals.sub - totals.disc + totals.tax) / 100, clinic.currency)}</dd></dl>
        <Field label="Notes" htmlFor="inv-notes"><Textarea id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!patient && !initial?.invoiceId} loading={save.isPending} onClick={() => save.mutate()}>Save draft</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

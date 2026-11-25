'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackageSearch } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { RxRow } from '@/types/ops';

interface Order { id: string; status: string; quantity: number; createdAt: string; dispensedAt: string | null; prescription: { pet: { name: string }; items: { id: string; medicationName: string }[] }; prescriptionItemId: string | null; inventoryItem: { name: string; unit: string; quantityOnHand: number } | null }

export default function PharmacyPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const rx = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'prescriptions', 'ACTIVE', 'pharmacy'), queryFn: () => api.list<RxRow>('/clinic/prescriptions', { clinic: true, query: { status: 'ACTIVE', pageSize: 50 } }) });
  const orders = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'pharmacy-orders'), queryFn: () => api.list<Order>('/clinic/pharmacy/orders', { clinic: true, query: { pageSize: 30 } }) });
  const stock = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'inventory', 'meds'), queryFn: () => api.list<{ id: string; name: string; unit: string; quantityOnHand: number }>('/clinic/inventory', { clinic: true, query: { category: 'MEDICATION', pageSize: 100 } }), retry: false });
  const [sel, setSel] = useState<{ rx: RxRow; itemId: string } | null>(null);
  const [form, setForm] = useState({ inventoryItemId: '', quantity: 1 });
  const inv = () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) });
  const create = useMutation({
    mutationFn: async () => { const o = await api.post<{ id: string }>('/clinic/pharmacy/orders', { prescriptionId: sel!.rx.id, prescriptionItemId: sel!.itemId, inventoryItemId: form.inventoryItemId || undefined, quantity: form.quantity }, { clinic: true }); return api.post(`/clinic/pharmacy/orders/${o.id}/dispense`, {}, { clinic: true }); },
    meta: { silent: true },
    onSuccess: () => { inv(); setSel(null); toast.success('Dispensed; stock updated'); },
  });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/clinic/pharmacy/orders/${id}/cancel`, {}, { clinic: true }), onSuccess: inv });
  return (
    <>
      <PageHeader title="Pharmacy" description="Dispense against active prescriptions. Refill limits are set by the prescriber and enforced." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Active prescriptions</CardTitle></CardHeader><CardContent>
          {rx.isLoading ? <CardSkeleton /> : rx.isError ? <ErrorState error={rx.error} /> : !rx.data?.data.length ? <EmptyState icon={PackageSearch} title="Nothing to dispense" /> : (
            <ul className="divide-y text-sm">{rx.data.data.flatMap((r) => r.items.map((i) => {
              const fills = r.pharmacyOrders.filter((o) => o.prescriptionItemId === i.id && o.status === 'DISPENSED').length;
              return <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><div><p className="font-medium">{r.pet.name}: {i.medicationName} {i.strength}</p><p className="text-xs text-muted-foreground">{i.dosage}, {i.frequency}{i.quantity ? ` · qty ${i.quantity}` : ''} · {r.doctor?.displayName} · {fmtDate(r.issuedAt)} · fills {fills} (refills {i.refillsUsed}/{i.refillsAllowed})</p></div><Button size="sm" variant="outline" onClick={() => { setSel({ rx: r, itemId: i.id }); setForm({ inventoryItemId: '', quantity: 1 }); }}>{fills ? 'Refill' : 'Dispense'}</Button></li>;
            }))}</ul>
          )}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Recent dispensing</CardTitle></CardHeader><CardContent>
          {orders.isLoading ? <CardSkeleton /> : orders.isError ? <ErrorState error={orders.error} onRetry={() => orders.refetch()} /> : !orders.data?.data.length ? <p className="text-sm text-muted-foreground">No dispensing recorded.</p> : <ul className="divide-y text-sm">{orders.data.data.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 py-2"><span>{o.prescription.pet.name}: {o.prescription.items.find((i) => i.id === o.prescriptionItemId)?.medicationName} × {o.quantity}{o.inventoryItem ? ` (${o.inventoryItem.name})` : ''}<span className="block text-xs text-muted-foreground">{fmtDateTime(o.dispensedAt ?? o.createdAt)}</span></span><span className="flex items-center gap-2"><StatusBadge status={o.status} />{o.status === 'PENDING' && <Button size="sm" variant="ghost" onClick={() => cancel.mutate(o.id)}>Cancel</Button>}</span></li>)}</ul>}
        </CardContent></Card>
      </div>
      {sel && <Dialog open onOpenChange={(o) => !o && setSel(null)}><DialogContent title="Dispense medication">
        {create.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(create.error)}</InlineAlert>}
        <div className="space-y-3">
          <Field label="From stock item" htmlFor="ph-item" hint={stock.isError ? 'Inventory tracking is not enabled for your clinic; dispensing is recorded without stock movement.' : 'Stock is taken from the earliest-expiring batch first.'}><Select id="ph-item" value={form.inventoryItemId} onChange={(e) => setForm({ ...form, inventoryItemId: e.target.value })}><option value="">Not tracked in inventory</option>{stock.data?.data.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.quantityOnHand} {s.unit} in stock)</option>)}</Select></Field>
          <Field label="Quantity" htmlFor="ph-qty"><Input id="ph-qty" type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setSel(null)}>Cancel</Button><Button loading={create.isPending} onClick={() => create.mutate()}>Dispense</Button></DialogFooter>
      </DialogContent></Dialog>}
    </>
  );
}

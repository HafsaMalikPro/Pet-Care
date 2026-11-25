'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, ApiError } from '@/lib/api';
import { fmtDateTime, fmtDay, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Item { id: string; sku: string; name: string; category: string; unit: string; reorderLevel: number; quantityOnHand: number; unitCost: number | null; unitPrice: number | null; isActive: boolean; lowStock: boolean; expiringSoon: number; expired: number; batches: { id: string; lotNumber: string; expiryDate: string | null; quantity: number }[] }
const CATS: [string, string][] = ['MEDICATION', 'VACCINE', 'SUPPLY', 'FOOD', 'OTHER'].map((c) => [c, titleCase(c)]);

export default function InventoryPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [f, setF] = useState({ q: '', category: '', lowStock: false });
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ kind: 'new' | 'edit' | 'receive' | 'adjust' | 'ledger'; item?: Item } | null>(null);
  const key = clinicKeys.sub(clinic.clinicId, 'inventory', JSON.stringify(f), page);
  const q = useQuery({ queryKey: key, queryFn: () => api.list<Item>('/clinic/inventory', { clinic: true, query: { q: f.q || undefined, category: f.category || undefined, lowStock: f.lowStock || undefined, page, pageSize: 25 } }) });
  const ledger = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'movements', dialog?.item?.id), queryFn: () => api.get<{ id: string; type: string; quantity: number; reason: string | null; referenceType: string | null; createdAt: string; batch: { lotNumber: string } | null }[]>(`/clinic/inventory/${dialog!.item!.id}/movements`, { clinic: true }), enabled: dialog?.kind === 'ledger' });
  const inv = () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) });
  const it = dialog?.item;
  if (q.error instanceof ApiError && q.error.code === 'PLAN_FEATURE_UNAVAILABLE') return <><PageHeader title="Inventory" /><InlineAlert title="Inventory is part of Clinic Professional">Upgrade in Clinic settings to track stock, batches and dispensing.</InlineAlert></>;
  return (
    <>
      <PageHeader title="Inventory" description="Stock levels, batches and expiry, with a full movement ledger." actions={<Button onClick={() => setDialog({ kind: 'new' })}><Plus /> Item</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2"><Input className="max-w-xs" placeholder="Name or SKU" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} aria-label="Search" /><Select className="w-44" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Category"><option value="">All categories</option>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select><label className="flex items-center gap-2 text-sm"><Checkbox checked={f.lowStock} onCheckedChange={(c) => setF({ ...f, lowStock: c === true })} /> Low stock only</label></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Warehouse} title="No items" /> : (
        <Card><Table><THead><TR><TH>Item</TH><TH>Category</TH><TH className="text-right">On hand</TH><TH>Alerts</TH><TH className="text-right">Price</TH><TH /></TR></THead><TBody>
          {q.data.data.map((i) => <TR key={i.id} className={i.isActive ? '' : 'opacity-50'}><TD className="font-medium">{i.name}<span className="block font-mono text-xs text-muted-foreground">{i.sku}</span></TD><TD>{titleCase(i.category)}</TD><TD className="text-right">{i.quantityOnHand} {i.unit}</TD>
            <TD className="space-x-1">{i.lowStock && <Badge tone="danger">Reorder (≤{i.reorderLevel})</Badge>}{i.expiringSoon > 0 && <Badge tone="warning">{i.expiringSoon} expiring</Badge>}{i.expired > 0 && <Badge tone="danger">{i.expired} expired</Badge>}</TD>
            <TD className="text-right">{i.unitPrice != null ? money(i.unitPrice, clinic.currency) : '—'}</TD>
            <TD className="whitespace-nowrap text-right"><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'edit', item: i })}>Edit</Button><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'receive', item: i })}>Receive</Button><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'adjust', item: i })}>Adjust</Button><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'ledger', item: i })}>History</Button></TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      <QuickFormDialog open={dialog?.kind === 'new'} onOpenChange={(o) => !o && setDialog(null)} title="New inventory item" fields={[{ name: 'name', label: 'Name', required: true }, { name: 'sku', label: 'SKU', required: true }, { name: 'category', label: 'Category', type: 'select', required: true, defaultValue: 'MEDICATION', options: CATS }, { name: 'unit', label: 'Unit', required: true, defaultValue: 'unit' }, { name: 'reorderLevel', label: 'Reorder level', type: 'number', defaultValue: '5' }, { name: 'unitCost', label: 'Unit cost', type: 'number', step: '0.01' }, { name: 'unitPrice', label: 'Selling price', type: 'number', step: '0.01' }]}
        onSubmit={async (v) => { await api.post('/clinic/inventory', { name: v.name, sku: v.sku, category: v.category, unit: v.unit, reorderLevel: v.reorderLevel ? Number(v.reorderLevel) : 0, unitCost: v.unitCost ? Number(v.unitCost) : undefined, unitPrice: v.unitPrice ? Number(v.unitPrice) : undefined }, { clinic: true }); inv(); toast.success('Item created'); }} />
      <QuickFormDialog key={`e-${it?.id}`} open={dialog?.kind === 'edit'} onOpenChange={(o) => !o && setDialog(null)} title={`Edit item: ${it?.name}`} description="Stock quantities change only through receipts and adjustments, so the ledger stays complete." fields={[{ name: 'name', label: 'Name', required: true, defaultValue: it?.name }, { name: 'sku', label: 'SKU', required: true, defaultValue: it?.sku }, { name: 'category', label: 'Category', type: 'select', required: true, defaultValue: it?.category, options: CATS }, { name: 'unit', label: 'Unit', required: true, defaultValue: it?.unit }, { name: 'reorderLevel', label: 'Reorder level', type: 'number', defaultValue: String(it?.reorderLevel ?? 0) }, { name: 'unitCost', label: 'Unit cost', type: 'number', step: '0.01', defaultValue: it?.unitCost != null ? String(it.unitCost) : '' }, { name: 'unitPrice', label: 'Selling price', type: 'number', step: '0.01', defaultValue: it?.unitPrice != null ? String(it.unitPrice) : '' }, { name: 'isActive', label: 'Status', type: 'select', defaultValue: it?.isActive === false ? 'false' : 'true', options: [['true', 'Active'], ['false', 'Inactive']] }]}
        onSubmit={async (v) => { await api.patch(`/clinic/inventory/${it!.id}`, { name: v.name, sku: v.sku, category: v.category, unit: v.unit, reorderLevel: v.reorderLevel ? Number(v.reorderLevel) : 0, unitCost: v.unitCost ? Number(v.unitCost) : undefined, unitPrice: v.unitPrice ? Number(v.unitPrice) : undefined, isActive: v.isActive === 'true' }, { clinic: true }); inv(); toast.success('Item updated'); }} />
      <QuickFormDialog key={`r-${it?.id}`} open={dialog?.kind === 'receive'} onOpenChange={(o) => !o && setDialog(null)} title={`Receive stock: ${it?.name}`} fields={[{ name: 'lotNumber', label: 'Lot / batch number', required: true }, { name: 'quantity', label: 'Quantity', type: 'number', required: true }, { name: 'expiryDate', label: 'Expiry date', type: 'date' }, { name: 'unitCost', label: 'Unit cost', type: 'number', step: '0.01' }]}
        onSubmit={async (v) => { await api.post(`/clinic/inventory/${it!.id}/receive`, { lotNumber: v.lotNumber, quantity: Number(v.quantity), expiryDate: v.expiryDate || undefined, unitCost: v.unitCost ? Number(v.unitCost) : undefined }, { clinic: true }); inv(); toast.success('Stock received'); }} />
      <QuickFormDialog key={`a-${it?.id}`} open={dialog?.kind === 'adjust'} onOpenChange={(o) => !o && setDialog(null)} title={`Adjust stock: ${it?.name}`} description="Use a negative quantity to remove stock." fields={[{ name: 'type', label: 'Type', type: 'select', required: true, defaultValue: 'ADJUST', options: [['ADJUST', 'Count correction'], ['EXPIRE', 'Expired write-off'], ['RETURN', 'Returned to supplier']] }, { name: 'batchId', label: 'Batch', type: 'select', options: (it?.batches ?? []).map((b) => [b.id, `${b.lotNumber} (${b.quantity}${b.expiryDate ? `, exp ${fmtDay(b.expiryDate)}` : ''})`] as [string, string]) }, { name: 'quantity', label: 'Quantity (±)', type: 'number', required: true }, { name: 'reason', label: 'Reason', required: true }]}
        onSubmit={async (v) => { await api.post(`/clinic/inventory/${it!.id}/adjust`, { type: v.type, batchId: v.batchId || undefined, quantity: Number(v.quantity), reason: v.reason }, { clinic: true }); inv(); toast.success('Stock adjusted'); }} />
      {dialog?.kind === 'ledger' && <Dialog open onOpenChange={(o) => !o && setDialog(null)}><DialogContent side="right" title={`Stock history: ${it?.name}`}>
        <ul className="divide-y text-sm">{ledger.data?.map((m) => <li key={m.id} className="flex justify-between gap-2 py-2"><span><span className={m.quantity < 0 ? 'text-danger' : 'text-success'}>{m.quantity > 0 ? '+' : ''}{m.quantity}</span> {titleCase(m.type)}{m.batch ? ` · lot ${m.batch.lotNumber}` : ''}{m.reason ? ` · ${m.reason}` : ''}</span><span className="text-xs text-muted-foreground">{fmtDateTime(m.createdAt)}</span></li>)}</ul>
      </DialogContent></Dialog>}
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Download, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { InvoiceEditor } from '@/components/clinic/invoice-editor';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, ApiError, newIdempotencyKey } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { fmtDate, fmtDateTime, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { Invoice } from '@/types/ops';


function InvoiceDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (inv: Invoice) => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'invoice', id), queryFn: () => api.get<Invoice>(`/clinic/invoices/${id}`, { clinic: true }) });
  const [voiding, setVoiding] = useState(false);
  const inv = () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) });
  const issue = useMutation({ mutationFn: () => api.post(`/clinic/invoices/${id}/issue`, {}, { clinic: true }), onSuccess: () => { inv(); toast.success('Issued. The owner was notified.'); } });
  const voidInv = useMutation({ mutationFn: () => api.post(`/clinic/invoices/${id}/void`, { reason: 'Voided by clinic' }, { clinic: true }), onSuccess: () => { inv(); setVoiding(false); } });
  const i = q.data;
  const manage = clinic.can('clinic:billing.manage');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent side="right" className="max-w-xl" title={i ? `Invoice ${i.number}` : 'Invoice'} description={i ? `${i.pet?.name ?? ''}${i.owner?.profile ? ` · ${i.owner.profile.firstName} ${i.owner.profile.lastName}` : ''}` : undefined}>
      {q.isLoading ? <CardSkeleton /> : q.isError ? <ErrorState error={q.error} /> : i && (
        <div className="space-y-4 text-sm">
          <div className="flex items-center justify-between"><StatusBadge status={i.status} /><Button size="sm" variant="ghost" onClick={() => downloadFile(`/clinic/invoices/${i.id}/pdf`, `${i.number}.pdf`, clinic.clinicId)}><Download /> PDF</Button></div>
          <Table><THead><TR><TH>Item</TH><TH>Qty</TH><TH>Total</TH></TR></THead><TBody>{i.items?.map((l) => <TR key={l.id}><TD>{l.description}<span className="block text-xs text-muted-foreground">{titleCase(l.type)} · {money(l.unitPrice, i.currency)}{l.discountAmount ? ` − ${money(l.discountAmount, i.currency)}` : ''}{l.taxRatePercent ? ` + ${l.taxRatePercent}% tax` : ''}</span></TD><TD>{l.quantity}</TD><TD>{money(l.lineTotal, i.currency)}</TD></TR>)}</TBody></Table>
          <dl className="ml-auto grid w-64 grid-cols-2 gap-1"><dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{money(i.subtotal, i.currency)}</dd><dt className="text-muted-foreground">Discounts</dt><dd className="text-right">−{money(i.discountTotal, i.currency)}</dd><dt className="text-muted-foreground">Tax</dt><dd className="text-right">{money(i.taxTotal, i.currency)}</dd><dt className="font-medium">Total</dt><dd className="text-right font-semibold">{money(i.total, i.currency)}</dd></dl>
          {manage && (
            <div className="flex flex-wrap gap-2">
              {i.status === 'DRAFT' && <><Button size="sm" onClick={() => issue.mutate()} loading={issue.isPending}>Issue invoice</Button><Button size="sm" variant="outline" onClick={() => onEdit(i)}>Edit</Button></>}
              {['DRAFT', 'ISSUED'].includes(i.status) && <Button size="sm" variant="ghost" onClick={() => setVoiding(true)}>Void</Button>}
            </div>
          )}
          {i.notes && <p className="whitespace-pre-wrap text-muted-foreground">{i.notes}</p>}
        </div>
      )}
      <ConfirmDialog open={voiding} onOpenChange={setVoiding} title="Void this invoice?" description="Voided invoices stay in your records but can’t be paid." confirmLabel="Void invoice" tone="danger" loading={voidInv.isPending} onConfirm={() => voidInv.mutate()} />
    </DialogContent></Dialog>
  );
}

function Inner() {
  const clinic = useClinic();
  const params = useSearchParams();
  const router = useRouter();
  const [f, setF] = useState({ status: '', q: '' });
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Parameters<typeof InvoiceEditor>[0]['initial'] | null>(null);
  const [fromAppt, setFromAppt] = useState('');
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'invoices', f.status, f.q, page), queryFn: () => api.list<Invoice>('/clinic/invoices', { clinic: true, query: { status: f.status || undefined, q: f.q || undefined, page, pageSize: 25 } }) });
  const appts = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'billable-appointments'), queryFn: () => api.list<{ id: string; startAt: string; pet: { id: string; name: string }; service: { name: string } | null; branch: { timezone: string } }>('/clinic/appointments', { clinic: true, query: { status: 'COMPLETED', pageSize: 30, from: new Date(Date.now() - 30 * 86_400_000).toISOString() } }), enabled: clinic.can('clinic:billing.manage') });
  const blocked = q.error instanceof ApiError && q.error.code === 'PLAN_FEATURE_UNAVAILABLE';
  const startFromAppointment = async (id: string) => {
    try {
      const d = await api.get<{ petId: string; appointmentId: string; consultationId: string | null; items: { type: string; description: string; quantity: number; unitPrice: number; inventoryItemId?: string }[]; note: string | null }>(`/clinic/invoices/draft-from-appointment/${id}`, { clinic: true });
      setEditor({ petId: d.petId, petName: appts.data?.data.find((a) => a.id === id)?.pet.name, appointmentId: d.appointmentId, consultationId: d.consultationId, items: d.items.map((x) => ({ ...x, discountAmount: 0, taxRatePercent: 0 })), warning: d.note });
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Could not prepare the invoice'); }
  };
  if (blocked) return <><PageHeader title="Billing" /><InlineAlert tone="info" title="Invoicing isn’t enabled for your clinic">Contact PetCare support to enable invoicing.</InlineAlert></>;
  return (
    <>
      <PageHeader title="Billing" description="Invoices for your clients. PetCare does not process payments; settle invoices outside the platform." actions={clinic.can('clinic:billing.manage') && <Button onClick={() => setEditor({ items: [] })}><Plus /> New invoice</Button>} />
      {clinic.can('clinic:billing.manage') && !!appts.data?.data.length && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-surface p-3 text-sm"><span className="text-muted-foreground">Invoice a completed visit:</span><Select className="w-80" value={fromAppt} onChange={(e) => setFromAppt(e.target.value)} aria-label="Completed appointment"><option value="">Choose…</option>{appts.data.data.map((a) => <option key={a.id} value={a.id}>{fmtDate(a.startAt)} · {a.pet.name} · {a.service?.name}</option>)}</Select><Button size="sm" variant="outline" disabled={!fromAppt} onClick={() => startFromAppointment(fromAppt)}>Prepare invoice</Button></div>
      )}
      <div className="mb-4 flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Invoice number or pet" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} aria-label="Search" /><Select className="w-48" value={f.status} onChange={(e) => { setF({ ...f, status: e.target.value }); setPage(1); }} aria-label="Status"><option value="">All</option>{['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'REFUNDED', 'VOID'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={CreditCard} title="No invoices yet" /> : (
        <Card><Table><THead><TR><TH>Number</TH><TH>Patient</TH><TH>Issued</TH><TH className="text-right">Total</TH><TH>Status</TH></TR></THead><TBody>
          {q.data.data.map((i) => <TR key={i.id} className="cursor-pointer" onClick={() => router.replace(`/clinic/billing?invoice=${i.id}`, { scroll: false })}><TD className="font-mono text-xs">{i.number}</TD><TD>{i.pet?.name}</TD><TD>{fmtDate(i.issuedAt)}</TD><TD className="text-right">{money(i.total, i.currency)}</TD><TD><StatusBadge status={i.status} /></TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {params.get('invoice') && <InvoiceDrawer id={params.get('invoice')!} onClose={() => router.replace('/clinic/billing', { scroll: false })} onEdit={(i) => setEditor({ invoiceId: i.id, petId: i.pet?.id, petName: i.pet?.name, items: (i.items ?? []).map((l) => ({ type: l.type, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discountAmount: l.discountAmount, taxRatePercent: l.taxRatePercent })), notes: i.notes ?? '' })} />}
      {editor && <InvoiceEditor initial={editor} onClose={() => setEditor(null)} onSaved={(id) => { setEditor(null); router.replace(`/clinic/billing?invoice=${id}`, { scroll: false }); }} />}
    </>
  );
}
export default function ClinicBillingPage() {
  return <Suspense><Inner /></Suspense>;
}

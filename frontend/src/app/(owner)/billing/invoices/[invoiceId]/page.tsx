'use client';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { fmtDate, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { Invoice } from '@/types/ops';

/** Read-only invoice. PetCare does not process payments: invoices are settled directly with the clinic. */
export default function OwnerInvoicePage() {
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const q = useQuery({ queryKey: ['invoice', invoiceId], queryFn: () => api.get<Invoice>(`/invoices/${invoiceId}`) });
  if (q.isLoading) return <CardSkeleton rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const i = q.data;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Invoice ${i.number}`} description={`${i.clinic?.name} · ${i.pet?.name ?? ''} · issued ${fmtDate(i.issuedAt)}${i.dueAt ? `, due ${fmtDate(i.dueAt)}` : ''}`} actions={<><StatusBadge status={i.status} /><Button variant="outline" onClick={() => downloadFile(`/invoices/${i.id}/pdf`, `${i.number}.pdf`)}><Download /> PDF</Button></>} />
      <Card><Table><THead><TR><TH>Item</TH><TH>Qty</TH><TH className="text-right">Total</TH></TR></THead><TBody>{i.items?.map((l) => <TR key={l.id}><TD>{l.description}<span className="block text-xs text-muted-foreground">{titleCase(l.type)}</span></TD><TD>{l.quantity}</TD><TD className="text-right">{money(l.lineTotal, i.currency)}</TD></TR>)}</TBody></Table>
        <CardContent className="pt-4"><dl className="ml-auto grid w-64 grid-cols-2 gap-1 text-sm"><dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{money(i.subtotal, i.currency)}</dd><dt className="text-muted-foreground">Discounts</dt><dd className="text-right">−{money(i.discountTotal, i.currency)}</dd><dt className="text-muted-foreground">Tax</dt><dd className="text-right">{money(i.taxTotal, i.currency)}</dd><dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{money(i.total, i.currency)}</dd></dl></CardContent></Card>
      {i.status === 'ISSUED' && <InlineAlert className="mt-4">Please settle this invoice directly with {i.clinic?.name ?? 'the clinic'}. PetCare does not take payments.</InlineAlert>}
    </div>
  );
}

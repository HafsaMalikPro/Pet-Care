'use client';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fmtDate, money } from '@/lib/format';
import type { Invoice } from '@/types/ops';

export default function BillingPage() {
  const q = useQuery({ queryKey: ['invoices', 'mine'], queryFn: () => api.get<Invoice[]>('/invoices') });
  return (
    <>
      <PageHeader title="Invoices" description="Invoices issued by your clinics. Payments are made directly to the clinic." />
        
          {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState icon={Receipt} title="No invoices yet" description="Invoices from clinics on PetCare appear here." /> : (
            <Card><Table><THead><TR><TH>Invoice</TH><TH>Clinic</TH><TH>Pet</TH><TH>Issued</TH><TH className="text-right">Total</TH><TH>Status</TH></TR></THead><TBody>
              {q.data.map((i) => <TR key={i.id}><TD><Link className="font-mono text-xs text-primary hover:underline" href={`/billing/invoices/${i.id}`}>{i.number}</Link></TD><TD>{i.clinic?.name}</TD><TD>{i.pet?.name}</TD><TD>{fmtDate(i.issuedAt)}</TD><TD className="text-right">{money(i.total, i.currency)}</TD><TD><StatusBadge status={i.status} /></TD></TR>)}
            </TBody></Table></Card>
          )}
    </>
  );
}

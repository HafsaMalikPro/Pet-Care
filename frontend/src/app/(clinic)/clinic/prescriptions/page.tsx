'use client';
import { useQuery } from '@tanstack/react-query';
import { Pill } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PrescriptionManageDialog } from '@/components/clinic/prescription-manage';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { RxRow } from '@/types/ops';


export default function ClinicPrescriptionsPage() {
  const clinic = useClinic();
  const [status, setStatus] = useState('ACTIVE');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const res = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'prescriptions', status, q, page), queryFn: () => api.list<RxRow>('/clinic/prescriptions', { clinic: true, query: { status: status || undefined, q: q || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Prescriptions" description="Issued by your veterinarians. Changes update the owner’s dose reminders automatically." />
      <div className="mb-4 flex gap-2"><Input className="max-w-xs" placeholder="Pet or medication" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search" /><Select className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">All</option><option value="ACTIVE">Active</option><option value="COMPLETED">Completed</option><option value="DISCONTINUED">Discontinued</option></Select></div>
      {res.isLoading ? <CardSkeleton rows={6} /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data?.data.length ? <EmptyState icon={Pill} title="No prescriptions" /> : (
        <Card><Table><THead><TR><TH>Issued</TH><TH>Patient</TH><TH>Medication</TH><TH>Prescriber</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></TR></THead><TBody>
          {res.data.data.map((r) => <TR key={r.id}><TD>{fmtDate(r.issuedAt)}</TD><TD><Link href={`/clinic/patients/${r.pet.id}`} className="font-medium text-primary hover:underline">{r.pet.name}</Link></TD><TD>{r.items.map((i) => <span key={i.id} className="block">{i.medicationName} {i.strength} · {i.dosage}, {i.frequency}</span>)}</TD><TD>{r.doctor?.displayName}</TD><TD><StatusBadge status={r.status} /></TD><TD><Button size="sm" variant="outline" onClick={() => setOpen(r.id)}>{r.status === 'ACTIVE' && clinic.can('clinic:prescriptions.write') ? 'Manage' : 'View'}</Button></TD></TR>)}
        </TBody></Table><Pagination meta={res.data.meta} onPage={setPage} /></Card>
      )}
      {open && <PrescriptionManageDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

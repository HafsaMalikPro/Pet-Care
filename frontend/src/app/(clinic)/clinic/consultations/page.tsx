'use client';
import { useQuery } from '@tanstack/react-query';
import { Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

interface Row { id: string; startedAt: string; status: string; chiefComplaint: string | null; pet: { id: string; name: string; species: { name: string } }; doctor: { displayName: string }; diagnoses: { name: string; isDifferential: boolean }[] }

export default function ConsultationsPage() {
  const clinic = useClinic();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const res = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'consultations', status, q, page), queryFn: () => api.list<Row>('/clinic/consultations', { clinic: true, query: { status: status || undefined, q: q || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Consultations" description="Open records are editable; signed records can only be amended (originals are always kept)." />
      <div className="mb-4 flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Search by pet" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search" /><Select className="w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">All</option><option value="IN_PROGRESS">Open</option><option value="SIGNED">Signed</option></Select></div>
      {res.isLoading ? <CardSkeleton rows={6} /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data?.data.length ? <EmptyState icon={Stethoscope} title="No consultations" description="Start one from a checked-in appointment or a patient record." /> : (
        <Card><Table><THead><TR><TH>Started</TH><TH>Patient</TH><TH>Complaint · diagnoses</TH><TH>Doctor</TH><TH>Status</TH></TR></THead><TBody>
          {res.data.data.map((c) => <TR key={c.id}><TD className="whitespace-nowrap">{fmtDateTime(c.startedAt)}</TD><TD><Link className="font-medium text-primary hover:underline" href={`/clinic/consultations/${c.id}`}>{c.pet.name}</Link> <span className="text-xs text-muted-foreground">{c.pet.species.name}</span></TD><TD>{c.chiefComplaint ?? '—'}<span className="block text-xs text-muted-foreground">{c.diagnoses.map((d) => (d.isDifferential ? `DDx ${d.name}` : d.name)).join(', ')}</span></TD><TD>{c.doctor.displayName}</TD><TD><StatusBadge status={c.status === 'SIGNED' ? 'VERIFIED' : 'DRAFT'} /></TD></TR>)}
        </TBody></Table><Pagination meta={res.data.meta} onPage={setPage} /></Card>
      )}
    </>
  );
}

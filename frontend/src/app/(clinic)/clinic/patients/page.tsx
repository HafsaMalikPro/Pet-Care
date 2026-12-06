'use client';
import { useQuery } from '@tanstack/react-query';
import { PawPrint, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PatientPicker } from '@/components/clinic/new-appointment';
import { DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { PatientRow } from '@/components/clinic/new-appointment';

export default function PatientsPage() {
  const router = useRouter();
  const clinic = useClinic();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [reg, setReg] = useState(false);
  const res = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'patients', q, page), queryFn: () => api.list<PatientRow>('/clinic/patients', { clinic: true, query: { q: q || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Patients" description="Pets with appointments at this clinic or whose owners shared records with you." actions={clinic.can('clinic:appointments.manage', 'clinic:clinical.write') && <Button onClick={() => setReg(true)}><UserPlus /> Register patient</Button>} />
      <Input className="mb-4 max-w-md" placeholder="Search by pet, owner, email or microchip" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search patients" />
      {res.isLoading ? <CardSkeleton rows={6} /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : !res.data?.data.length ? <EmptyState icon={PawPrint} title="No patients yet" description="Patients appear here after they book or are registered by your team." /> : (
        <Card>
          <Table>
            <THead><TR><TH>Patient</TH><TH>Owner</TH><TH className="hidden md:table-cell">Allergies</TH><TH>Last visit</TH></TR></THead>
            <TBody>{res.data.data.map((p) => (
              <TR key={p.id}><TD><Link href={`/clinic/patients/${p.id}`} className="font-medium text-primary hover:underline">{p.name}</Link> <span className="text-xs text-muted-foreground">{p.species.name}</span> {p.isDemo && <DemoBadge />}</TD><TD>{p.owner.name ?? '—'}<span className="block text-xs text-muted-foreground">{p.owner.phone ?? p.owner.email}</span></TD><TD className="hidden md:table-cell">{p.allergies.join(', ') || '—'}</TD><TD>{fmtDate(p.lastVisit)}</TD></TR>
            ))}</TBody>
          </Table>
          <Pagination meta={res.data.meta} onPage={setPage} />
        </Card>
      )}
      {reg && <Dialog open onOpenChange={setReg}><DialogContent title="Register a patient"><PatientPicker value={null} onChange={(p) => { if (p) { setReg(false); router.push(`/clinic/patients/${p.id}`); } }} /></DialogContent></Dialog>}
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Lock, Plus, Stethoscope } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { DocumentUpload } from '@/components/forms/file-upload';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Timeline } from '@/components/medical/timeline';
import { DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtDay, money, petAge } from '@/lib/format';
import type { TimelineEntry } from '@/types/domain';

interface PatientDetail {
  pet: { id: string; name: string; species: { name: string; code: string }; breed: { name: string } | null; breedText: string | null; gender: string; dateOfBirth: string | null; estimatedAgeMonths: number | null; weightKg: number | null; isDemo: boolean; neuterStatus: string; specialCareInstructions: string | null; identifiers: { type: string; value: string }[]; allergies: { id: string; allergen: string; reaction: string | null; severity: string; source: string }[]; conditions: { id: string; name: string; status: string; source: string }[]; emergencyContacts: { name: string; phone: string }[]; insurance: { provider: string; policyNumber: string }[] };
  owner: { email: string; name: string | null; phone: string | null };
  access: { fullHistory: boolean; clinical: boolean };
  appointments: { id: string; startAt: string; status: string; doctor: { displayName: string }; service: { name: string } | null; branch: { timezone: string } }[];
  vaccinations: { id: string; vaccineName: string; administeredAt: string; nextDueAt: string | null; source: string; clinicId?: string | null; batchNumber?: string | null; manufacturer?: string | null }[];
  issuedInvoices: { id: string; number: string; total: string; currency: string; status: string; issuedAt: string | null }[];
  consultations?: { id: string; startedAt: string; status: string; chiefComplaint: string | null; doctor: { displayName: string }; clinic: { name: string }; diagnoses: { name: string; isDifferential: boolean }[] }[];
  prescriptions?: { id: string; status: string; issuedAt: string; items: { medicationName: string; strength: string | null; dosage: string; frequency: string }[]; doctor: { displayName: string } | null }[];
  activeTreatments?: { id: string; name: string; type: string; status: string }[];
  labResults?: { id: string; resultDate: string; laboratory: string | null; values: { analyte: string; value: string; unit: string | null; flag: string }[] }[];
  timeline?: TimelineEntry[];
}

export default function PatientPage() {
  const { petId } = useParams<{ petId: string }>();
  const clinic = useClinic();
  const qc = useQueryClient();
  const router = useRouter();
  const key = clinicKeys.sub(clinic.clinicId, 'patient', petId);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<PatientDetail>(`/clinic/patients/${petId}`, { clinic: true }) });
  const [dialog, setDialog] = useState<'allergy' | 'condition' | 'vaccination' | null>(null);
  const [fixVacc, setFixVacc] = useState<PatientDetail['vaccinations'][number] | null>(null);
  const start = useMutation({ mutationFn: () => api.post<{ id: string }>('/clinic/consultations', { petId }, { clinic: true }), onSuccess: (c) => router.push(`/clinic/consultations/${c.id}`) });
  if (q.isLoading) return <CardSkeleton rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { pet, owner, access } = q.data;
  const write = clinic.can('clinic:clinical.write');
  return (
    <>
      <PageHeader eyebrow={<Link href="/clinic/patients" className="hover:underline">Patients</Link>} title={<span className="flex items-center gap-2">{pet.name} {pet.isDemo && <DemoBadge />}</span>} description={`${pet.species.name}${pet.breed ? ` · ${pet.breed.name}` : pet.breedText ? ` · ${pet.breedText}` : ''} · ${petAge(pet.dateOfBirth, pet.estimatedAgeMonths)} · ${pet.weightKg ? `${pet.weightKg} kg` : 'weight unknown'}`}
        actions={write && <Button onClick={() => start.mutate()} loading={start.isPending}><Stethoscope /> Start consultation</Button>} />
      {pet.allergies.length > 0 && <div role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-soft/60 p-3 text-sm"><AlertTriangle className="h-4 w-4 text-danger" /><strong>Allergies:</strong> {pet.allergies.map((a) => `${a.allergen}${a.severity !== 'UNKNOWN' ? ` (${a.severity.toLowerCase()})` : ''}`).join(', ')}</div>}
      {access.clinical && !access.fullHistory && <InlineAlert className="mb-4" title="Limited history"><Lock className="mr-1 inline h-3.5 w-3.5" />You see records created by your clinic plus the safety profile. The owner can share the full medical history with your clinic.</InlineAlert>}
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardTitle>Owner</CardTitle></CardHeader><CardContent className="text-sm"><p className="font-medium">{owner.name ?? '—'}</p><p className="text-muted-foreground">{owner.email}</p><p className="text-muted-foreground">{owner.phone ?? ''}</p>{pet.emergencyContacts[0] && <p className="mt-2 text-xs">Emergency: {pet.emergencyContacts[0].name}, {pet.emergencyContacts[0].phone}</p>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Conditions</CardTitle>{write && <Button size="sm" variant="ghost" onClick={() => setDialog('condition')}><Plus /></Button>}</CardHeader><CardContent className="space-y-1 text-sm">{pet.conditions.length ? pet.conditions.map((c) => <p key={c.id}>{c.name} <span className="text-xs text-muted-foreground">({c.status.toLowerCase()}{c.source === 'OWNER' ? ', owner-reported' : ''})</span></p>) : <p className="text-muted-foreground">None recorded</p>}{write && <Button size="sm" variant="link" className="px-0" onClick={() => setDialog('allergy')}>Record allergy</Button>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Identification & insurance</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{pet.identifiers.map((i) => <p key={i.value}><span className="text-muted-foreground">{i.type.toLowerCase()}: </span><span className="font-mono">{i.value}</span></p>)}{pet.insurance.map((i) => <p key={i.policyNumber}>{i.provider} · {i.policyNumber}</p>)}{!pet.identifiers.length && !pet.insurance.length && <p className="text-muted-foreground">—</p>}</CardContent></Card>
      </div>
      <Tabs defaultValue={access.clinical ? 'timeline' : 'appointments'}>
        <TabsList>
          {access.clinical && <TabsTrigger value="timeline">Medical history</TabsTrigger>}
          {access.clinical && <TabsTrigger value="consultations">Consultations</TabsTrigger>}
          {access.clinical && <TabsTrigger value="prescriptions">Prescriptions</TabsTrigger>}
          {access.clinical && <TabsTrigger value="lab">Laboratory</TabsTrigger>}
          <TabsTrigger value="vaccinations">Vaccinations</TabsTrigger>
          <TabsTrigger value="appointments">Appointments</TabsTrigger>
          {q.data.issuedInvoices.length > 0 && <TabsTrigger value="billing">Outstanding invoices</TabsTrigger>}
          {access.clinical && write && <TabsTrigger value="documents">Upload document</TabsTrigger>}
        </TabsList>
        {access.clinical && <TabsContent value="timeline"><Timeline entries={q.data.timeline ?? []} clinicView /></TabsContent>}
        {access.clinical && <TabsContent value="consultations"><Card><ul className="divide-y">{q.data.consultations?.map((c) => (
          <li key={c.id}><Link href={`/clinic/consultations/${c.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm hover:bg-muted/40"><span className="w-32 text-muted-foreground">{fmtDate(c.startedAt)}</span><span className="min-w-0 flex-1"><span className="font-medium">{c.chiefComplaint ?? 'Consultation'}</span> <span className="text-muted-foreground">· {c.doctor.displayName} · {c.clinic.name}</span><span className="block text-xs text-muted-foreground">{c.diagnoses.map((d) => `${d.isDifferential ? 'DDx ' : ''}${d.name}`).join(', ')}</span></span><StatusBadge status={c.status === 'SIGNED' ? 'VERIFIED' : 'DRAFT'} /></Link></li>
        ))}{!q.data.consultations?.length && <li className="p-5 text-sm text-muted-foreground">No consultations.</li>}</ul></Card></TabsContent>}
        {access.clinical && <TabsContent value="prescriptions"><div className="grid gap-3 md:grid-cols-2">{q.data.prescriptions?.map((p) => <Card key={p.id}><CardContent className="space-y-1 pt-4 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">{fmtDate(p.issuedAt)} · {p.doctor?.displayName ?? 'Owner-reported'}</span><StatusBadge status={p.status} /></div>{p.items.map((i, n) => <p key={n}><span className="font-medium">{i.medicationName} {i.strength}</span> · {i.dosage}, {i.frequency}</p>)}</CardContent></Card>)}{!q.data.prescriptions?.length && <p className="text-sm text-muted-foreground">No prescriptions.</p>}</div></TabsContent>}
        {access.clinical && <TabsContent value="lab"><div className="space-y-3">{q.data.labResults?.map((r) => <Card key={r.id}><CardHeader><CardTitle>{fmtDate(r.resultDate)}{r.laboratory ? ` · ${r.laboratory}` : ''}</CardTitle></CardHeader><CardContent><ul className="grid gap-1 text-sm sm:grid-cols-2">{r.values.map((v, i) => <li key={i} className="flex justify-between"><span>{v.analyte}</span><span className={v.flag !== 'NORMAL' ? 'font-medium text-danger' : ''}>{v.value} {v.unit} {v.flag !== 'NORMAL' && `(${v.flag.toLowerCase()})`}</span></li>)}</ul></CardContent></Card>)}{!q.data.labResults?.length && <p className="text-sm text-muted-foreground">No lab results.</p>}</div></TabsContent>}
        <TabsContent value="vaccinations">
          {write && <Button size="sm" className="mb-3" onClick={() => setDialog('vaccination')}><Plus /> Record vaccination</Button>}
          <Card><ul className="divide-y text-sm">{q.data.vaccinations.map((v) => <li key={v.id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5"><span className="font-medium">{v.vaccineName}</span><span className="flex items-center gap-3 text-muted-foreground">given {fmtDay(v.administeredAt)} · next {fmtDay(v.nextDueAt)} · {v.source === 'CLINIC' ? 'clinic-verified' : 'owner-entered'}{write && v.source === 'CLINIC' && (!v.clinicId || v.clinicId === clinic.clinicId) && <Button size="sm" variant="ghost" onClick={() => setFixVacc(v)}>Correct</Button>}</span></li>)}{!q.data.vaccinations.length && <li className="p-5 text-muted-foreground">No vaccinations recorded.</li>}</ul></Card>
        </TabsContent>
        <TabsContent value="appointments"><Card><ul className="divide-y text-sm">{q.data.appointments.map((a) => <li key={a.id}><Link href={`/clinic/appointments?open=${a.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 hover:bg-muted/40"><span>{fmtDateTime(a.startAt, a.branch.timezone)} · {a.service?.name} · {a.doctor.displayName}</span><StatusBadge status={a.status} /></Link></li>)}{!q.data.appointments.length && <li className="p-5 text-muted-foreground">No appointments.</li>}</ul></Card></TabsContent>
        <TabsContent value="billing"><Card><ul className="divide-y text-sm">{q.data.issuedInvoices.map((i) => <li key={i.id} className="flex justify-between px-5 py-2.5"><Link href={`/clinic/billing?invoice=${i.id}`} className="text-primary hover:underline">{i.number}</Link><span>{money(Number(i.total), i.currency)} · <StatusBadge status={i.status} /></span></li>)}</ul></Card></TabsContent>
        {access.clinical && write && <TabsContent value="documents"><Card><CardContent className="pt-5"><p className="mb-3 text-sm text-muted-foreground">Uploads are stored as clinic-verified documents on {pet.name}’s record.</p><DocumentUpload initPath={`/clinic/patients/${petId}/documents`} completePath={(id, v) => `/clinic/documents/${id}/versions/${v}/complete`} meta={{ title: 'Clinic document', category: 'MEDICAL_RECORD' }} invalidate={[[...key]]} clinicMode /></CardContent></Card></TabsContent>}
      </Tabs>
      <QuickFormDialog open={dialog === 'allergy'} onOpenChange={(o) => !o && setDialog(null)} title="Record allergy (clinic-verified)" fields={[{ name: 'allergen', label: 'Allergen', required: true }, { name: 'reaction', label: 'Reaction' }, { name: 'severity', label: 'Severity', type: 'select', options: [['MILD', 'Mild'], ['MODERATE', 'Moderate'], ['SEVERE', 'Severe'], ['UNKNOWN', 'Unknown']] }]}
        onSubmit={async (v) => { await api.post(`/clinic/patients/${petId}/allergies`, { allergen: v.allergen, reaction: v.reaction || undefined, severity: v.severity || undefined }, { clinic: true }); qc.invalidateQueries({ queryKey: key }); toast.success('Allergy recorded'); }} />
      <QuickFormDialog open={dialog === 'condition'} onOpenChange={(o) => !o && setDialog(null)} title="Record condition" fields={[{ name: 'name', label: 'Condition', required: true }, { name: 'diagnosedAt', label: 'Diagnosed', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: [['ACTIVE', 'Active'], ['MANAGED', 'Managed'], ['RESOLVED', 'Resolved']] }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
        onSubmit={async (v) => { await api.post(`/clinic/patients/${petId}/conditions`, { name: v.name, diagnosedAt: v.diagnosedAt || undefined, status: v.status || undefined, notes: v.notes || undefined }, { clinic: true }); qc.invalidateQueries({ queryKey: key }); toast.success('Condition recorded'); }} />
      <QuickFormDialog open={dialog === 'vaccination'} onOpenChange={(o) => !o && setDialog(null)} title="Record vaccination" description="Next due date follows your clinical judgement for this patient." fields={[{ name: 'vaccineName', label: 'Vaccine', required: true }, { name: 'administeredAt', label: 'Given', type: 'date', required: true, defaultValue: new Date().toISOString().slice(0, 10) }, { name: 'nextDueAt', label: 'Next due', type: 'date' }, { name: 'manufacturer', label: 'Manufacturer' }, { name: 'batchNumber', label: 'Batch number' }]}
        onSubmit={async (v) => { await api.post(`/clinic/patients/${petId}/vaccinations`, { vaccineName: v.vaccineName, administeredAt: v.administeredAt, nextDueAt: v.nextDueAt || null, manufacturer: v.manufacturer || undefined, batchNumber: v.batchNumber || undefined }, { clinic: true }); qc.invalidateQueries({ queryKey: key }); toast.success('Vaccination recorded; owner reminders updated'); }} />
      {fixVacc && <QuickFormDialog open onOpenChange={(o) => !o && setFixVacc(null)} title={`Correct ${fixVacc.vaccineName}`} description="Corrections are audited and update the owner’s reminders." fields={[{ name: 'vaccineName', label: 'Vaccine', required: true, defaultValue: fixVacc.vaccineName }, { name: 'administeredAt', label: 'Given', type: 'date', required: true, defaultValue: fixVacc.administeredAt.slice(0, 10) }, { name: 'nextDueAt', label: 'Next due', type: 'date', defaultValue: fixVacc.nextDueAt?.slice(0, 10) ?? '' }, { name: 'manufacturer', label: 'Manufacturer', defaultValue: fixVacc.manufacturer ?? '' }, { name: 'batchNumber', label: 'Batch number', defaultValue: fixVacc.batchNumber ?? '' }]}
        onSubmit={async (v) => { await api.patch(`/clinic/vaccinations/${fixVacc.id}`, { vaccineName: v.vaccineName, administeredAt: v.administeredAt, nextDueAt: v.nextDueAt || null, manufacturer: v.manufacturer || undefined, batchNumber: v.batchNumber || undefined }, { clinic: true }); qc.invalidateQueries({ queryKey: key }); toast.success('Vaccination corrected'); setFixVacc(null); }} />}
      {access.clinical && pet.specialCareInstructions && <p className="mt-6 text-xs text-muted-foreground">Owner care notes: {pet.specialCareInstructions}</p>}
    </>
  );
}

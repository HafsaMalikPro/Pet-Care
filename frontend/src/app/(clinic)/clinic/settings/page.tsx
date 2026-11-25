'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { ClinicAccessTier } from '@/components/account/access-tier';
import { DocumentUpload, openDocument } from '@/components/forms/file-upload';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { ME_KEY } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime, money } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { ClinicService } from '@/types/clinic';

interface Overview {
  id: string; name: string; legalName: string; registrationNumber: string | null; description: string | null; email: string; phone: string; website: string | null; facilities: string[]; emergencyServices: boolean; policies: string | null; licenseInfo: string | null; responsibleVetName: string | null; currency: string; verificationStatus: string;
  settings: { reservationHoldMinutes: number; cancellationWindowHours: number; minLeadTimeMinutes: number; maxAdvanceDays: number; requireConfirmation: boolean; allowOwnerReschedule: boolean };
  verificationReviews: { id: string; toStatus: string; notes: string | null; createdAt: string }[]; verificationDocuments: { id: string; title: string; status: string }[];
  entitlements: { planCode: string; maxBranches: number; maxDoctors: number };
}

function Profile({ o }: { o: Overview }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [v, setV] = useState({ name: o.name, description: o.description ?? '', email: o.email, phone: o.phone, website: o.website ?? '', facilities: o.facilities.join(', '), emergencyServices: o.emergencyServices, policies: o.policies ?? '', legalName: o.legalName, registrationNumber: o.registrationNumber ?? '', licenseInfo: o.licenseInfo ?? '', responsibleVetName: o.responsibleVetName ?? '' });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({ mutationFn: () => api.patch('/clinic/profile', { ...v, website: v.website || undefined, facilities: v.facilities.split(',').map((x) => x.trim()).filter(Boolean) }, { clinic: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); qc.invalidateQueries({ queryKey: ME_KEY }); toast.success('Clinic profile saved'); } });
  return (
    <Card><CardHeader><CardTitle>Public profile</CardTitle></CardHeader><CardContent>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Clinic name" htmlFor="s-name"><Input id="s-name" value={v.name} onChange={set('name')} /></Field>
        <Field label="Website" htmlFor="s-web"><Input id="s-web" value={v.website} onChange={set('website')} /></Field>
        <Field label="Email" htmlFor="s-email"><Input id="s-email" type="email" value={v.email} onChange={set('email')} /></Field>
        <Field label="Phone" htmlFor="s-phone"><Input id="s-phone" value={v.phone} onChange={set('phone')} /></Field>
        <Field label="Description" htmlFor="s-desc" className="sm:col-span-2"><Textarea id="s-desc" value={v.description} onChange={set('description')} /></Field>
        <Field label="Facilities (comma separated)" htmlFor="s-fac" className="sm:col-span-2"><Input id="s-fac" value={v.facilities} onChange={set('facilities')} placeholder="In-house laboratory, Digital X-ray, Parking" /></Field>
        <Field label="Clinic policies (shown at booking)" htmlFor="s-pol" className="sm:col-span-2"><Textarea id="s-pol" value={v.policies} onChange={set('policies')} /></Field>
        <label className="flex items-center gap-2 text-sm"><Switch checked={v.emergencyServices} onCheckedChange={(c) => setV((s) => ({ ...s, emergencyServices: c }))} /> Emergency services</label>
        <div className="sm:col-span-2 border-t pt-4"><p className="mb-3 text-sm font-semibold">Legal & verification details</p><div className="grid gap-4 sm:grid-cols-2">
          <Field label="Legal business name" htmlFor="s-legal" hint="Changing this on a verified clinic triggers re-verification."><Input id="s-legal" value={v.legalName} onChange={set('legalName')} /></Field>
          <Field label="Registration number" htmlFor="s-reg"><Input id="s-reg" value={v.registrationNumber} onChange={set('registrationNumber')} /></Field>
          <Field label="License information" htmlFor="s-lic"><Input id="s-lic" value={v.licenseInfo} onChange={set('licenseInfo')} /></Field>
          <Field label="Responsible veterinarian" htmlFor="s-rv"><Input id="s-rv" value={v.responsibleVetName} onChange={set('responsibleVetName')} /></Field>
        </div></div>
        <div className="sm:col-span-2"><Button type="submit" loading={save.isPending}>Save profile</Button></div>
      </form>
    </CardContent></Card>
  );
}

function Rules({ o }: { o: Overview }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [s, setS] = useState(o.settings);
  const save = useMutation({ mutationFn: () => api.put('/clinic/settings', s, { clinic: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Booking rules saved'); } });
  const num = (k: keyof typeof s) => (e: { target: { value: string } }) => setS((x) => ({ ...x, [k]: Number(e.target.value) }));
  return (
    <Card className="max-w-2xl"><CardHeader><div><CardTitle>Appointment rules</CardTitle><CardDescription>Applied to online booking, rescheduling and cancellation.</CardDescription></div></CardHeader><CardContent className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Minimum notice for online booking (minutes)" htmlFor="r-lead"><Input id="r-lead" type="number" min={0} value={s.minLeadTimeMinutes} onChange={num('minLeadTimeMinutes')} /></Field>
        <Field label="Booking horizon (days ahead)" htmlFor="r-adv"><Input id="r-adv" type="number" min={1} value={s.maxAdvanceDays} onChange={num('maxAdvanceDays')} /></Field>
        <Field label="Free cancellation until (hours before)" htmlFor="r-cancel"><Input id="r-cancel" type="number" min={0} value={s.cancellationWindowHours} onChange={num('cancellationWindowHours')} /></Field>
        <Field label="Reservation hold while booking (minutes)" htmlFor="r-hold"><Input id="r-hold" type="number" min={2} max={60} value={s.reservationHoldMinutes} onChange={num('reservationHoldMinutes')} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><Switch checked={s.requireConfirmation} onCheckedChange={(c) => setS((x) => ({ ...x, requireConfirmation: c }))} /> Staff confirm each online booking (otherwise bookings are confirmed instantly)</label>
      <label className="flex items-center gap-2 text-sm"><Switch checked={s.allowOwnerReschedule} onCheckedChange={(c) => setS((x) => ({ ...x, allowOwnerReschedule: c }))} /> Owners can reschedule online</label>
      <Button onClick={() => save.mutate()} loading={save.isPending}>Save rules</Button>
    </CardContent></Card>
  );
}

function Services() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'services');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ClinicService[]>('/clinic/services', { clinic: true }) });
  const [edit, setEdit] = useState<ClinicService | null | undefined>(undefined);
  const toggle = useMutation({ mutationFn: (s: ClinicService) => api.patch(`/clinic/services/${s.id}`, { isActive: !s.isActive }, { clinic: true }), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  return (
    <Card><CardHeader><div><CardTitle>Services & consultation prices</CardTitle><CardDescription>Shown on your public profile and used for invoices.</CardDescription></div><Button size="sm" onClick={() => setEdit(null)}><Plus /> Service</Button></CardHeader>
      <Table><THead><TR><TH>Service</TH><TH>Duration</TH><TH>Price</TH><TH>Species</TH><TH>Online</TH><TH /></TR></THead><TBody>
        {q.data?.map((s) => <TR key={s.id} className={s.isActive === false ? 'opacity-50' : ''}><TD className="font-medium">{s.name}<span className="block text-xs text-muted-foreground">{s.category}{s.consultationType === 'VIRTUAL' ? ' · video' : ''}</span></TD><TD>{s.durationMinutes} min</TD><TD>{money(s.price, clinic.currency)}</TD><TD className="text-xs">{s.supportedSpecies.map(titleCase).join(', ')}</TD><TD>{s.onlineBookable ? 'Yes' : 'No'}</TD><TD className="text-right"><Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => toggle.mutate(s)}>{s.isActive === false ? 'Activate' : 'Deactivate'}</Button></TD></TR>)}
      </TBody></Table>
      {edit !== undefined && <QuickFormDialog open onOpenChange={(o) => !o && setEdit(undefined)} title={edit ? 'Edit service' : 'New service'}
        fields={[{ name: 'name', label: 'Name', required: true, defaultValue: edit?.name }, { name: 'category', label: 'Category', type: 'select', required: true, defaultValue: edit?.category ?? 'Consultation', options: ['Consultation', 'Vaccination', 'Dental', 'Surgery', 'Diagnostics', 'Laboratory', 'Imaging', 'Grooming', 'Emergency', 'Wellness', 'Telehealth', 'Other'].map((c) => [c, c]) }, { name: 'durationMinutes', label: 'Duration (minutes)', type: 'number', required: true, defaultValue: String(edit?.durationMinutes ?? 20) }, { name: 'price', label: `Price (${clinic.currency})`, type: 'number', step: '0.01', required: true, defaultValue: edit ? String(edit.price) : '' }, { name: 'species', label: 'Species (comma separated codes)', required: true, defaultValue: edit?.supportedSpecies.join(', ') ?? 'DOG, CAT', hint: 'DOG, CAT, BIRD, RABBIT, FISH, REPTILE, SMALL_MAMMAL, OTHER' }, { name: 'consultationType', label: 'Type', type: 'select', defaultValue: edit?.consultationType ?? 'IN_PERSON', options: [['IN_PERSON', 'In person'], ['VIRTUAL', 'Video'], ['HOME_VISIT', 'Home visit']] }, { name: 'onlineBookable', label: 'Bookable online', type: 'checkbox', defaultValue: String(edit?.onlineBookable ?? true) }, { name: 'description', label: 'Description', type: 'textarea', defaultValue: edit?.description ?? '' }]}
        onSubmit={async (v) => {
          const body = { name: v.name, category: v.category, durationMinutes: Number(v.durationMinutes), price: Number(v.price), supportedSpecies: v.species.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean), consultationType: v.consultationType, onlineBookable: v.onlineBookable === 'true', description: v.description || undefined };
          if (edit) await api.patch(`/clinic/services/${edit.id}`, body, { clinic: true }); else await api.post('/clinic/services', body, { clinic: true });
          qc.invalidateQueries({ queryKey: key }); toast.success('Service saved');
        }} />}
    </Card>
  );
}

function Verification({ o }: { o: Overview }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const submit = useMutation({ mutationFn: () => api.post('/clinic/verification/submit', {}, { clinic: true }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); qc.invalidateQueries({ queryKey: ME_KEY }); toast.success('Submitted for review'); } });
  const canSubmit = ['PENDING', 'REJECTED'].includes(o.verificationStatus);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><div><CardTitle>Verification</CardTitle><CardDescription>Verified clinics are marked in search and can accept online bookings.</CardDescription></div><StatusBadge status={o.verificationStatus} /></CardHeader><CardContent className="space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground"><li>Legal business name and registration details (Profile tab)</li><li>Responsible veterinarian and license information</li><li>Supporting documents such as a registration certificate or premises license</li></ul>
        {submit.error && <InlineAlert tone="danger">{errorMessage(submit.error)}</InlineAlert>}
        {canSubmit && <Button onClick={() => submit.mutate()} loading={submit.isPending}>Submit for review</Button>}
        <div><p className="mb-1 text-xs font-semibold">History</p><ul className="space-y-1 text-xs">{o.verificationReviews.map((r) => <li key={r.id} className="flex gap-2"><span className="w-36 text-muted-foreground">{fmtDateTime(r.createdAt)}</span><StatusBadge status={r.toStatus} /><span>{r.notes}</span></li>)}</ul></div>
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Supporting documents</CardTitle></CardHeader><CardContent className="space-y-3">
        <ul className="space-y-1 text-sm">{o.verificationDocuments.map((d) => <li key={d.id} className="flex items-center justify-between gap-2"><span>{d.title}</span><span className="flex items-center gap-2">{d.status === 'AVAILABLE' && <Button size="sm" variant="ghost" onClick={() => openDocument(d.id, { verification: true })}>Download</Button>}<Badge tone={d.status === 'AVAILABLE' ? 'success' : 'neutral'}>{d.status === 'AVAILABLE' ? 'Uploaded' : titleCase(d.status)}</Badge></span></li>)}{!o.verificationDocuments.length && <li className="text-muted-foreground">No documents yet.</li>}</ul>
        <Field label="Document title" htmlFor="v-title"><Input id="v-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Practice registration certificate" /></Field>
        {title.trim() && <DocumentUpload initPath="/clinic/verification/documents" completePath={(id, v) => `/clinic/verification/documents/${id}/versions/${v}/complete`} meta={{ title }} clinicMode invalidate={[[...clinicKeys.all(clinic.clinicId)]]} onUploaded={() => setTitle('')} />}
      </CardContent></Card>
    </div>
  );
}

function Inner() {
  const clinic = useClinic();
  const tab = useSearchParams().get('tab') ?? 'profile';
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<Overview>('/clinic/profile', { clinic: true }) });
  if (q.isLoading) return <CardSkeleton rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader title="Clinic settings" description={`Access tier: ${titleCase(q.data.entitlements.planCode)} · up to ${q.data.entitlements.maxBranches} branch(es), ${q.data.entitlements.maxDoctors} doctor(s)`} />
      <Tabs defaultValue={tab}>
        <TabsList><TabsTrigger value="profile">Profile</TabsTrigger><TabsTrigger value="rules">Appointment rules</TabsTrigger><TabsTrigger value="services">Services & prices</TabsTrigger><TabsTrigger value="verification">Verification</TabsTrigger>{clinic.can('clinic:settings.manage') && <TabsTrigger value="tier">Access tier</TabsTrigger>}</TabsList>
        <TabsContent value="profile"><Profile o={q.data} /></TabsContent>
        <TabsContent value="rules"><Rules o={q.data} /></TabsContent>
        <TabsContent value="services"><Services /></TabsContent>
        <TabsContent value="verification"><Verification o={q.data} /></TabsContent>
        {clinic.can('clinic:settings.manage') && <TabsContent value="tier"><ClinicAccessTier /></TabsContent>}
      </Tabs>
    </>
  );
}
export default function ClinicSettingsPage() {
  return <Suspense><Inner /></Suspense>;
}

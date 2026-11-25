'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { SlotPicker } from '@/components/appointments/slot-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { useSpecies } from '@/features/pets/hooks';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ClinicService } from '@/types/clinic';

export interface PatientRow { id: string; name: string; species: { name: string; code: string }; owner: { name: string | null; email: string; phone: string | null }; allergies: string[]; lastVisit: string | null; isDemo: boolean }

/** Patient search used by clinic staff, with inline registration of new patients and owners. */
export function PatientPicker({ value, onChange }: { value: PatientRow | null; onChange: (p: PatientRow | null) => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const species = useSpecies();
  const [q, setQ] = useState('');
  const [registering, setRegistering] = useState(false);
  const [reg, setReg] = useState({ email: '', firstName: '', lastName: '', phone: '', petName: '', speciesCode: 'DOG' });
  const res = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'patients', 'search', q), queryFn: () => api.list<PatientRow>('/clinic/patients', { clinic: true, query: { q: q || undefined, pageSize: 8 } }), enabled: !value && !registering });
  const create = useMutation({
    mutationFn: () => api.post<{ petId: string; ownerInvited: boolean }>('/clinic/patients', { owner: { email: reg.email, firstName: reg.firstName, lastName: reg.lastName, phone: reg.phone || undefined }, pet: { name: reg.petName, speciesCode: reg.speciesCode } }, { clinic: true }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: clinicKeys.sub(clinic.clinicId, 'patients') });
      toast.success(r.ownerInvited ? 'Patient registered. The owner was emailed to claim their account.' : 'Patient registered');
      onChange({ id: r.petId, name: reg.petName, species: { name: reg.speciesCode, code: reg.speciesCode }, owner: { name: `${reg.firstName} ${reg.lastName}`, email: reg.email, phone: reg.phone || null }, allergies: [], lastVisit: null, isDemo: false });
      setRegistering(false);
    },
  });
  if (value) return <div className="flex items-center justify-between rounded-lg border p-3 text-sm"><div><p className="font-medium">{value.name} <span className="text-muted-foreground">({value.species.name})</span></p><p className="text-xs text-muted-foreground">{value.owner.name} · {value.owner.email}</p></div><Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button></div>;
  if (registering) {
    const s = (k: keyof typeof reg) => (e: { target: { value: string } }) => setReg((r) => ({ ...r, [k]: e.target.value }));
    return (
      <form className="space-y-3 rounded-lg border p-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        {create.error && <InlineAlert tone="danger">{errorMessage(create.error)}</InlineAlert>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Owner email" htmlFor="r-email" required><Input id="r-email" type="email" required value={reg.email} onChange={s('email')} /></Field>
          <Field label="Owner phone" htmlFor="r-phone"><Input id="r-phone" value={reg.phone} onChange={s('phone')} /></Field>
          <Field label="First name" htmlFor="r-fn" required><Input id="r-fn" required value={reg.firstName} onChange={s('firstName')} /></Field>
          <Field label="Last name" htmlFor="r-ln" required><Input id="r-ln" required value={reg.lastName} onChange={s('lastName')} /></Field>
          <Field label="Pet name" htmlFor="r-pet" required><Input id="r-pet" required value={reg.petName} onChange={s('petName')} /></Field>
          <Field label="Species" htmlFor="r-sp"><Select id="r-sp" value={reg.speciesCode} onChange={s('speciesCode')}>{species.data?.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</Select></Field>
        </div>
        <p className="text-xs text-muted-foreground">Existing PetCare owners are matched by email. New owners get an email to claim their account and control sharing.</p>
        <div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={() => setRegistering(false)}>Back to search</Button><Button type="submit" size="sm" loading={create.isPending}>Register patient</Button></div>
      </form>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search patients by pet, owner, email or microchip" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search patients" /></div>
      <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border">
        {res.data?.data.map((p) => <li key={p.id}><button type="button" onClick={() => onChange(p)} className="w-full px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer"><span className="font-medium">{p.name}</span> <span className="text-muted-foreground">({p.species.name}) · {p.owner.name ?? p.owner.email}</span></button></li>)}
        {res.data && !res.data.data.length && <li className="px-3 py-3 text-sm text-muted-foreground">No patients found.</li>}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={() => setRegistering(true)}><UserPlus /> Register new patient</Button>
    </div>
  );
}

export function NewClinicAppointment({ onClose }: { onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<{ branches: { id: string; name: string }[] }>('/clinic/profile', { clinic: true }) });
  const services = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'services'), queryFn: () => api.get<ClinicService[]>('/clinic/services', { clinic: true }) });
  const doctors = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'doctors'), queryFn: () => api.get<{ id: string; displayName: string; isActive: boolean }[]>('/clinic/doctors', { clinic: true }) });
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const [branchId, setBranchId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const branch = branchId || profile.data?.branches[0]?.id || '';
  const save = useMutation({
    mutationFn: () => api.post('/clinic/appointments', { petId: patient!.id, branchId: branch, serviceId, doctorId, startAt: slot, reason: reason || undefined }, { clinic: true }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Appointment created and confirmed'); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl" title="New appointment" description="Created by staff and confirmed immediately. The owner is notified.">
        <div className="space-y-4">
          <PatientPicker value={patient} onChange={setPatient} />
          <div className="grid gap-3 sm:grid-cols-3">
            {(profile.data?.branches.length ?? 0) > 1 && <Field label="Branch" htmlFor="n-br"><Select id="n-br" value={branch} onChange={(e) => setBranchId(e.target.value)}>{profile.data?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
            <Field label="Service" htmlFor="n-sv"><Select id="n-sv" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setSlot(null); }}><option value="">Select…</option>{services.data?.filter((s) => s.isActive !== false).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} min)</option>)}</Select></Field>
            <Field label="Doctor" htmlFor="n-dr"><Select id="n-dr" value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setSlot(null); }}><option value="">Select…</option>{doctors.data?.filter((d) => d.isActive).map((d) => <option key={d.id} value={d.id}>{d.displayName}</option>)}</Select></Field>
          </div>
          {branch && serviceId && doctorId && <SlotPicker clinicId={clinic.clinicId} branchId={branch} serviceId={serviceId} doctorId={doctorId} value={slot} onChange={(s) => setSlot(s.startAt)} />}
          <Field label="Reason" htmlFor="n-rs"><Textarea id="n-rs" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!patient || !slot} loading={save.isPending} onClick={() => save.mutate()} className={cn(!patient && 'opacity-60')}>Create appointment</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Checkbox } from '@/components/ui/switch';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { ME_KEY } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { titleCase } from '@/lib/utils';

const ROLES = [['CLINIC_ADMIN', 'Clinic administrator'], ['VETERINARIAN', 'Veterinarian'], ['RECEPTIONIST', 'Receptionist'], ['VETERINARY_NURSE', 'Veterinary nurse'], ['LAB_TECHNICIAN', 'Lab technician'], ['PHARMACIST', 'Pharmacist']] as const;
interface Member { id: string; userId: string; email: string; name: string; roles: string[]; title: string | null; status: string; branch: { id: string; name: string } | null }

function MemberDialog({ member, branches, onClose }: { member?: Member; branches: { id: string; name: string }[]; onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<string[]>(member?.roles ?? ['RECEPTIONIST']);
  const [branchId, setBranchId] = useState(member?.branch?.id ?? '');
  const [title, setTitle] = useState(member?.title ?? '');
  const save = useMutation({
    mutationFn: () => member ? api.patch(`/clinic/staff/${member.id}`, { roles, branchId: branchId || null, title: title || undefined }, { clinic: true }) : api.post('/clinic/staff', { email, roles, branchId: branchId || undefined, title: title || undefined }, { clinic: true }),
    meta: { silent: true },
    onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); qc.invalidateQueries({ queryKey: ME_KEY }); toast.success(member ? 'Roles updated' : 'Team member added'); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title={member ? `Edit ${member.name}` : 'Add team member'} description="Each role grants only the access it needs; receptionists don’t see clinical records.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (roles.length) save.mutate(); }}>
        {save.error && <InlineAlert tone="danger">{errorMessage(save.error)}</InlineAlert>}
        {!member && <Field label="Email of their PetCare account" htmlFor="st-email"><Input id="st-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>}
        <fieldset><legend className="mb-1.5 text-sm font-medium">Roles</legend><div className="grid gap-1.5 sm:grid-cols-2">{ROLES.map(([r, l]) => <label key={r} className="flex items-center gap-2 text-sm"><Checkbox checked={roles.includes(r)} onCheckedChange={(c) => setRoles((x) => (c === true ? [...x, r] : x.filter((y) => y !== r)))} />{l}</label>)}</div></fieldset>
        <Field label="Branch access" htmlFor="st-br"><Select id="st-br" value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}</Select></Field>
        <Field label="Job title" htmlFor="st-title"><Input id="st-title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={save.isPending} disabled={!roles.length}>Save</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

export default function StaffPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'staff'), queryFn: () => api.get<Member[]>('/clinic/staff', { clinic: true }) });
  const profile = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<{ branches: { id: string; name: string }[] }>('/clinic/profile', { clinic: true }) });
  const [dialog, setDialog] = useState<Member | 'new' | null>(null);
  const status = useMutation({ mutationFn: (m: Member) => api.patch(`/clinic/staff/${m.id}`, { status: m.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' }, { clinic: true }), onSuccess: () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }) });
  return (
    <>
      <PageHeader title="Staff" description="Doctors, receptionists, nurses, lab technicians and pharmacists." actions={<Button onClick={() => setDialog('new')}><UserPlus /> Add member</Button>} />
      {staff.isLoading ? <CardSkeleton rows={5} /> : staff.isError ? <ErrorState error={staff.error} onRetry={() => staff.refetch()} /> : (
        <Card><Table><THead><TR><TH>Name</TH><TH>Roles</TH><TH>Branch</TH><TH>Status</TH><TH /></TR></THead><TBody>
          {staff.data?.map((m) => <TR key={m.id}><TD className="font-medium">{m.name}<span className="block text-xs text-muted-foreground">{m.email}{m.title ? ` · ${m.title}` : ''}</span></TD><TD className="text-xs">{m.roles.map(titleCase).join(', ')}</TD><TD>{m.branch?.name ?? 'All'}</TD><TD><StatusBadge status={m.status} /></TD><TD className="text-right"><Button size="sm" variant="ghost" onClick={() => setDialog(m)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => status.mutate(m)}>{m.status === 'ACTIVE' ? 'Disable' : 'Enable'}</Button></TD></TR>)}
        </TBody></Table></Card>
      )}
      {dialog && <MemberDialog member={dialog === 'new' ? undefined : dialog} branches={profile.data?.branches ?? []} onClose={() => setDialog(null)} />}
    </>
  );
}

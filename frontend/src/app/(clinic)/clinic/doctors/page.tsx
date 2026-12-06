'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { localToIso, QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { DAY_NAMES } from '@/types/clinic';

interface Row { branchId: string; dayOfWeek: number; startTime: string; endTime: string; breakStart?: string | null; breakEnd?: string | null; slotMinutes: number }
interface Doctor {
  id: string; displayName: string; bio: string | null; qualifications: string[]; experienceYears: number | null; languages: string[]; consultationTypes: string[]; speciesTreated: string[]; acceptsOnlineBooking: boolean; isActive: boolean;
  specializations: { name: string }[]; credentials: { id: string; type: string; title: string; licenseNumber: string | null; country: string | null; status: string }[];
  schedules: (Row & { id: string; branch: { id: string; name: string } })[]; leaves: { id: string; startAt: string; endAt: string; reason: string | null }[];
}

function ScheduleEditor({ d, branches, onClose }: { d: Doctor; branches: { id: string; name: string }[]; onClose: () => void }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>(d.schedules.map(({ branchId, dayOfWeek, startTime, endTime, breakStart, breakEnd, slotMinutes }) => ({ branchId, dayOfWeek, startTime, endTime, breakStart, breakEnd, slotMinutes })));
  const save = useMutation({ mutationFn: () => api.put(`/clinic/doctors/${d.id}/schedule`, { rows: rows.map((r) => ({ ...r, breakStart: r.breakStart || undefined, breakEnd: r.breakEnd || undefined })) }, { clinic: true }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Schedule saved; availability updated'); onClose(); } });
  const upd = (i: number, p: Partial<Row>) => setRows((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-3xl" title={`Weekly schedule · ${d.displayName}`} description="Bookable slots are generated from these blocks within branch opening hours.">
      {save.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(save.error)}</InlineAlert>}
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
            <Select className="w-32" value={r.dayOfWeek} onChange={(e) => upd(i, { dayOfWeek: Number(e.target.value) })} aria-label="Day">{DAY_NAMES.map((n, k) => <option key={k} value={k}>{n}</option>)}</Select>
            <Select className="w-40" value={r.branchId} onChange={(e) => upd(i, { branchId: e.target.value })} aria-label="Branch">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
            <Input type="time" className="w-28" value={r.startTime} onChange={(e) => upd(i, { startTime: e.target.value })} aria-label="Start" />–<Input type="time" className="w-28" value={r.endTime} onChange={(e) => upd(i, { endTime: e.target.value })} aria-label="End" />
            <span className="text-xs text-muted-foreground">Break</span><Input type="time" className="w-28" value={r.breakStart ?? ''} onChange={(e) => upd(i, { breakStart: e.target.value })} aria-label="Break start" />–<Input type="time" className="w-28" value={r.breakEnd ?? ''} onChange={(e) => upd(i, { breakEnd: e.target.value })} aria-label="Break end" />
            <Select className="w-24" value={r.slotMinutes} onChange={(e) => upd(i, { slotMinutes: Number(e.target.value) })} aria-label="Slot interval">{[5, 10, 15, 20, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}</Select>
            <Button size="icon" variant="ghost" aria-label="Remove block" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        <Button size="sm" variant="outline" disabled={!branches.length} onClick={() => setRows((x) => [...x, { branchId: branches[0].id, dayOfWeek: 1, startTime: '09:00', endTime: '17:00', breakStart: '13:00', breakEnd: '14:00', slotMinutes: 15 }])}><Plus /> Add block</Button>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => save.mutate()} loading={save.isPending}>Save schedule</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

export default function DoctorsAdminPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const key = clinicKeys.sub(clinic.clinicId, 'doctors');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Doctor[]>('/clinic/doctors', { clinic: true }) });
  const profile = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<{ branches: { id: string; name: string }[] }>('/clinic/profile', { clinic: true }) });
  const [dialog, setDialog] = useState<{ kind: 'profile' | 'schedule' | 'leave' | 'credential'; d?: Doctor } | null>(null);
  const inv = () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) });
  const delLeave = useMutation({ mutationFn: (v: { d: string; l: string }) => api.delete(`/clinic/doctors/${v.d}/leave/${v.l}`, { clinic: true }), onSuccess: inv });
  const { ask, dialog: confirmDialog } = useConfirm();
  const d = dialog?.d;
  const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
  return (
    <>
      {confirmDialog}
      <PageHeader title="Doctors & schedules" description="Profiles shown to owners, working hours, leave and credentials." actions={<Button onClick={() => setDialog({ kind: 'profile' })}><Plus /> Doctor</Button>} />
      {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="No doctors yet" description="Add a veterinarian staff member, or create a doctor profile." /> : (
        <div className="grid gap-4 lg:grid-cols-2">{q.data.map((doc) => (
          <Card key={doc.id} className={doc.isActive ? '' : 'opacity-60'}>
            <CardHeader><div><CardTitle>{doc.displayName} {!doc.acceptsOnlineBooking && <Badge className="ml-1">Online booking off</Badge>} {!doc.isActive && <Badge>Inactive</Badge>}</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">{doc.specializations.map((s) => s.name).join(', ') || 'General practice'} · {doc.consultationTypes.map(titleCase).join(', ')}</p></div><Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'profile', d: doc })}>Edit</Button></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div><div className="mb-1 flex items-center justify-between"><p className="text-xs font-semibold">Weekly schedule</p><Button size="sm" variant="link" className="h-auto px-0" onClick={() => setDialog({ kind: 'schedule', d: doc })}>Edit schedule</Button></div>
                {!doc.schedules.length ? <p className="text-muted-foreground">No schedule. This doctor has no bookable slots.</p> : <ul className="grid gap-0.5 text-xs sm:grid-cols-2">{doc.schedules.map((s) => <li key={s.id}>{DAY_NAMES[s.dayOfWeek].slice(0, 3)} {s.startTime}–{s.endTime}{s.breakStart ? ` (break ${s.breakStart}–${s.breakEnd})` : ''} · {s.branch.name}</li>)}</ul>}</div>
              <div><div className="mb-1 flex items-center justify-between"><p className="text-xs font-semibold">Upcoming leave</p><Button size="sm" variant="link" className="h-auto px-0" onClick={() => setDialog({ kind: 'leave', d: doc })}>Add leave</Button></div>
                {doc.leaves.map((l) => <div key={l.id} className="flex items-center justify-between text-xs"><span>{fmtDateTime(l.startAt)} → {fmtDateTime(l.endAt)}{l.reason ? ` · ${l.reason}` : ''}</span><Button size="icon" variant="ghost" aria-label="Remove leave" onClick={() => ask({ title: 'Remove this leave?', description: 'The doctor becomes bookable again for this period.', confirmLabel: 'Remove', run: () => delLeave.mutateAsync({ d: doc.id, l: l.id }) })}><Trash2 /></Button></div>)}{!doc.leaves.length && <p className="text-xs text-muted-foreground">None.</p>}</div>
              <div><div className="mb-1 flex items-center justify-between"><p className="text-xs font-semibold">Credentials</p><Button size="sm" variant="link" className="h-auto px-0" onClick={() => setDialog({ kind: 'credential', d: doc })}>Submit credential</Button></div>
                {doc.credentials.map((c) => <div key={c.id} className="flex items-center justify-between text-xs"><span>{c.title}{c.licenseNumber ? ` · ${c.licenseNumber}` : ''}{c.country ? ` (${c.country})` : ''}</span><StatusBadge status={c.status} /></div>)}{!doc.credentials.length && <p className="text-xs text-muted-foreground">Licenses are shown as verified only after PetCare review.</p>}</div>
            </CardContent>
          </Card>
        ))}</div>
      )}
      {dialog?.kind === 'schedule' && d && <ScheduleEditor d={d} branches={profile.data?.branches ?? []} onClose={() => setDialog(null)} />}
      <QuickFormDialog key={`p-${d?.id ?? 'new'}`} open={dialog?.kind === 'profile'} onOpenChange={(o) => !o && setDialog(null)} title={d ? `Edit ${d.displayName}` : 'New doctor profile'}
        fields={[{ name: 'displayName', label: 'Display name', required: true, defaultValue: d?.displayName }, { name: 'specializations', label: 'Specializations (comma separated)', defaultValue: d?.specializations.map((s) => s.name).join(', ') }, { name: 'qualifications', label: 'Qualifications', defaultValue: d?.qualifications.join(', ') }, { name: 'experienceYears', label: 'Years of experience', type: 'number', defaultValue: d?.experienceYears != null ? String(d.experienceYears) : '' }, { name: 'languages', label: 'Languages', defaultValue: d?.languages.join(', ') }, { name: 'species', label: 'Species treated (codes)', defaultValue: d?.speciesTreated.join(', ') ?? 'DOG, CAT' }, { name: 'virtual', label: 'Offers video consultations', type: 'checkbox', defaultValue: String(d?.consultationTypes.includes('VIRTUAL') ?? false) }, { name: 'online', label: 'Accepts online booking', type: 'checkbox', defaultValue: String(d?.acceptsOnlineBooking ?? true) }, { name: 'active', label: 'Active', type: 'checkbox', defaultValue: String(d?.isActive ?? true) }, { name: 'bio', label: 'Bio', type: 'textarea', defaultValue: d?.bio ?? '' }]}
        onSubmit={async (v) => {
          const body = { displayName: v.displayName, specializations: list(v.specializations), qualifications: list(v.qualifications), experienceYears: v.experienceYears ? Number(v.experienceYears) : undefined, languages: list(v.languages), speciesTreated: list(v.species).map((x) => x.toUpperCase()), consultationTypes: v.virtual === 'true' ? ['IN_PERSON', 'VIRTUAL'] : ['IN_PERSON'], acceptsOnlineBooking: v.online === 'true', isActive: v.active === 'true', bio: v.bio || undefined };
          if (d) await api.patch(`/clinic/doctors/${d.id}`, body, { clinic: true }); else await api.post('/clinic/doctors', body, { clinic: true });
          inv(); toast.success('Doctor saved');
        }} />
      <QuickFormDialog open={dialog?.kind === 'leave'} onOpenChange={(o) => !o && setDialog(null)} title="Add leave" description="Slots during leave are removed. Existing bookings are not cancelled automatically; you’ll see how many are affected." fields={[{ name: 'startAt', label: 'From', type: 'datetime-local', required: true }, { name: 'endAt', label: 'Until', type: 'datetime-local', required: true }, { name: 'reason', label: 'Reason' }]}
        onSubmit={async (v) => { const r = await api.post<{ conflictingAppointments: number }>(`/clinic/doctors/${d!.id}/leave`, { startAt: localToIso(v.startAt), endAt: localToIso(v.endAt), reason: v.reason || undefined }, { clinic: true }); inv(); if (r.conflictingAppointments) toast.warning(`${r.conflictingAppointments} existing appointment(s) fall in this period. Reschedule them from Appointments.`); else toast.success('Leave added'); }} />
      <QuickFormDialog open={dialog?.kind === 'credential'} onOpenChange={(o) => !o && setDialog(null)} title="Submit credential for verification" fields={[{ name: 'type', label: 'Type', type: 'select', required: true, defaultValue: 'LICENSE', options: [['LICENSE', 'License / registration'], ['DEGREE', 'Degree'], ['CERTIFICATION', 'Certification']] }, { name: 'title', label: 'Title', required: true }, { name: 'issuingAuthority', label: 'Issuing authority' }, { name: 'licenseNumber', label: 'Number' }, { name: 'country', label: 'Country (2 letters)' }, { name: 'validUntil', label: 'Valid until', type: 'date' }]}
        onSubmit={async (v) => { await api.post(`/clinic/doctors/${d!.id}/credentials`, { type: v.type, title: v.title, issuingAuthority: v.issuingAuthority || undefined, licenseNumber: v.licenseNumber || undefined, country: v.country || undefined, validUntil: v.validUntil || undefined }, { clinic: true }); inv(); toast.success('Submitted for PetCare review'); }} />
    </>
  );
}

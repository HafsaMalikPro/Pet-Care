'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { api } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import { DAY_NAMES, type Branch } from '@/types/clinic';

interface Overview { branches: Branch[]; holidays: { id: string; date: string; name: string; branchId: string | null }[]; departments: { id: string; name: string }[] }
const TIMEZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];

function Hours({ b }: { b: Branch }) {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [days, setDays] = useState(() => Array.from({ length: 7 }, (_, d) => { const h = b.openingHours.find((x) => x.dayOfWeek === d); return { dayOfWeek: d, isClosed: h?.isClosed ?? true, opensAt: h?.opensAt ?? '09:00', closesAt: h?.closesAt ?? '17:00' }; }));
  const save = useMutation({ mutationFn: () => api.put(`/clinic/branches/${b.id}/opening-hours`, { days: days.map((d) => (d.isClosed ? { dayOfWeek: d.dayOfWeek, isClosed: true } : d)) }, { clinic: true }), onSuccess: () => { qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) }); toast.success('Opening hours saved'); } });
  const upd = (i: number, p: Partial<(typeof days)[number]>) => setDays((x) => x.map((d, j) => (j === i ? { ...d, ...p } : d)));
  return (
    <div className="space-y-2">
      {[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = days[i]; return (
        <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-24">{DAY_NAMES[i]}</span>
          <label className="flex items-center gap-1.5 text-xs"><Checkbox checked={!d.isClosed} onCheckedChange={(c) => upd(i, { isClosed: c !== true })} /> Open</label>
          {!d.isClosed && <><Input type="time" className="w-28" value={d.opensAt} onChange={(e) => upd(i, { opensAt: e.target.value })} aria-label={`${DAY_NAMES[i]} opens`} /><span>–</span><Input type="time" className="w-28" value={d.closesAt} onChange={(e) => upd(i, { closesAt: e.target.value })} aria-label={`${DAY_NAMES[i]} closes`} /></>}
        </div>
      ); })}
      <Button size="sm" onClick={() => save.mutate()} loading={save.isPending}>Save hours</Button>
    </div>
  );
}

export default function BranchesPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: clinicKeys.sub(clinic.clinicId, 'profile'), queryFn: () => api.get<Overview>('/clinic/profile', { clinic: true }) });
  const [dialog, setDialog] = useState<'branch' | 'holiday' | 'dept' | null>(null);
  const [editBranch, setEditBranch] = useState<Branch | null>(null);
  const inv = () => qc.invalidateQueries({ queryKey: clinicKeys.all(clinic.clinicId) });
  const delHoliday = useMutation({ mutationFn: (id: string) => api.delete(`/clinic/holidays/${id}`, { clinic: true }), onSuccess: inv });
  const delDept = useMutation({ mutationFn: (id: string) => api.delete(`/clinic/departments/${id}`, { clinic: true }), onSuccess: inv });
  const { ask, dialog: confirmDialog } = useConfirm();
  if (q.isLoading) return <CardSkeleton rows={5} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const b0 = editBranch;
  return (
    <>
      {confirmDialog}
      <PageHeader title="Branches, hours & holidays" actions={<Button onClick={() => { setEditBranch(null); setDialog('branch'); }}><Plus /> Branch</Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data.branches.map((b) => (
          <Card key={b.id}><CardHeader><div><CardTitle>{b.name} {b.isMain && <Badge tone="primary" className="ml-1">Main</Badge>} {!b.isActive && <Badge>Inactive</Badge>}</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">{b.addressLine1}, {b.city} · {b.timezone}{b.latitude == null ? ' · location not found' : ''}</p></div><Button size="sm" variant="ghost" onClick={() => { setEditBranch(b); setDialog('branch'); }}>Edit</Button></CardHeader>
            <CardContent><Hours b={b} /></CardContent></Card>
        ))}
        <Card><CardHeader><CardTitle>Holidays & closures</CardTitle><Button size="sm" variant="ghost" onClick={() => setDialog('holiday')}><Plus /></Button></CardHeader><CardContent>
          {!q.data.holidays.length ? <p className="text-sm text-muted-foreground">No upcoming closures. Closed days are removed from online availability.</p> : <ul className="divide-y text-sm">{q.data.holidays.map((h) => <li key={h.id} className="flex items-center justify-between py-2"><span>{fmtDay(h.date)} · {h.name}{h.branchId ? ` (${q.data.branches.find((b) => b.id === h.branchId)?.name})` : ' (all branches)'}</span><Button size="icon" variant="ghost" aria-label="Remove" onClick={() => ask({ title: 'Remove this closure?', description: 'Online booking reopens for this day if the branch is normally open.', confirmLabel: 'Remove', run: () => delHoliday.mutateAsync(h.id) })}><Trash2 /></Button></li>)}</ul>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Departments</CardTitle><Button size="sm" variant="ghost" onClick={() => setDialog('dept')}><Plus /></Button></CardHeader><CardContent className="flex flex-wrap gap-2">
          {q.data.departments.map((d) => <Badge key={d.id} className="gap-1">{d.name}<button aria-label={`Remove ${d.name}`} onClick={() => ask({ title: `Remove the ${d.name} department?`, confirmLabel: 'Remove', run: () => delDept.mutateAsync(d.id) })}>×</button></Badge>)}{!q.data.departments.length && <p className="text-sm text-muted-foreground">None.</p>}
        </CardContent></Card>
      </div>
      <QuickFormDialog key={b0?.id ?? 'new'} open={dialog === 'branch'} onOpenChange={(o) => !o && setDialog(null)} title={b0 ? 'Edit branch' : 'New branch'}
        fields={[{ name: 'name', label: 'Name', required: true, defaultValue: b0?.name }, { name: 'addressLine1', label: 'Street address', required: true, defaultValue: b0?.addressLine1 }, { name: 'city', label: 'City', required: true, defaultValue: b0?.city }, { name: 'postalCode', label: 'Postal code', defaultValue: b0?.postalCode ?? '' }, { name: 'country', label: 'Country (2 letters)', required: true, defaultValue: b0?.country }, { name: 'timezone', label: 'Timezone', type: 'select', required: true, defaultValue: b0?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, options: TIMEZONES.map((t) => [t, t]) }, { name: 'phone', label: 'Phone', defaultValue: b0?.phone ?? '' }, { name: 'emergencyAvailable', label: 'Emergency care', type: 'checkbox', defaultValue: String(b0?.emergencyAvailable ?? false) }, ...(b0 && !b0.isMain ? [{ name: 'isActive', label: 'Active', type: 'checkbox' as const, defaultValue: String(b0.isActive) }] : [])]}
        onSubmit={async (v) => {
          const body = { name: v.name, addressLine1: v.addressLine1, city: v.city, postalCode: v.postalCode || undefined, country: v.country.toUpperCase(), timezone: v.timezone, phone: v.phone || undefined, emergencyAvailable: v.emergencyAvailable === 'true', ...(v.isActive ? { isActive: v.isActive === 'true' } : {}) };
          if (b0) await api.patch(`/clinic/branches/${b0.id}`, body, { clinic: true }); else await api.post('/clinic/branches', body, { clinic: true });
          inv(); toast.success('Branch saved');
        }} />
      <QuickFormDialog open={dialog === 'holiday'} onOpenChange={(o) => !o && setDialog(null)} title="Add closure" fields={[{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'name', label: 'Reason', required: true }, { name: 'branchId', label: 'Branch', type: 'select', options: [['', 'All branches'], ...q.data.branches.map((b) => [b.id, b.name] as [string, string])] }]}
        onSubmit={async (v) => { await api.post('/clinic/holidays', { date: v.date, name: v.name, branchId: v.branchId || undefined }, { clinic: true }); inv(); toast.success('Closure added; availability updated'); }} />
      <QuickFormDialog open={dialog === 'dept'} onOpenChange={(o) => !o && setDialog(null)} title="Add department" fields={[{ name: 'name', label: 'Name', required: true }]} onSubmit={async (v) => { await api.post('/clinic/departments', { name: v.name }, { clinic: true }); inv(); }} />
    </>
  );
}

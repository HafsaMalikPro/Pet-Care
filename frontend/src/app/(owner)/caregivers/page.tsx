'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSession } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, fromNow } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import { type CareCalendar, type Household, HOUSEHOLD_ROLES, PET_PERMISSIONS, TASKS } from '@/types/household';

const PRESETS: Record<string, string[]> = {
  HOUSEHOLD_MEMBER: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS', 'BOOK_APPOINTMENTS'],
  CAREGIVER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS'],
  PET_SITTER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS'],
  GROOMER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS'],
  PET_OWNER: [],
};
const roleLabel = (r: string) => HOUSEHOLD_ROLES.find(([v]) => v === r)?.[1] ?? titleCase(r);

function PermissionPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return <div className="grid gap-1.5 sm:grid-cols-2">{PET_PERMISSIONS.map(([code, label]) => <label key={code} className="flex items-center gap-2 text-sm"><Checkbox checked={value.includes(code)} onCheckedChange={(c) => onChange(c === true ? [...value, code] : value.filter((x) => x !== code))} />{label}</label>)}</div>;
}

function InviteDialog({ h, onClose }: { h: Household; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ email: '', role: 'CAREGIVER', petIds: [] as string[], permissions: PRESETS.CAREGIVER, until: '' });
  const send = useMutation({
    mutationFn: () => api.post(`/households/${h.id}/invitations`, { email: v.email, role: v.role, petIds: v.role === 'PET_OWNER' ? [] : v.petIds, permissions: v.role === 'PET_OWNER' ? undefined : v.permissions, accessExpiresAt: v.until ? new Date(`${v.until}T23:59:59`).toISOString() : undefined }),
    meta: { silent: true },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['households'] }); toast.success(`Invitation sent to ${v.email}`); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title="Invite someone to help" description="They sign in with their own PetCare account. No passwords are shared, and you can change or end their access at any time.">
      {send.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(send.error)}</InlineAlert>}
      <div className="space-y-3">
        <Field label="Email" htmlFor="iv-email"><Input id="iv-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Role" htmlFor="iv-role"><Select id="iv-role" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value, permissions: PRESETS[e.target.value] ?? [] })}>{HOUSEHOLD_ROLES.map(([r, l]) => <option key={r} value={r}>{l}</option>)}</Select></Field>
        {v.role === 'PET_OWNER' ? <InlineAlert>Co-owners have full access to every pet in this household, including sharing and archiving.</InlineAlert> : <>
          <div><p className="mb-1.5 text-sm font-medium">Pets</p><div className="flex flex-wrap gap-3">{h.pets.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><Checkbox checked={v.petIds.includes(p.id)} onCheckedChange={(c) => setV({ ...v, petIds: c === true ? [...v.petIds, p.id] : v.petIds.filter((x) => x !== p.id) })} />{p.name}</label>)}</div></div>
          <div><p className="mb-1.5 text-sm font-medium">What they can do</p><PermissionPicker value={v.permissions} onChange={(permissions) => setV({ ...v, permissions })} /></div>
          <Field label="Access ends (optional)" htmlFor="iv-until" hint="Useful for a pet sitter while you’re away."><Input id="iv-until" type="date" value={v.until} onChange={(e) => setV({ ...v, until: e.target.value })} /></Field>
        </>}
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={send.isPending} disabled={!v.email || (v.role !== 'PET_OWNER' && (!v.petIds.length || !v.permissions.length))} onClick={() => send.mutate()}>Send invitation</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function GrantDialog({ h, petId, userId, onClose }: { h: Household; petId: string; userId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const pet = h.pets.find((p) => p.id === petId)!;
  const g = pet.accessGrants.find((x) => x.userId === userId);
  const [perms, setPerms] = useState<string[]>(g?.permissions ?? []);
  const [until, setUntil] = useState(g?.expiresAt?.slice(0, 10) ?? '');
  const save = useMutation({ mutationFn: () => api.put(`/pets/${petId}/access/${userId}`, { permissions: perms, expiresAt: until ? new Date(`${until}T23:59:59`).toISOString() : null }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: ['households'] }); toast.success(perms.length ? 'Access updated' : 'Access revoked'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title={`Access to ${pet.name}`} description={`For ${h.members.find((m) => m.userId === userId)?.name}. Clear every box to revoke access to this pet.`}>
      {save.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(save.error)}</InlineAlert>}
      <PermissionPicker value={perms} onChange={setPerms} />
      <Field className="mt-3" label="Access ends (optional)" htmlFor="gr-until"><Input id="gr-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} variant={perms.length ? 'default' : 'danger'} onClick={() => save.mutate()}>{perms.length ? 'Save access' : 'Revoke access'}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function AssignDialog({ h, onClose }: { h: Household; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ petId: h.pets[0]?.id ?? '', userId: h.members[0]?.userId ?? '', taskType: 'FEEDING', schedule: '' });
  const save = useMutation({ mutationFn: () => api.post(`/pets/${v.petId}/care-assignments`, { userId: v.userId, taskType: v.taskType, schedule: v.schedule || undefined }), meta: { silent: true }, onSuccess: () => { qc.invalidateQueries({ queryKey: ['households'] }); toast.success('Task assigned'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title="Assign a care task" description="The assignee is notified and sees it on the shared care calendar.">
      {save.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(save.error)}</InlineAlert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Pet" htmlFor="as-pet"><Select id="as-pet" value={v.petId} onChange={(e) => setV({ ...v, petId: e.target.value })}>{h.pets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label="Person" htmlFor="as-user"><Select id="as-user" value={v.userId} onChange={(e) => setV({ ...v, userId: e.target.value })}>{h.members.filter((m) => m.status === 'ACTIVE').map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select></Field>
        <Field label="Task" htmlFor="as-task"><Select id="as-task" value={v.taskType} onChange={(e) => setV({ ...v, taskType: e.target.value })}>{TASKS.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</Select></Field>
        <Field label="When (optional)" htmlFor="as-sched"><Input id="as-sched" placeholder="e.g. Weekday mornings" value={v.schedule} onChange={(e) => setV({ ...v, schedule: e.target.value })} /></Field>
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!v.petId || !v.userId} onClick={() => save.mutate()}>Assign</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

function HouseholdView({ h }: { h: Household }) {
  const qc = useQueryClient();
  const { me } = useSession();
  const owner = h.myRole === 'PET_OWNER';
  const [dialog, setDialog] = useState<null | { kind: 'invite' } | { kind: 'assign' } | { kind: 'grant'; petId: string; userId: string } | { kind: 'remove'; userId: string; name: string } | { kind: 'rename' }>(null);
  const cal = useQuery({ queryKey: ['households', h.id, 'calendar'], queryFn: () => api.get<CareCalendar>(`/households/${h.id}/care-calendar`, { query: { days: 7 } }) });
  const activity = useQuery({ queryKey: ['households', h.id, 'activity'], queryFn: () => api.get<{ at: string; pet: string; by: string | null; text: string }[]>(`/households/${h.id}/activity`) });
  const inv = () => qc.invalidateQueries({ queryKey: ['households'] });
  const revokeInvite = useMutation({ mutationFn: (id: string) => api.delete(`/household-invitations/${id}`), onSuccess: () => { inv(); toast.success('Invitation cancelled'); } });
  const unassign = useMutation({ mutationFn: (id: string) => api.delete(`/care-assignments/${id}`), onSuccess: inv });
  const remove = useMutation({ mutationFn: (userId: string) => api.delete(`/households/${h.id}/members/${userId}`), onSuccess: () => { inv(); setDialog(null); toast.success('Access removed immediately'); } });
  const memberName = (id: string) => h.members.find((m) => m.userId === id)?.name ?? 'Former member';
  const others = h.members.filter((m) => m.userId !== me?.id && m.status === 'ACTIVE');
  return (
    <>
    {dialog?.kind === 'rename' && <QuickFormDialog open onOpenChange={(o) => !o && setDialog(null)} title="Rename household" fields={[{ name: 'name', label: 'Name', required: true, defaultValue: h.name }]}
      onSubmit={async (v) => { await api.patch(`/households/${h.id}`, { name: v.name.trim() }); inv(); toast.success('Household renamed'); }} />}
    <Tabs defaultValue="people">
      <TabsList><TabsTrigger value="people">People & access</TabsTrigger><TabsTrigger value="calendar">Care calendar</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger></TabsList>
      <TabsContent value="people" className="space-y-4">
        {owner && <div className="flex gap-2"><Button onClick={() => setDialog({ kind: 'invite' })}><UserPlus /> Invite</Button><Button variant="ghost" onClick={() => setDialog({ kind: 'rename' })}>Rename household</Button><Button variant="outline" onClick={() => setDialog({ kind: 'assign' })} disabled={!h.pets.length}>Assign task</Button></div>}
        <Card><CardHeader><CardTitle>Members</CardTitle></CardHeader><CardContent>
          <ul className="divide-y text-sm">{h.members.filter((m) => m.status === 'ACTIVE').map((m) => (
            <li key={m.userId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{m.name}{m.userId === me?.id ? ' (you)' : ''} <Badge tone={m.role === 'PET_OWNER' ? 'primary' : 'neutral'}>{roleLabel(m.role)}</Badge></p><p className="text-xs text-muted-foreground">{m.email} · since {fmtDate(m.since)}</p></div>
                {owner && m.userId !== me?.id && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'remove', userId: m.userId, name: m.name })}>Remove</Button>}</div>
              {m.role !== 'PET_OWNER' && <ul className="mt-2 space-y-1">{h.pets.map((p) => {
                const g = p.accessGrants.find((x) => x.userId === m.userId);
                const tasks = p.careAssignments.filter((a) => a.userId === m.userId);
                return <li key={p.id} className="flex flex-wrap items-center gap-2 text-xs"><span className="w-24 font-medium">{p.name}</span>{g && !g.expired ? <span className="text-muted-foreground">{g.permissions.map((c) => PET_PERMISSIONS.find(([x]) => x === c)?.[1] ?? c).join(', ')}{g.expiresAt ? ` · until ${fmtDate(g.expiresAt)}` : ''}</span> : <span className="text-muted-foreground">{g?.expired ? 'Access expired' : 'No access'}</span>}
                  {tasks.map((t) => <Badge key={t.id} tone="accent">{titleCase(t.taskType)}{owner && <button className="ml-1 cursor-pointer" aria-label="Remove task" onClick={() => unassign.mutate(t.id)}>×</button>}</Badge>)}
                  {owner && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'grant', petId: p.id, userId: m.userId })}>Edit</Button>}</li>;
              })}</ul>}
            </li>
          ))}</ul>
          {!others.length && <p className="pt-2 text-sm text-muted-foreground">Only you so far. Invite family, a sitter or a walker so everyone sees the same schedule.</p>}
        </CardContent></Card>
        {owner && !!h.invitations.length && <Card><CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader><CardContent><ul className="divide-y text-sm">{h.invitations.map((i) => <li key={i.id} className="flex items-center justify-between py-2"><span>{i.email} · {roleLabel(i.role)}<span className="block text-xs text-muted-foreground">sent {fromNow(i.createdAt)} · expires {fmtDate(i.expiresAt)}</span></span><Button size="sm" variant="ghost" onClick={() => revokeInvite.mutate(i.id)}>Cancel</Button></li>)}</ul></CardContent></Card>}
      </TabsContent>
      <TabsContent value="calendar" className="space-y-4">
        {cal.isLoading ? <CardSkeleton /> : cal.isError ? <ErrorState error={cal.error} /> : <>
          <Card><CardHeader><CardTitle>Next 7 days</CardTitle></CardHeader><CardContent>
            {!cal.data?.events.length ? <EmptyState icon={CalendarDays} title="Nothing scheduled" description="Appointments, doses and due care appear here." /> : <ul className="divide-y text-sm">{cal.data.events.map((e, i) => <li key={i} className="flex justify-between gap-2 py-2"><span><Badge tone="neutral">{titleCase(e.kind)}</Badge> <span className="font-medium">{e.pet}</span>: {e.title}</span><span className="text-right text-xs text-muted-foreground">{fmtDateTime(e.at)}{e.assignee ? <span className="block">{e.assignee}</span> : ''}</span></li>)}</ul>}
          </CardContent></Card>
          {!!cal.data?.feeding.length && <Card><CardHeader><CardTitle>Daily feeding</CardTitle></CardHeader><CardContent><ul className="space-y-1 text-sm">{cal.data.feeding.map((f, i) => <li key={i}><span className="font-medium">{f.pet}</span>: {f.food}, {f.portion} at {f.times.join(', ')}{f.assignee ? ` · ${f.assignee}` : ''}</li>)}</ul></CardContent></Card>}
        </>}
      </TabsContent>
      <TabsContent value="activity">
        <Card><CardHeader><div><CardTitle>Who did what</CardTitle><CardDescription>Last 14 days of care logs across your pets.</CardDescription></div></CardHeader><CardContent>
          {!activity.data?.length ? <p className="text-sm text-muted-foreground">No care logged yet.</p> : <ul className="divide-y text-sm">{activity.data.map((a, i) => <li key={i} className="flex justify-between gap-2 py-2"><span><span className="font-medium">{a.pet}</span>: {a.text}{a.by ? ` · by ${a.by}` : ''}</span><span className="text-xs text-muted-foreground">{fromNow(a.at)}</span></li>)}</ul>}
        </CardContent></Card>
      </TabsContent>
      {dialog?.kind === 'invite' && <InviteDialog h={h} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'assign' && <AssignDialog h={h} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'grant' && <GrantDialog h={h} petId={dialog.petId} userId={dialog.userId} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog?.kind === 'remove'} onOpenChange={(o) => !o && setDialog(null)} title="Remove from household?" description={dialog?.kind === 'remove' ? `${dialog.name} immediately loses access to all your pets and their care tasks end. Their past logs stay in the history.` : ''} confirmLabel="Remove" tone="danger" loading={remove.isPending} onConfirm={() => dialog?.kind === 'remove' && remove.mutate(dialog.userId)} />
      {!owner && <p className="mt-4 text-xs text-muted-foreground">You’re a {roleLabel(h.myRole).toLowerCase()} here. Shared by {memberName(h.members.find((m) => m.role === 'PET_OWNER')?.userId ?? '')}.</p>}
    </Tabs>
    </>
  );
}

export default function CaregiversPage() {
  const q = useQuery({ queryKey: ['households'], queryFn: () => api.get<Household[]>('/households') });
  const [sel, setSel] = useState<string | null>(null);
  const h = q.data?.find((x) => x.id === sel) ?? q.data?.[0];
  return (
    <>
      <PageHeader title="Household & caregivers" description="Share care with family, sitters and walkers. Access is per pet, time-limited if you like, and revocable instantly." actions={q.data && q.data.length > 1 ? <Select value={h?.id} onChange={(e) => setSel(e.target.value)} aria-label="Household">{q.data.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select> : undefined} />
      {q.isLoading ? <CardSkeleton rows={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !h ? <EmptyState icon={Users} title="No household yet" description="Add your first pet to create your household." /> : <HouseholdView key={h.id} h={h} />}
    </>
  );
}

'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fromNow } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { AdminUser, AdminUserRow } from '@/types/admin';

function UserDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { me } = useSession();
  const [suspend, setSuspend] = useState<'SUSPENDED' | 'ACTIVE' | null>(null);
  const q = useQuery({ queryKey: ['admin', 'user', id], queryFn: () => api.get<AdminUser>(`/admin/users/${id}`) });
  const role = useMutation({ mutationFn: (v: { role: string; grant: boolean }) => api.post(`/admin/users/${id}/roles`, v), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin'] }); toast.success('Roles updated'); } });
  const u = q.data;
  const superAdmin = me?.platformRoles.includes('SUPER_ADMIN');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent side="right" title={u ? (u.profile ? `${u.profile.firstName} ${u.profile.lastName}` : u.email) : 'User'} description={u?.email}>
      {!u ? <CardSkeleton /> : <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2"><StatusBadge status={u.status} />{u.emailVerifiedAt ? <Badge tone="success">Email verified</Badge> : <Badge tone="warning">Unverified</Badge>}{u.mfaEnabled && <Badge tone="primary">MFA</Badge>}{u.platformRoles.map((r) => <Badge key={r} tone="accent">{titleCase(r)}</Badge>)}</div>
        <dl className="grid grid-cols-2 gap-1"><dt className="text-muted-foreground">Joined</dt><dd>{fmtDate(u.createdAt)}</dd><dt className="text-muted-foreground">Last login</dt><dd>{u.lastLoginAt ? fromNow(u.lastLoginAt) : 'Never'}</dd><dt className="text-muted-foreground">Access tier</dt><dd>{u.subscription ? `${u.subscription.plan.name} (assigned)` : 'Standard'}</dd><dt className="text-muted-foreground">Timezone</dt><dd>{u.profile?.timezone}</dd></dl>
        <div><p className="mb-1 font-medium">Pets</p>{u.ownedPets.length ? <ul className="text-muted-foreground">{u.ownedPets.map((p) => <li key={p.id}>{p.name} · {p.species.name}{p.status !== 'ACTIVE' ? ` (${titleCase(p.status)})` : ''}</li>)}</ul> : <p className="text-muted-foreground">None</p>}</div>
        <div><p className="mb-1 font-medium">Clinic memberships</p>{u.clinicMemberships.length ? <ul className="text-muted-foreground">{u.clinicMemberships.map((m) => <li key={m.clinic.id}>{m.clinic.name}: {m.roles.map(titleCase).join(', ')}</li>)}</ul> : <p className="text-muted-foreground">None</p>}</div>
        <div><p className="mb-1 font-medium">Recent sign-ins</p><ul className="space-y-0.5 text-xs text-muted-foreground">{u.loginEvents.map((e, i) => <li key={i}>{fmtDateTime(e.createdAt)} · {titleCase(e.method)} · {e.success ? 'success' : `failed${e.reason ? ` (${e.reason})` : ''}`}{e.ipAddress ? ` · ${e.ipAddress}` : ''}</li>)}</ul></div>
        {u.id !== me?.id && u.status !== 'DELETED' && <div className="flex flex-wrap gap-2 border-t pt-3">
          {u.status === 'ACTIVE' ? <Button variant="danger" size="sm" onClick={() => setSuspend('SUSPENDED')}>Suspend account</Button> : <Button size="sm" onClick={() => setSuspend('ACTIVE')}>Reactivate</Button>}
          {u.platformRoles.includes('PLATFORM_ADMIN') ? <Button size="sm" variant="outline" loading={role.isPending} onClick={() => role.mutate({ role: 'PLATFORM_ADMIN', grant: false })}>Remove admin</Button> : <Button size="sm" variant="outline" loading={role.isPending} onClick={() => role.mutate({ role: 'PLATFORM_ADMIN', grant: true })}>Make platform admin</Button>}
          {superAdmin && (u.platformRoles.includes('SUPER_ADMIN') ? <Button size="sm" variant="ghost" onClick={() => role.mutate({ role: 'SUPER_ADMIN', grant: false })}>Remove super admin</Button> : <Button size="sm" variant="ghost" onClick={() => role.mutate({ role: 'SUPER_ADMIN', grant: true })}>Make super admin</Button>)}
        </div>}
      </div>}
      <QuickFormDialog key={suspend ?? 'none'} open={Boolean(suspend)} onOpenChange={(o) => !o && setSuspend(null)} title={suspend === 'SUSPENDED' ? 'Suspend account' : 'Reactivate account'} description={suspend === 'SUSPENDED' ? 'The user is signed out everywhere and cannot sign in until reactivated. Their data is kept.' : undefined} submitLabel={suspend === 'SUSPENDED' ? 'Suspend' : 'Reactivate'} fields={[{ name: 'reason', label: 'Reason (recorded in the audit log)', type: 'textarea', required: true }]}
        onSubmit={async (v) => { await api.post(`/admin/users/${id}/status`, { status: suspend, reason: v.reason }); qc.invalidateQueries({ queryKey: ['admin'] }); toast.success(suspend === 'SUSPENDED' ? 'Account suspended' : 'Account reactivated'); }} />
    </DialogContent></Dialog>
  );
}

export default function AdminUsers() {
  const [f, setF] = useState({ q: '', status: '', role: '' });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'users', f, page], queryFn: () => api.list<AdminUserRow>('/admin/users', { query: { q: f.q || undefined, status: f.status || undefined, role: f.role || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Users" description="Search accounts, review sign-in history, suspend abuse and manage administrator roles." />
      <div className="mb-4 flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Email or name" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} aria-label="Search" /><Select className="w-40" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="">Active & suspended</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="DELETED">Deleted</option></Select><Select className="w-44" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} aria-label="Role"><option value="">Any role</option><option value="SUPER_ADMIN">Super admin</option><option value="PLATFORM_ADMIN">Platform admin</option></Select></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Users} title="No users found" /> : (
        <Card><Table><THead><TR><TH>User</TH><TH>Status</TH><TH>Pets</TH><TH>Clinics</TH><TH>Joined</TH><TH>Last login</TH></TR></THead><TBody>
          {q.data.data.map((u) => <TR key={u.id} className="cursor-pointer" onClick={() => setSel(u.id)}><TD><span className="font-medium">{u.profile ? `${u.profile.firstName} ${u.profile.lastName}` : '—'}</span><span className="block text-xs text-muted-foreground">{u.email}</span>{u.platformRoles.map((r) => <Badge key={r} tone="accent" className="mr-1 mt-1">{titleCase(r)}</Badge>)}</TD><TD><StatusBadge status={u.status} /></TD><TD>{u.pets}</TD><TD>{u.clinicMemberships}</TD><TD>{fmtDate(u.createdAt)}</TD><TD>{u.lastLoginAt ? fromNow(u.lastLoginAt) : '—'}</TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {sel && <UserDrawer id={sel} onClose={() => setSel(null)} />}
    </>
  );
}

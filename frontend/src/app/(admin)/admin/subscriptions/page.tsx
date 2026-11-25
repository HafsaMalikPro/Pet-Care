'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Tier { id: string; code: string; name: string; audience: string; description: string; features: string[]; isActive: boolean; entitlements: Record<string, number | boolean>; _count: { subscriptions: number } }
interface Assignment { id: string; status: string; provider: string | null; currentPeriodEnd: string; createdAt: string; plan: { name: string; code: string }; subscriber: string | null }

/** Access tiers: limits and enabled modules per account. No prices or payments (out of scope). */
export default function AdminTiers() {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Tier | null>(null);
  const [assign, setAssign] = useState(false);
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const tiers = useQuery({ queryKey: ['admin', 'plans'], queryFn: () => api.get<Tier[]>('/admin/plans') });
  const subs = useQuery({ queryKey: ['admin', 'subscriptions', status, page], queryFn: () => api.list<Assignment>('/admin/subscriptions', { query: { status: status || undefined, page, pageSize: 25 } }) });
  const revoke = useMutation({ mutationFn: (id: string) => api.post(`/admin/subscriptions/${id}/revoke`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin'] }); toast.success('Assignment removed; the account is back on the standard tier'); } });
  return (
    <>
      <PageHeader title="Access tiers" description="Limits and modules available to each account. Accounts without an assignment use the standard tier (DEFAULT_OWNER_TIER / DEFAULT_CLINIC_TIER). PetCare does not sell plans or take payments." actions={<Button onClick={() => setAssign(true)}><Plus /> Assign tier</Button>} />
      {tiers.isLoading ? <CardSkeleton rows={4} /> : tiers.isError ? <ErrorState error={tiers.error} /> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{tiers.data!.map((t) => (
          <Card key={t.id} className="cursor-pointer hover:border-primary" onClick={() => setEdit(t)}><CardHeader><div><CardTitle>{t.name}</CardTitle><p className="text-xs text-muted-foreground">{t.code} · {titleCase(t.audience)}</p></div>{!t.isActive && <Badge tone="neutral">Inactive</Badge>}</CardHeader>
            <CardContent className="text-sm"><ul className="text-xs text-muted-foreground">{Object.entries(t.entitlements).map(([k, v]) => <li key={k}>{titleCase(k.replace(/([A-Z])/g, '_$1'))}: {String(v)}</li>)}</ul><p className="mt-2 text-xs">{t._count.subscriptions} explicit assignment(s)</p></CardContent></Card>
        ))}</div>
      )}
      <Card className="mt-4"><CardHeader><CardTitle>Assignments</CardTitle><Select className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="">All</option>{['ACTIVE', 'CANCELLED', 'EXPIRED'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></CardHeader>
        {subs.isLoading ? <CardSkeleton /> : subs.isError ? <ErrorState error={subs.error} /> : <><Table><THead><TR><TH>Account</TH><TH>Tier</TH><TH>Status</TH><TH>Until</TH><TH>Assigned</TH><TH /></TR></THead><TBody>{subs.data!.data.map((s) => <TR key={s.id}><TD>{s.subscriber ?? '—'}</TD><TD>{s.plan.name}</TD><TD><StatusBadge status={s.status} /></TD><TD>{fmtDate(s.currentPeriodEnd)}</TD><TD>{fmtDate(s.createdAt)}</TD><TD className="text-right">{s.status === 'ACTIVE' && <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Remove</Button>}</TD></TR>)}</TBody></Table><Pagination meta={subs.data!.meta} onPage={setPage} /></>}
      </Card>
      <QuickFormDialog key={edit?.id ?? 'none'} open={Boolean(edit)} onOpenChange={(o) => !o && setEdit(null)} title={`Edit ${edit?.name}`} fields={[
        { name: 'name', label: 'Name', required: true, defaultValue: edit?.name }, { name: 'description', label: 'Description', type: 'textarea', defaultValue: edit?.description },
        { name: 'features', label: 'Features (one per line)', type: 'textarea', defaultValue: edit?.features.join('\n') },
        { name: 'isActive', label: 'Available for assignment', type: 'checkbox', defaultValue: String(edit?.isActive ?? true) },
      ]} onSubmit={async (v) => { await api.patch(`/admin/plans/${edit!.id}`, { name: v.name, description: v.description, features: v.features.split('\n').map((x) => x.trim()).filter(Boolean), isActive: v.isActive === 'true' }); qc.invalidateQueries({ queryKey: ['admin', 'plans'] }); toast.success('Tier updated'); }} />
      <QuickFormDialog open={assign} onOpenChange={setAssign} title="Assign an access tier" description="Use the user’s or clinic’s ID from the Users or Clinics pages." fields={[
        { name: 'planCode', label: 'Tier', type: 'select', required: true, options: (tiers.data ?? []).filter((t) => t.isActive).map((t) => [t.code, `${t.name} (${titleCase(t.audience)})`] as [string, string]) },
        { name: 'target', label: 'Assign to', type: 'select', required: true, defaultValue: 'clinic', options: [['clinic', 'Clinic'], ['user', 'Pet owner']] },
        { name: 'id', label: 'Clinic or user ID', required: true },
        { name: 'months', label: 'Months (blank = open-ended)', type: 'number' },
      ]} onSubmit={async (v) => { await api.post('/admin/subscriptions', { planCode: v.planCode, ...(v.target === 'clinic' ? { clinicId: v.id.trim() } : { userId: v.id.trim() }), months: v.months ? Number(v.months) : undefined }); qc.invalidateQueries({ queryKey: ['admin'] }); toast.success('Tier assigned'); }} />
    </>
  );
}

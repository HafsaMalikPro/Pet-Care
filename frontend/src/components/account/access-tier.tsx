'use client';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Tier { assignedTier: { plan?: { name: string; code: string }; currentPeriodEnd?: string | null } | null }
interface OwnerTier extends Tier { entitlements: { planCode: string; maxPets: number; storageMb: number; maxHouseholdMembers: number }; usage: { activePets: number; storageBytes: number } }
interface ClinicTier extends Tier { entitlements: { planCode: string; maxBranches: number; maxDoctors: number; billing: boolean; inventory: boolean; advancedReports: boolean; automatedReminders: boolean }; usage: { branches: number; doctors: number } }

function Meter({ label, used, max, unit = '' }: { label: string; used: number; max: number; unit?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm"><span>{label}</span><span className="text-muted-foreground">{used}{unit} of {max}{unit}</span></div>
      <div className="mt-1 h-2 rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={max}><div className={`h-2 rounded-full ${pct >= 90 ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

const tierName = (t: Tier, code: string) => t.assignedTier?.plan?.name ?? titleCase(code.replace(/_/g, ' '));
const until = (t: Tier) => (t.assignedTier?.currentPeriodEnd ? ` · until ${fmtDate(t.assignedTier.currentPeriodEnd)}` : '');

/** The signed-in owner's access tier and how much of it is used. Tiers are assigned by PetCare; there is no payment. */
export function OwnerAccessTier() {
  const q = useQuery({ queryKey: ['subscriptions', 'me'], queryFn: () => api.get<OwnerTier>('/subscriptions/me') });
  if (q.isLoading) return <CardSkeleton rows={3} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { entitlements: e, usage: u } = q.data;
  return (
    <Card data-testid="owner-tier">
      <CardHeader><div><CardTitle>Access tier: {tierName(q.data, e.planCode)}</CardTitle><CardDescription>Limits of your PetCare account{until(q.data)}. Contact support if you need more.</CardDescription></div></CardHeader>
      <CardContent className="space-y-4">
        <Meter label="Active pets" used={u.activePets} max={e.maxPets} />
        <Meter label="Document storage" used={Math.round(u.storageBytes / 1_048_576)} max={e.storageMb} unit=" MB" />
        <p className="text-sm text-muted-foreground">Up to {e.maxHouseholdMembers} household members.</p>
      </CardContent>
    </Card>
  );
}

/** The clinic's access tier, usage and enabled modules. */
export function ClinicAccessTier() {
  const q = useQuery({ queryKey: ['clinic', 'subscription'], queryFn: () => api.get<ClinicTier>('/clinic/subscription', { clinic: true }) });
  if (q.isLoading) return <CardSkeleton rows={3} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { entitlements: e, usage: u } = q.data;
  const modules = ([['billing', 'Invoices'], ['inventory', 'Inventory & pharmacy'], ['advancedReports', 'Advanced reports'], ['automatedReminders', 'Automated reminders']] as const).map(([k, l]) => ({ label: l, on: e[k] }));
  return (
    <Card data-testid="clinic-tier">
      <CardHeader><div><CardTitle>Access tier: {tierName(q.data, e.planCode)}</CardTitle><CardDescription>Limits of this clinic’s PetCare workspace{until(q.data)}. Contact PetCare support to change tier.</CardDescription></div></CardHeader>
      <CardContent className="space-y-4">
        <Meter label="Branches" used={u.branches} max={e.maxBranches} />
        <Meter label="Doctors" used={u.doctors} max={e.maxDoctors} />
        <ul className="grid gap-1 text-sm sm:grid-cols-2">{modules.map((m) => <li key={m.label} className={m.on ? '' : 'text-muted-foreground line-through'}>{m.on ? '✓' : '✗'} {m.label}</li>)}</ul>
      </CardContent>
    </Card>
  );
}

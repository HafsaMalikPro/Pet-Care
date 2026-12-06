'use client';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo } from 'react';
import { AppShell, FullPageLoader } from '@/components/layout/app-shell';
import { CLINIC_NAV, pageAllowed } from '@/components/layout/nav';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { ClinicCtx } from '@/features/clinic/context';
import { useSession } from '@/hooks/use-session';
import { setActiveClinic } from '@/lib/api';

function readStored() {
  try { return localStorage.getItem('pc_clinic'); } catch { return null; }
}

function ClinicWorkspace({ children }: { children: React.ReactNode }) {
  const { me, isLoading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get('clinic');
  const membership = useMemo(() => {
    if (!me?.clinics.length) return null;
    const wanted = requested ?? readStored();
    return me.clinics.find((c) => c.clinicId === wanted) ?? me.clinics[0];
  }, [me, requested]);
  // Set the tenant header before any child query runs.
  if (membership) setActiveClinic(membership.clinicId);
  useEffect(() => {
    if (membership) { try { localStorage.setItem('pc_clinic', membership.clinicId); } catch { /* ignore */ } }
  }, [membership]);
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?switch=1&next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, router, pathname]);
  if (isLoading || !me) return <FullPageLoader />;
  if (!membership) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20">
        <EmptyState title="You’re not part of a clinic yet" description="Register your clinic to manage appointments, records and billing on PetCare, or ask your clinic administrator to add you." action={<div className="flex gap-2"><Button asChild><Link href="/register-clinic">Register a clinic</Link></Button><Button variant="outline" asChild><Link href="/dashboard">Back to my pets</Link></Button></div>} />
      </div>
    );
  }
  const banner = membership.verificationStatus !== 'VERIFIED' ? (
    <div className="border-b border-warning/20 bg-warning-soft px-4 py-2.5 text-sm sm:px-6">
      <div className="mx-auto flex max-w-7xl items-center gap-2"><ShieldAlert className="h-4 w-4 text-warning" />
        <span>Verification status: <strong>{membership.verificationStatus.toLowerCase().replace('_', ' ')}</strong>. Your clinic appears in search and accepts online bookings once verified.</span>
        {membership.permissions.includes('clinic:settings.manage') && <Link href="/clinic/settings?tab=verification" className="font-medium text-warning underline">Complete verification</Link>}
      </div>
    </div>
  ) : undefined;
  return (
    <ClinicCtx.Provider value={membership}>
      <AppShell key={membership.clinicId} me={me} groups={CLINIC_NAV} permissions={membership.permissions} areaLabel={membership.name} banner={banner}>
        {pageAllowed(CLINIC_NAV, pathname, membership.permissions) ? children : (
          <div className="mx-auto max-w-lg py-16" data-testid="page-forbidden">
            <EmptyState icon={ShieldAlert} title="You don’t have access to this page" description="Your role at this clinic does not include this area. Ask your clinic administrator if you need it." action={<Button asChild><Link href="/clinic/dashboard">Go to the dashboard</Link></Button>} />
          </div>
        )}
      </AppShell>
    </ClinicCtx.Provider>
  );
}

export default function ClinicLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<FullPageLoader />}><ClinicWorkspace>{children}</ClinicWorkspace></Suspense>;
}

'use client';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AppShell, FullPageLoader } from '@/components/layout/app-shell';
import { ADMIN_NAV } from '@/components/layout/nav';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { isPlatformAdmin, useSession } from '@/hooks/use-session';

/** Platform admin area. The UI check is for convenience only; every endpoint enforces platform permissions. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { me, isLoading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?switch=1&next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, router, pathname]);
  if (isLoading || !me) return <FullPageLoader />;
  if (!isPlatformAdmin(me)) return <div className="mx-auto max-w-lg px-4 py-20"><EmptyState icon={ShieldAlert} title="Administrators only" description="Your account doesn’t have platform administration access." action={<Button asChild><Link href="/dashboard">Back to my dashboard</Link></Button>} /></div>;
  return <AppShell me={me} groups={ADMIN_NAV} areaLabel="Platform admin">{children}</AppShell>;
}

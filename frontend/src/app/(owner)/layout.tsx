'use client';
import { useMutation } from '@tanstack/react-query';
import { MailWarning } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { AppShell, FullPageLoader } from '@/components/layout/app-shell';
import { OWNER_NAV } from '@/components/layout/nav';
import { Button } from '@/components/ui/button';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api';

function VerifyBanner() {
  const resend = useMutation({ mutationFn: () => api.post('/auth/resend-verification'), onSuccess: () => toast.success('Verification email sent') });
  return (
    <div className="border-b border-warning/20 bg-warning-soft px-4 py-2.5 text-sm sm:px-6">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1">
        <MailWarning className="h-4 w-4 text-warning" />
        <span>Please verify your email address. Booking appointments needs a verified email.</span>
        <Button variant="link" size="sm" className="text-warning" loading={resend.isPending} onClick={() => resend.mutate()}>Resend email</Button>
      </div>
    </div>
  );
}

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  const { me, isLoading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?switch=1&next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, router, pathname]);
  if (isLoading || !me) return <FullPageLoader />;
  return (
    <AppShell me={me} groups={OWNER_NAV} areaLabel="My pets" banner={!me.emailVerified ? <VerifyBanner /> : undefined}>
      {children}
    </AppShell>
  );
}

'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ME_KEY } from '@/hooks/use-session';
import { api, errorMessage } from '@/lib/api';

function Verify() {
  const token = useSearchParams().get('token');
  const qc = useQueryClient();
  const started = useRef(false);
  const verify = useMutation({ mutationFn: () => api.post('/auth/verify-email', { token }), meta: { silent: true }, onSuccess: () => qc.invalidateQueries({ queryKey: ME_KEY }) });
  useEffect(() => {
    if (token && !started.current) { started.current = true; verify.mutate(); }
  }, [token, verify]);
  if (!token) return <p className="text-sm text-muted-foreground">This page needs the link from your verification email.</p>;
  if (verify.isPending || verify.isIdle) return <p className="text-sm text-muted-foreground" role="status">Verifying your email…</p>;
  if (verify.isError) return (
    <div className="space-y-3"><XCircle className="h-8 w-8 text-danger" /><h1 className="text-xl font-semibold">Link not valid</h1><p className="text-sm text-muted-foreground">{errorMessage(verify.error)} Sign in to request a new link.</p><Button asChild><Link href="/login">Go to sign in</Link></Button></div>
  );
  return (
    <div className="space-y-3"><CheckCircle2 className="h-8 w-8 text-success" /><h1 className="text-xl font-semibold">Email verified</h1><p className="text-sm text-muted-foreground">Thanks! Your account is ready. Sign in to continue.</p><Button asChild><Link href="/login?next=%2Fonboarding">Sign in</Link></Button></div>
  );
}
export default function VerifyEmailPage() {
  return <Suspense><Verify /></Suspense>;
}

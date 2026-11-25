'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { API_BASE } from '@/lib/config';
import { safeNext } from '@/lib/safe-redirect';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { ME_KEY } from '@/hooks/use-session';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Me } from '@/types/api';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password'), mfaCode: z.string().optional(), remember: z.boolean() });
type Values = z.infer<typeof schema>;

const OAUTH_ERRORS: Record<string, string> = { OAUTH_STATE_INVALID: 'Google sign-in timed out. Please try again.', OAUTH_EMAIL_UNVERIFIED: 'Your Google email is not verified.', OAUTH_FAILED: 'Google sign-in failed. Please try again.', OAUTH_NOT_CONFIGURED: 'Google sign-in is not available.' };

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [needMfa, setNeedMfa] = useState(false);
  const next = safeNext(params.get('next'));
  const providers = useQuery({ queryKey: ['auth-providers'], queryFn: () => api.get<{ google: boolean }>('/auth/providers'), meta: { silent: true } });
  const { register, handleSubmit, setValue, control, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { remember: true, email: '', password: '' } });
  const remember = useWatch({ control, name: 'remember' });
  const login = useMutation({
    mutationFn: (v: Values) => api.post<{ user: Me }>('/auth/login', { ...v, mfaCode: v.mfaCode || undefined }),
    meta: { silent: true },
    onSuccess: ({ user }) => {
      qc.setQueryData(ME_KEY, user);
      const dest = next ?? (user.clinics.length && !user.households.length ? '/clinic/dashboard' : '/dashboard');
      router.replace(dest);
    },
    onError: (e) => { if (e instanceof ApiError && e.code === 'MFA_REQUIRED') setNeedMfa(true); },
  });
  const err = login.error instanceof ApiError && login.error.code !== 'MFA_REQUIRED' ? errorMessage(login.error) : null;
  const oauthErr = params.get('error');
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1 text-sm text-muted-foreground">Sign in to manage your pets or your clinic.</p>
      <form className="mt-8 space-y-4" onSubmit={handleSubmit((v) => login.mutate(v))} noValidate>
        {oauthErr && <InlineAlert tone="danger">{OAUTH_ERRORS[oauthErr] ?? 'Sign-in failed.'}</InlineAlert>}
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register('password')} />
        </Field>
        {needMfa && (
          <Field label="Authentication code" htmlFor="mfaCode" hint="Enter the 6-digit code from your authenticator app.">
            <Input id="mfaCode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus {...register('mfaCode')} />
          </Field>
        )}
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={remember} onCheckedChange={(c) => setValue('remember', c === true)} /> Keep me signed in</label>
          <Link href="/forgot-password" className="text-sm text-primary hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" className="w-full" size="lg" loading={login.isPending}>Sign in</Button>
        {providers.data?.google && (
          <Button type="button" variant="outline" className="w-full" size="lg" asChild>
            <a href={`${API_BASE}/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Continue with Google</a>
          </Button>
        )}
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">New to PetCare? <Link href="/register" className="font-medium text-primary hover:underline">Create an account</Link></p>
    </>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}

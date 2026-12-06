'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { safeNext } from '@/lib/safe-redirect';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { Checkbox } from '@/components/ui/switch';
import { api, errorMessage } from '@/lib/api';

const schema = z.object({
  firstName: z.string().trim().min(1, 'Required').max(80),
  lastName: z.string().trim().min(1, 'Required').max(80),
  email: z.string().email('Enter a valid email'),
  password: z.string().regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/, 'At least 10 characters with upper-case, lower-case and a number'),
  acceptTerms: z.literal(true, { error: 'You must accept the terms to continue' }),
});
type Values = z.infer<typeof schema>;

/**
 * Registration always answers "check your email" (the API never says whether an address already has an account) and
 * creates no session: the user verifies their email, then signs in.
 */
export default function RegisterPage() {
  const { register, handleSubmit, setValue, control, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema) });
  const acceptTerms = useWatch({ control, name: 'acceptTerms' });
  const signup = useMutation({
    mutationFn: (v: Values) => api.post<{ sent: true }>('/auth/register', { ...v, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, unitSystem: navigator.language === 'en-US' ? 'IMPERIAL' : 'METRIC' }),
    meta: { silent: true },
  });
  if (signup.isSuccess) {
    const next = safeNext(new URLSearchParams(window.location.search).get('next'), '/onboarding')!;
    return (
      <div className="space-y-3" role="status">
        <MailCheck className="h-8 w-8 text-primary" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight">Check your email</h1>
        <p className="text-sm text-muted-foreground">We’ve sent a message to <strong className="text-foreground">{signup.variables.email}</strong>. Open the link in it to verify your address, then sign in.</p>
        <p className="text-sm text-muted-foreground">If you already have a PetCare account, the email explains how to sign in or reset your password instead. Nothing arrived after a few minutes? Check your spam folder.</p>
        <Button asChild className="w-full" size="lg"><Link href={`/login?next=${encodeURIComponent(next)}`}>Go to sign in</Link></Button>
      </div>
    );
  }
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-1 text-sm text-muted-foreground">Free forever for your pets’ essential records.</p>
      <form className="mt-8 space-y-4" onSubmit={handleSubmit((v) => signup.mutate(v))} noValidate>
        {signup.error && <InlineAlert tone="danger">{errorMessage(signup.error)}</InlineAlert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="firstName" error={errors.firstName?.message}><Input id="firstName" autoComplete="given-name" {...register('firstName')} /></Field>
          <Field label="Last name" htmlFor="lastName" error={errors.lastName?.message}><Input id="lastName" autoComplete="family-name" {...register('lastName')} /></Field>
        </div>
        <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" autoComplete="email" {...register('email')} /></Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} hint="At least 10 characters with upper-case, lower-case and a number.">
          <Input id="password" type="password" autoComplete="new-password" {...register('password')} />
        </Field>
        <div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={acceptTerms === true} onCheckedChange={(c) => setValue('acceptTerms', (c === true) as true, { shouldValidate: true })} />
            <span>I agree to the <Link href="/terms" className="text-primary underline" target="_blank">Terms of Service</Link> and <Link href="/privacy" className="text-primary underline" target="_blank">Privacy Policy</Link>.</span>
          </label>
          {errors.acceptTerms && <p role="alert" className="mt-1 text-xs font-medium text-danger">{errors.acceptTerms.message}</p>}
        </div>
        <Button type="submit" className="w-full" size="lg" loading={signup.isPending}>Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link></p>
      <p className="mt-2 text-center text-xs text-muted-foreground">Running a veterinary clinic? Create an account, then register your clinic.</p>
    </>
  );
}

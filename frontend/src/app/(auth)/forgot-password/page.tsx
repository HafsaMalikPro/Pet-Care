'use client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => api.post('/auth/forgot-password', { email }) });
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-muted-foreground">We’ll email you a link to choose a new password.</p>
      {send.isSuccess ? (
        <InlineAlert tone="success" className="mt-8" title="Check your inbox">If an account exists for {email}, a reset link is on its way. It expires in 60 minutes.</InlineAlert>
      ) : (
        <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); if (email) send.mutate(); }}>
          <Field label="Email" htmlFor="email"><Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button type="submit" className="w-full" size="lg" loading={send.isPending}>Send reset link</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link href="/login" className="text-primary hover:underline">Back to sign in</Link></p>
    </>
  );
}

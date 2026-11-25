'use client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { api, errorMessage } from '@/lib/api';

const RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,128}$/;

function Reset() {
  const token = useSearchParams().get('token') ?? '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [local, setLocal] = useState<string | null>(null);
  const reset = useMutation({ mutationFn: () => api.post('/auth/reset-password', { token, password: pw }), meta: { silent: true } });
  if (reset.isSuccess) return (<><InlineAlert tone="success" title="Password updated">You were signed out of all devices for safety. Sign in with your new password.</InlineAlert><Button asChild className="mt-4 w-full"><Link href="/login">Sign in</Link></Button></>);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!RULE.test(pw)) return setLocal('At least 10 characters with upper-case, lower-case and a number'); if (pw !== pw2) return setLocal('Passwords do not match'); setLocal(null); reset.mutate(); }}>
        {!token && <InlineAlert tone="danger">This page needs the link from your reset email.</InlineAlert>}
        {(local || reset.error) && <InlineAlert tone="danger">{local ?? errorMessage(reset.error)}</InlineAlert>}
        <Field label="New password" htmlFor="pw"><Input id="pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Confirm password" htmlFor="pw2"><Input id="pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        <Button type="submit" className="w-full" size="lg" disabled={!token} loading={reset.isPending}>Update password</Button>
      </form>
    </>
  );
}
export default function ResetPasswordPage() {
  return <Suspense><Reset /></Suspense>;
}

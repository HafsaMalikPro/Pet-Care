'use client';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { api, errorMessage, setStepUpHandler } from '@/lib/api';

/** Global re-authentication prompt for sensitive actions (admin changes). Valid 10 minutes per session. */
export function StepUpDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    setStepUpHandler(() => new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setPassword(''); setCode(''); setError(null); setOpen(true);
    }));
    return () => setStepUpHandler(null);
  }, []);

  const finish = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; setOpen(false); };
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.post('/auth/step-up', { password: password || undefined, mfaCode: code || undefined });
      finish(true);
    } catch (e) {
      if ((e as { code?: string }).code === 'MFA_REQUIRED') setNeedCode(true);
      setError(errorMessage(e));
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && finish(false)}>
      <DialogContent title="Confirm it’s you" description="This is a sensitive action. Confirm your identity to continue. You won’t be asked again for 10 minutes.">
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="h-4 w-4 text-primary" /> Re-authentication is recorded in the audit log.</div>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          <Field label="Password" htmlFor="su-pw"><Input id="su-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
          {needCode && <Field label="Authentication code" htmlFor="su-code"><Input id="su-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => finish(false)}>Cancel</Button><Button type="submit" loading={busy} disabled={!password && !code}>Confirm</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

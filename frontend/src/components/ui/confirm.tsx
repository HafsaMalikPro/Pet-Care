'use client';
import * as React from 'react';
import { Button } from './button';
import { Dialog, DialogContent, DialogFooter } from './dialog';

/** Confirmation dialog for destructive or significant actions. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', tone = 'default', loading, onConfirm, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; confirmLabel?: string; tone?: 'default' | 'danger'; loading?: boolean; onConfirm: () => void; children?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description}>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>Cancel</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'default'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ConfirmRequest { title: string; description?: string; confirmLabel?: string; run: () => Promise<unknown> | unknown }
/**
 * Ask before a destructive action. `ask({ title, run })` opens a danger dialog; `run` executes on confirm and the
 * dialog closes when it succeeds. A failure keeps the dialog open; the global mutation handler shows the error.
 * Render `dialog` once in the component.
 */
export function useConfirm() {
  const [req, setReq] = React.useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = React.useState(false);
  const ask = React.useCallback((r: ConfirmRequest) => setReq(r), []);
  const dialog = (
    <ConfirmDialog
      open={req !== null}
      onOpenChange={(o) => { if (!o && !busy) setReq(null); }}
      title={req?.title ?? ''}
      description={req?.description}
      confirmLabel={req?.confirmLabel ?? 'Delete'}
      tone="danger"
      loading={busy}
      onConfirm={async () => {
        if (!req) return;
        setBusy(true);
        try { await req.run(); setReq(null); } catch { /* error surfaced by the mutation cache */ } finally { setBusy(false); }
      }}
    />
  );
  return { ask, dialog };
}

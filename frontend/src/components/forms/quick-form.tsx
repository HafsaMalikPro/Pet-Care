'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { errorMessage } from '@/lib/api';

export interface QuickField {
  name: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'datetime-local' | 'time' | 'textarea' | 'select' | 'checkbox';
  options?: [string, string][];
  required?: boolean;
  hint?: string;
  step?: string;
  max?: string;
  defaultValue?: string;
}

/** Small config-driven dialog form for log entries. Surfaces API errors inline (no silent failures). */
export function QuickFormDialog({ open, onOpenChange, title, description, fields, submitLabel = 'Save', onSubmit }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; fields: QuickField[]; submitLabel?: string; onSubmit: (values: Record<string, string>) => Promise<unknown>;
}) {
  const initial = () => Object.fromEntries(fields.map((f) => [f.name, f.defaultValue ?? '']));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) { setValues(initial()); setError(null); } onOpenChange(o); }}>
      <DialogContent title={title} description={description}>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const missing = fields.find((f) => f.required && !values[f.name]);
          if (missing) return setError(`${missing.label} is required`);
          setBusy(true); setError(null);
          try { await onSubmit(values); onOpenChange(false); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
        }}>
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.name} label={f.label} htmlFor={`qf-${f.name}`} required={f.required} hint={f.hint} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                {f.type === 'textarea' ? <Textarea id={`qf-${f.name}`} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
                  : f.type === 'select' ? <Select id={`qf-${f.name}`} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}><option value="">Select…</option>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
                  : f.type === 'checkbox' ? <label className="flex items-center gap-2 text-sm"><input id={`qf-${f.name}`} type="checkbox" checked={values[f.name] === 'true'} onChange={(e) => set(f.name, String(e.target.checked))} /> Enabled</label>
                  : <Input id={`qf-${f.name}`} type={f.type ?? 'text'} step={f.step} max={f.max} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />}
              </Field>
            ))}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={busy}>{submitLabel}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const localToIso = (v: string) => new Date(v).toISOString();

'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { petKeys } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { PetDetail } from '@/types/domain';

type FieldDef = { name: string; label: string; type?: 'text' | 'date' | 'textarea' | 'select' | 'email' | 'tel'; options?: [string, string][]; required?: boolean };

/** Add (empty) or edit (prefilled with `initial`) one health-profile entry. */
function RecordDialog({ title, fields, onSubmit, loading, initial, trigger }: { title: string; fields: FieldDef[]; onSubmit: (v: Record<string, string>) => Promise<unknown>; loading: boolean; initial?: Record<string, string>; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <>
      <span onClick={() => { setValues(initial ?? {}); setErr(null); setOpen(true); }}>{trigger}</span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title}>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            const missing = fields.find((f) => f.required && !values[f.name]?.trim());
            if (missing) return setErr(`${missing.label} is required`);
            const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
            try { await onSubmit(clean); setOpen(false); } catch { /* toast shown globally */ }
          }}>
            {err && <p role="alert" className="text-sm text-danger">{err}</p>}
            {fields.map((f) => (
              <Field key={f.name} label={f.label} htmlFor={f.name} required={f.required}>
                {f.type === 'textarea' ? <Textarea id={f.name} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} />
                  : f.type === 'select' ? <Select id={f.name} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)}><option value="">Select…</option>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
                  : <Input id={f.name} type={f.type ?? 'text'} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} />}
              </Field>
            ))}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={loading}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Section<T extends { id: string }>({ title, items, render, path, fields, canEdit, petId, removable, toValues }: {
  title: string; items: T[]; render: (i: T) => React.ReactNode; path: string; fields: FieldDef[]; canEdit: boolean; petId: string; removable?: (i: T) => boolean;
  /** Present when entries can be edited (PATCH): the entry's current values for the form. */
  toValues?: (i: T) => Record<string, string>;
}) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: petKeys.detail(petId) });
  const add = useMutation({ mutationFn: (v: Record<string, string>) => api.post(`/pets/${petId}/${path}`, v), onSuccess: () => { invalidate(); toast.success(`${title}: saved`); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/pets/${petId}/${path}/${id}`), onSuccess: () => { invalidate(); toast.success('Removed'); } });
  const { ask, dialog: confirmDialog } = useConfirm();
  // PATCH sends the whole entry; cleared optional fields are sent as absent.
  const upd = useMutation({ mutationFn: (v: { id: string; values: Record<string, string> }) => api.patch(`/pets/${petId}/${path}/${v.id}`, v.values), onSuccess: () => { invalidate(); toast.success(`${title}: updated`); } });
  return (
    <Card>
      {confirmDialog}
      <CardHeader><CardTitle>{title}</CardTitle>{canEdit && <RecordDialog title={`Add ${title.toLowerCase()}`} fields={fields} loading={add.isPending} onSubmit={(v) => add.mutateAsync(v)} trigger={<Button size="sm" variant="outline"><Plus /> Add</Button>} />}</CardHeader>
      <CardContent>
        {!items.length ? <p className="text-sm text-muted-foreground">None recorded.</p> : (
          <ul className="divide-y">
            {items.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">{render(i)}</div>
                {canEdit && (removable ? removable(i) : true) && (
                  <div className="flex shrink-0">
                    {toValues && <RecordDialog title={`Edit ${title.toLowerCase()}`} fields={fields} loading={upd.isPending} initial={toValues(i)} onSubmit={(v) => upd.mutateAsync({ id: i.id, values: v })} trigger={<Button size="icon" variant="ghost" aria-label="Edit"><Pencil className="text-muted-foreground" /></Button>} />}
                    <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => ask({ title: `Remove this entry from ${title.toLowerCase()}?`, description: 'It is removed from the pet’s health profile.', confirmLabel: 'Remove', run: () => del.mutateAsync(i.id) })} disabled={del.isPending}><Trash2 className="text-muted-foreground" /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const day = (d: string | null | undefined) => (d ? d.slice(0, 10) : '');
const sourceBadge = (s: string) => <Badge tone={s === 'CLINIC' ? 'primary' : 'neutral'} className="ml-2">{s === 'CLINIC' ? 'Clinic-verified' : 'Owner-entered'}</Badge>;

export function HealthProfile({ pet }: { pet: PetDetail }) {
  const canEdit = pet.access.isOwner;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Section title="Allergies" petId={pet.id} path="allergies" canEdit={canEdit} items={pet.allergies} removable={(a) => a.source !== 'CLINIC'}
        toValues={(a) => ({ allergen: a.allergen, reaction: a.reaction ?? '', severity: a.severity ?? '' })}
        fields={[{ name: 'allergen', label: 'Allergen', required: true }, { name: 'reaction', label: 'Reaction' }, { name: 'severity', label: 'Severity', type: 'select', options: [['MILD', 'Mild'], ['MODERATE', 'Moderate'], ['SEVERE', 'Severe'], ['UNKNOWN', 'Unknown']] }]}
        render={(a) => <><p className="font-medium">{a.allergen}{sourceBadge(a.source)}</p><p className="text-muted-foreground">{[a.reaction, a.severity !== 'UNKNOWN' ? titleCase(a.severity) : null].filter(Boolean).join(' · ') || 'No details'}</p></>} />
      <Section title="Existing conditions" petId={pet.id} path="conditions" canEdit={canEdit} items={pet.conditions} removable={(c) => c.source !== 'CLINIC'}
        toValues={(c) => ({ name: c.name, diagnosedAt: day(c.diagnosedAt), status: c.status ?? '', notes: c.notes ?? '' })}
        fields={[{ name: 'name', label: 'Condition', required: true }, { name: 'diagnosedAt', label: 'Diagnosed on', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: [['ACTIVE', 'Active'], ['MANAGED', 'Managed'], ['RESOLVED', 'Resolved']] }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
        render={(c) => <><p className="font-medium">{c.name}{sourceBadge(c.source)}</p><p className="text-muted-foreground">{titleCase(c.status)}{c.diagnosedAt ? ` · since ${fmtDay(c.diagnosedAt)}` : ''}{c.notes ? ` · ${c.notes}` : ''}</p></>} />
      <Section title="Identifiers" petId={pet.id} path="identifiers" canEdit={canEdit} items={pet.identifiers}
        fields={[{ name: 'type', label: 'Type', type: 'select', required: true, options: [['MICROCHIP', 'Microchip'], ['TATTOO', 'Tattoo'], ['REGISTRATION', 'Registration'], ['PASSPORT', 'Pet passport'], ['OTHER', 'Other']] }, { name: 'value', label: 'Number', required: true }]}
        render={(i) => <><p className="font-medium">{titleCase(i.type)}</p><p className="font-mono text-muted-foreground">{i.value}</p></>} />
      <Section title="Insurance" petId={pet.id} path="insurance" canEdit={canEdit} items={pet.insurance}
        toValues={(i) => ({ provider: i.provider, policyNumber: i.policyNumber, coverage: i.coverage ?? '', validFrom: day(i.validFrom), validTo: day(i.validTo), contactPhone: i.contactPhone ?? '' })}
        fields={[{ name: 'provider', label: 'Provider', required: true }, { name: 'policyNumber', label: 'Policy number', required: true }, { name: 'coverage', label: 'Coverage' }, { name: 'validFrom', label: 'Valid from', type: 'date' }, { name: 'validTo', label: 'Valid to', type: 'date' }, { name: 'contactPhone', label: 'Claims phone', type: 'tel' }]}
        render={(i) => <><p className="font-medium">{i.provider}</p><p className="text-muted-foreground">Policy {i.policyNumber}{i.validTo ? ` · until ${fmtDay(i.validTo)}` : ''}{i.coverage ? ` · ${i.coverage}` : ''}</p></>} />
      <Section title="Emergency contacts" petId={pet.id} path="emergency-contacts" canEdit={canEdit} items={pet.emergencyContacts}
        fields={[{ name: 'name', label: 'Name', required: true }, { name: 'relationship', label: 'Relationship' }, { name: 'phone', label: 'Phone', type: 'tel', required: true }, { name: 'email', label: 'Email', type: 'email' }]}
        render={(c) => <><p className="font-medium">{c.name}{c.relationship ? ` (${c.relationship})` : ''}</p><p className="text-muted-foreground">{c.phone}{c.email ? ` · ${c.email}` : ''}</p></>} />
      <Card>
        <CardHeader><CardTitle>Emergency information</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><span className="text-muted-foreground">Special care: </span>{pet.specialCareInstructions || '—'}</p>
          <p><span className="text-muted-foreground">Dietary restrictions: </span>{pet.dietaryRestrictions || '—'}</p>
          <p><span className="text-muted-foreground">Previous vet: </span>{pet.previousVeterinarian || '—'}</p>
          <p className="text-xs text-muted-foreground">In an emergency, contact the nearest veterinary clinic immediately.</p>
        </CardContent>
      </Card>
    </div>
  );
}

'use client';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import type { PrescriptionItem } from '@/types/domain';

export interface ItemValues {
  medicationName: string; strength: string; dosage: string; route: string; frequency: string; timesOfDay: string[];
  intervalDays: number; startDate: string; endDate: string; durationDays: string; instructions: string; quantity: string; refillsAllowed: string;
}
const today = () => new Date().toISOString().slice(0, 10);
export const emptyItem = (): ItemValues => ({ medicationName: '', strength: '', dosage: '', route: 'Oral', frequency: 'Once daily', timesOfDay: ['08:00'], intervalDays: 1, startDate: today(), endDate: '', durationDays: '', instructions: '', quantity: '', refillsAllowed: '' });
export const itemFrom = (i: PrescriptionItem): ItemValues => ({ medicationName: i.medicationName, strength: i.strength ?? '', dosage: i.dosage, route: i.route, frequency: i.frequency, timesOfDay: i.timesOfDay, intervalDays: i.intervalDays, startDate: today(), endDate: i.endDate?.slice(0, 10) ?? '', durationDays: '', instructions: i.instructions ?? '', quantity: i.quantity ?? '', refillsAllowed: String(i.refillsAllowed ?? '') });

export function toPayload(items: ItemValues[]) {
  return items.map((i) => ({
    medicationName: i.medicationName.trim(), strength: i.strength || undefined, dosage: i.dosage.trim(), route: i.route.trim(), frequency: i.frequency.trim(),
    timesOfDay: i.timesOfDay.filter(Boolean), intervalDays: i.intervalDays || 1, startDate: i.startDate, endDate: i.endDate || undefined,
    durationDays: i.durationDays ? Number(i.durationDays) : undefined, instructions: i.instructions || undefined, quantity: i.quantity || undefined,
    refillsAllowed: i.refillsAllowed ? Number(i.refillsAllowed) : undefined,
  }));
}

export function validateItems(items: ItemValues[]): string | null {
  for (const [n, i] of items.entries()) {
    const label = `Medication ${n + 1}`;
    if (!i.medicationName.trim()) return `${label}: name is required`;
    if (!i.dosage.trim()) return `${label}: enter the dosage exactly as prescribed`;
    if (!i.timesOfDay.filter(Boolean).length) return `${label}: add at least one dose time`;
    if (new Set(i.timesOfDay).size !== i.timesOfDay.length) return `${label}: dose times must be different`;
    if (i.endDate && i.endDate < i.startDate) return `${label}: end date is before the start date`;
  }
  return null;
}

/** Medication item editor. Dosage is entered exactly as prescribed; PetCare never suggests doses. */
export function MedicationItemsEditor({ items, onChange, error }: { items: ItemValues[]; onChange: (i: ItemValues[]) => void; error?: string | null }) {
  const upd = (idx: number, patch: Partial<ItemValues>) => onChange(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  return (
    <div className="space-y-4">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      <InlineAlert tone="info">Enter the dosage and schedule exactly as written by your veterinarian or on the label. PetCare does not calculate or suggest doses.</InlineAlert>
      {items.map((it, idx) => (
        <fieldset key={idx} className="space-y-3 rounded-lg border p-4">
          <div className="flex items-center justify-between"><legend className="text-sm font-semibold">Medication {items.length > 1 ? idx + 1 : ''}</legend>{items.length > 1 && <Button type="button" size="icon" variant="ghost" aria-label="Remove medication" onClick={() => onChange(items.filter((_, i) => i !== idx))}><Trash2 /></Button>}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Medication name" htmlFor={`m-name-${idx}`} required><Input id={`m-name-${idx}`} value={it.medicationName} onChange={(e) => upd(idx, { medicationName: e.target.value })} /></Field>
            <Field label="Strength" htmlFor={`m-str-${idx}`}><Input id={`m-str-${idx}`} placeholder="e.g. 250 mg" value={it.strength} onChange={(e) => upd(idx, { strength: e.target.value })} /></Field>
            <Field label="Dosage" htmlFor={`m-dose-${idx}`} required><Input id={`m-dose-${idx}`} placeholder="e.g. 1 tablet" value={it.dosage} onChange={(e) => upd(idx, { dosage: e.target.value })} /></Field>
            <Field label="Route" htmlFor={`m-route-${idx}`}><Input id={`m-route-${idx}`} value={it.route} onChange={(e) => upd(idx, { route: e.target.value })} /></Field>
            <Field label="Frequency (as written)" htmlFor={`m-freq-${idx}`}><Input id={`m-freq-${idx}`} value={it.frequency} onChange={(e) => upd(idx, { frequency: e.target.value })} /></Field>
            <Field label="Every N days" htmlFor={`m-int-${idx}`} hint="1 = every day"><Input id={`m-int-${idx}`} type="number" min={1} value={it.intervalDays} onChange={(e) => upd(idx, { intervalDays: Number(e.target.value) || 1 })} /></Field>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium">Dose times</p>
            <div className="flex flex-wrap gap-2">
              {it.timesOfDay.map((t, ti) => (
                <div key={ti} className="flex items-center gap-1">
                  <Input type="time" className="w-28" aria-label={`Dose time ${ti + 1}`} value={t} onChange={(e) => upd(idx, { timesOfDay: it.timesOfDay.map((x, i) => (i === ti ? e.target.value : x)) })} />
                  {it.timesOfDay.length > 1 && <Button type="button" size="icon" variant="ghost" aria-label="Remove time" onClick={() => upd(idx, { timesOfDay: it.timesOfDay.filter((_, i) => i !== ti) })}><Trash2 /></Button>}
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => upd(idx, { timesOfDay: [...it.timesOfDay, '20:00'] })}><Plus /> Time</Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Start date" htmlFor={`m-start-${idx}`}><Input id={`m-start-${idx}`} type="date" value={it.startDate} onChange={(e) => upd(idx, { startDate: e.target.value })} /></Field>
            <Field label="End date" htmlFor={`m-end-${idx}`} hint="Leave empty if ongoing"><Input id={`m-end-${idx}`} type="date" value={it.endDate} onChange={(e) => upd(idx, { endDate: e.target.value })} /></Field>
            <Field label="Quantity" htmlFor={`m-qty-${idx}`}><Input id={`m-qty-${idx}`} value={it.quantity} onChange={(e) => upd(idx, { quantity: e.target.value })} /></Field>
          </div>
          <Field label="Instructions" htmlFor={`m-ins-${idx}`}><Textarea id={`m-ins-${idx}`} value={it.instructions} onChange={(e) => upd(idx, { instructions: e.target.value })} placeholder="e.g. Give with food" /></Field>
        </fieldset>
      ))}
      <Button type="button" variant="outline" onClick={() => onChange([...items, emptyItem()])}><Plus /> Add another medication</Button>
    </div>
  );
}

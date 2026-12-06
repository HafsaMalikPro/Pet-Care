'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Plus, UtensilsCrossed } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { localToIso, nowLocal, QuickFormDialog } from '@/components/forms/quick-form';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert, QueryBoundary } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Plan { id: string; foodName: string; foodType: string; portionAmount: string; portionUnit: string; timesOfDay: string[]; notes: string | null; remindersEnabled: boolean; active: boolean }
const FOOD_TYPES: [string, string][] = ['DRY', 'WET', 'RAW', 'HOMEMADE', 'TREAT', 'SUPPLEMENT', 'OTHER'].map((t) => [t, titleCase(t)]);

function NutritionInner() {
  const scope = usePetScope();
  const { petId, pet } = scope;
  const qc = useQueryClient();
  const [planOpen, setPlanOpen] = useState(false);
  const [logOpen, setLogOpen] = useState<Plan | null | undefined>(undefined);
  const [noteOpen, setNoteOpen] = useState(false);
  const plans = useQuery({ queryKey: petKeys.sub(petId ?? '', 'feeding-plans'), queryFn: () => api.get<Plan[]>(`/pets/${petId}/feeding-plans`), enabled: Boolean(petId) });
  const logs = useQuery({ queryKey: petKeys.sub(petId ?? '', 'feeding-logs'), queryFn: () => api.get<{ id: string; fedAt: string; foodName: string; amount: string | null; unit: string | null; consumed: string; notes: string | null }[]>(`/pets/${petId}/feeding-logs`), enabled: Boolean(petId) });
  const notes = useQuery({ queryKey: petKeys.sub(petId ?? '', 'nutrition-logs'), queryFn: () => api.get<{ id: string; date: string; kind: string; description: string }[]>(`/pets/${petId}/nutrition-logs`), enabled: Boolean(petId) });
  const inv = (k: string) => qc.invalidateQueries({ queryKey: petKeys.sub(petId!, k) });
  const toggle = useMutation({ mutationFn: (p: { id: string; remindersEnabled?: boolean; active?: boolean }) => api.patch(`/feeding-plans/${p.id}`, p), onSuccess: () => inv('feeding-plans') });
  return (
    <>
      <PageHeader title="Nutrition & feeding" description="Feeding schedules, portions, consumption and diet history." actions={petId && <><Button variant="outline" onClick={() => setLogOpen(null)}>Log a meal</Button><Button onClick={() => setPlanOpen(true)}><Plus /> Feeding plan</Button></>} />
      <PetScopeBar scope={scope} />
      {petId && (
        <>
          <InlineAlert className="mb-5">PetCare doesn’t generate calorie or diet prescriptions. Portions are what you or your veterinarian set{pet && (pet.dietaryRestrictions || pet.foodPreferences) ? `. Restrictions: ${pet.dietaryRestrictions || 'none'}; preferences: ${pet.foodPreferences || 'none'}.` : '.'}</InlineAlert>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>Feeding plans</CardTitle></CardHeader>
              <CardContent>
                {plans.isLoading ? <CardSkeleton /> : plans.isError ? <ErrorState error={plans.error} onRetry={() => plans.refetch()} /> : !plans.data?.length ? <EmptyState icon={UtensilsCrossed} title="No feeding plan" description="Add a feeding schedule to share with your household and get optional reminders." /> : (
                  <ul className="divide-y">{plans.data.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1 text-sm"><p className="font-medium">{p.foodName} <Badge className="ml-1">{titleCase(p.foodType)}</Badge>{!p.active && <Badge className="ml-1">Inactive</Badge>}</p><p className="text-xs text-muted-foreground">{p.portionAmount} {p.portionUnit} at {p.timesOfDay.join(', ') || '—'}{p.notes ? ` · ${p.notes}` : ''}</p></div>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground"><Bell className="h-3.5 w-3.5" />Reminders<Switch checked={p.remindersEnabled} disabled={!p.active} onCheckedChange={(c) => toggle.mutate({ id: p.id, remindersEnabled: c })} aria-label="Feeding reminders" /></label>
                      <Button size="sm" variant="outline" onClick={() => setLogOpen(p)} disabled={!p.active}>Log meal</Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate({ id: p.id, active: !p.active })}>{p.active ? 'Deactivate' : 'Activate'}</Button>
                    </li>
                  ))}</ul>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Recent meals</CardTitle></CardHeader>
              <CardContent><QueryBoundary query={logs}>{!logs.data?.length ? <p className="text-sm text-muted-foreground">No meals logged.</p> : <ul className="divide-y text-sm">{logs.data.slice(0, 15).map((l) => <li key={l.id} className="flex justify-between gap-2 py-2"><span>{l.foodName}{l.amount ? ` · ${l.amount} ${l.unit ?? ''}` : ''}{l.consumed !== 'ALL' ? <Badge tone="warning" className="ml-2">{l.consumed === 'NONE' ? 'Not eaten' : 'Partly eaten'}</Badge> : null}</span><span className="text-xs text-muted-foreground">{fmtDateTime(l.fedAt)}</span></li>)}</ul>}</QueryBoundary></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Diet history & notes</CardTitle><Button size="sm" variant="ghost" onClick={() => setNoteOpen(true)}><Plus /> Add</Button></CardHeader>
              <CardContent><QueryBoundary query={notes}>{!notes.data?.length ? <p className="text-sm text-muted-foreground">Record diet changes, appetite changes and food reactions.</p> : <ul className="divide-y text-sm">{notes.data.map((n) => <li key={n.id} className="py-2"><p><Badge className="mr-2">{titleCase(n.kind)}</Badge>{n.description}</p><p className="text-xs text-muted-foreground">{fmtDate(n.date)}</p></li>)}</ul>}</QueryBoundary></CardContent>
            </Card>
          </div>
          <QuickFormDialog open={planOpen} onOpenChange={setPlanOpen} title="New feeding plan" fields={[{ name: 'foodName', label: 'Food', required: true }, { name: 'foodType', label: 'Type', type: 'select', options: FOOD_TYPES, required: true, defaultValue: 'DRY' }, { name: 'portionAmount', label: 'Portion amount', type: 'number', step: '0.01', required: true }, { name: 'portionUnit', label: 'Unit', type: 'select', options: ['g', 'cup', 'can', 'pouch', 'piece', 'ml', 'oz'].map((u) => [u, u]), required: true, defaultValue: 'g' }, { name: 'times', label: 'Times (comma separated)', hint: 'e.g. 07:30, 18:00', defaultValue: '07:30, 18:00' }, { name: 'reminders', label: 'Feeding reminders', type: 'checkbox' }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
            onSubmit={async (v) => {
              const times = v.times.split(',').map((t) => t.trim()).filter(Boolean);
              if (times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new Error('Times must look like 07:30');
              await api.post(`/pets/${petId}/feeding-plans`, { foodName: v.foodName, foodType: v.foodType, portionAmount: Number(v.portionAmount), portionUnit: v.portionUnit, timesOfDay: times, remindersEnabled: v.reminders === 'true', notes: v.notes || undefined });
              inv('feeding-plans'); toast.success('Feeding plan saved');
            }} />
          <QuickFormDialog open={logOpen !== undefined} onOpenChange={(o) => !o && setLogOpen(undefined)} title="Log a meal" fields={[{ name: 'foodName', label: 'Food', required: true, defaultValue: logOpen?.foodName ?? '' }, { name: 'fedAt', label: 'Time', type: 'datetime-local', defaultValue: nowLocal() }, { name: 'amount', label: 'Amount', type: 'number', step: '0.01', defaultValue: logOpen?.portionAmount ?? '' }, { name: 'unit', label: 'Unit', defaultValue: logOpen?.portionUnit ?? 'g' }, { name: 'consumed', label: 'Eaten', type: 'select', options: [['ALL', 'All'], ['PARTIAL', 'Partly'], ['NONE', 'Not eaten']], defaultValue: 'ALL' }, { name: 'notes', label: 'Notes', type: 'textarea' }]}
            onSubmit={async (v) => { await api.post(`/pets/${petId}/feeding-logs`, { planId: logOpen?.id, foodName: v.foodName, fedAt: localToIso(v.fedAt), amount: v.amount ? Number(v.amount) : undefined, unit: v.unit || undefined, consumed: v.consumed || 'ALL', notes: v.notes || undefined }); inv('feeding-logs'); toast.success('Meal logged'); }} />
          <QuickFormDialog open={noteOpen} onOpenChange={setNoteOpen} title="Diet note" fields={[{ name: 'kind', label: 'Kind', type: 'select', options: [['DIET_CHANGE', 'Diet change'], ['RESTRICTION', 'Restriction'], ['PREFERENCE', 'Preference'], ['APPETITE', 'Appetite'], ['NOTE', 'Note']], required: true, defaultValue: 'NOTE' }, { name: 'date', label: 'Date', type: 'date', defaultValue: new Date().toISOString().slice(0, 10) }, { name: 'description', label: 'Description', type: 'textarea', required: true }]}
            onSubmit={async (v) => { await api.post(`/pets/${petId}/nutrition-logs`, { kind: v.kind, date: v.date, description: v.description }); inv('nutrition-logs'); toast.success('Saved'); }} />
        </>
      )}
    </>
  );
}
export default function NutritionPage() {
  return <Suspense><NutritionInner /></Suspense>;
}

'use client';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Plus, Scissors, Trash2 } from 'lucide-react';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { localToIso, nowLocal, QuickFormDialog } from '@/components/forms/quick-form';
import { PetScopeBar } from '@/components/pets/pet-scope-bar';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState , QueryBoundary } from '@/components/ui/states';
import { petKeys, usePetScope } from '@/features/pets/hooks';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { titleCase } from '@/lib/utils';

interface Entry { id: string; type: string; performedAt: string; performedBy?: string | null; notes: string | null; nextDueAt: string | null }
const GROOMING: [string, string][] = ['BATH', 'NAIL_TRIM', 'EAR_CLEANING', 'BRUSHING', 'HAIRCUT', 'PROFESSIONAL_GROOMING', 'OTHER'].map((t) => [t, titleCase(t)]);
const DENTAL: [string, string][] = ['BRUSHING', 'DENTAL_CHEW', 'PROFESSIONAL_CLEANING', 'DENTAL_EXAM', 'OTHER'].map((t) => [t, titleCase(t)]);

function List({ title, query, onDelete, onAdd }: { title: string; query: UseQueryResult<Entry[]>; onDelete: (id: string) => void; onAdd: () => void }) {
  const items = query.data;
  const upcoming = items?.filter((i) => i.nextDueAt && new Date(i.nextDueAt) > new Date()) ?? [];
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><Button size="sm" variant="outline" onClick={onAdd}><Plus /> Log</Button></CardHeader>
      <CardContent className="space-y-3">
        {upcoming.length > 0 && <div className="rounded-md bg-primary-soft/60 p-3 text-sm"><p className="mb-1 text-xs font-semibold text-primary">Scheduled</p>{upcoming.map((u) => <p key={u.id}>{titleCase(u.type)}: {fmtDate(u.nextDueAt)}</p>)}</div>}
        <QueryBoundary query={query}>{!items?.length ? <EmptyState icon={Scissors} title="Nothing logged" /> : <ul className="divide-y text-sm">{items.map((i) => <li key={i.id} className="flex items-start justify-between gap-2 py-2"><div><p className="font-medium">{titleCase(i.type)}</p><p className="text-xs text-muted-foreground">{fmtDate(i.performedAt)}{i.performedBy ? ` · ${i.performedBy}` : ''}{i.notes ? ` · ${i.notes}` : ''}</p></div><Button size="icon" variant="ghost" aria-label="Delete" onClick={() => onDelete(i.id)}><Trash2 /></Button></li>)}</ul>}</QueryBoundary>
      </CardContent>
    </Card>
  );
}

function GroomingInner() {
  const scope = usePetScope();
  const { petId } = scope;
  const qc = useQueryClient();
  const [open, setOpen] = useState<'grooming' | 'dental' | null>(null);
  const grooming = useQuery({ queryKey: petKeys.sub(petId ?? '', 'grooming'), queryFn: () => api.get<Entry[]>(`/pets/${petId}/grooming`), enabled: Boolean(petId) });
  const dental = useQuery({ queryKey: petKeys.sub(petId ?? '', 'dental'), queryFn: () => api.get<Entry[]>(`/pets/${petId}/dental`), enabled: Boolean(petId) });
  const delG = useMutation({ mutationFn: (id: string) => api.delete(`/grooming-logs/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: petKeys.sub(petId!, 'grooming') }) });
  const delD = useMutation({ mutationFn: (id: string) => api.delete(`/dental-logs/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: petKeys.sub(petId!, 'dental') }) });
  const { ask, dialog: confirmDialog } = useConfirm();
  return (
    <>
      {confirmDialog}
      <PageHeader title="Grooming & dental care" description="Baths, nails, ears, brushing, professional grooming and dental hygiene, with reminders for the next session." />
      <PetScopeBar scope={scope} />
      {petId && (
        <div className="grid gap-4 lg:grid-cols-2">
          <List title="Grooming" query={grooming} onDelete={(id) => ask({ title: 'Delete this grooming entry?', run: () => delG.mutateAsync(id) })} onAdd={() => setOpen('grooming')} />
          <List title="Dental care" query={dental} onDelete={(id) => ask({ title: 'Delete this dental care entry?', run: () => delD.mutateAsync(id) })} onAdd={() => setOpen('dental')} />
        </div>
      )}
      {petId && <QuickFormDialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open === 'dental' ? 'Log dental care' : 'Log grooming'}
        fields={[{ name: 'type', label: 'Type', type: 'select', options: open === 'dental' ? DENTAL : GROOMING, required: true }, { name: 'performedAt', label: 'When', type: 'datetime-local', defaultValue: nowLocal() }, ...(open === 'grooming' ? [{ name: 'performedBy', label: 'Groomer / by' }] : []), { name: 'nextDueAt', label: 'Next session (reminder)', type: 'date' as const }, { name: 'notes', label: 'Notes', type: 'textarea' as const }]}
        onSubmit={async (v) => {
          await api.post(`/pets/${petId}/${open}`, { type: v.type, performedAt: localToIso(v.performedAt), performedBy: v.performedBy || undefined, nextDueAt: v.nextDueAt ? new Date(`${v.nextDueAt}T09:00:00`).toISOString() : undefined, notes: v.notes || undefined });
          qc.invalidateQueries({ queryKey: petKeys.sub(petId, open!) }); toast.success('Saved');
        }} />}
    </>
  );
}
export default function GroomingPage() {
  return <Suspense><GroomingInner /></Suspense>;
}

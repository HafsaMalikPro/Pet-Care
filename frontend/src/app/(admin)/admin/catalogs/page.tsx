'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { type QuickField, QuickFormDialog } from '@/components/forms/quick-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSpecies } from '@/features/pets/hooks';
import { api } from '@/lib/api';

type Kind = 'species' | 'breeds' | 'vaccines' | 'medications' | 'foods';
type Row = Record<string, unknown> & { id: string; name: string; isActive: boolean };
const list = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
const joined = (v: unknown) => (Array.isArray(v) ? v.join(', ') : '');

export default function AdminCatalogs() {
  const qc = useQueryClient();
  const species = useSpecies();
  const [kind, setKind] = useState<Kind>('species');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const q = useQuery({ queryKey: ['admin', 'catalog', kind, search, page], queryFn: () => api.list<Row>(`/admin/catalogs/${kind}`, { query: { q: search || undefined, page, pageSize: 50 } }) });
  const row = edit && edit !== 'new' ? edit : null;
  const active: QuickField = { name: 'isActive', label: 'Active (selectable by users)', type: 'checkbox', defaultValue: row ? String(row.isActive) : 'true' };
  const source: QuickField = { name: 'source', label: 'Source (guideline or registry)', defaultValue: (row?.source as string) ?? '' };
  const speciesOpts = (species.data ?? []).map((s) => [s.code, s.name] as [string, string]);
  const fields: Record<Kind, QuickField[]> = {
    species: [{ name: 'name', label: 'Name', required: true, defaultValue: row?.name }, ...(row ? [] : [{ name: 'code', label: 'Code (e.g. FERRET)', required: true } as QuickField]), { name: 'sortOrder', label: 'Sort order', type: 'number', defaultValue: String(row?.sortOrder ?? 0) }, source, active],
    breeds: [{ name: 'name', label: 'Name', required: true, defaultValue: row?.name }, ...(row ? [] : [{ name: 'speciesCode', label: 'Species', type: 'select', required: true, options: speciesOpts } as QuickField]), source, active],
    vaccines: [{ name: 'name', label: 'Name', required: true, defaultValue: row?.name }, { name: 'speciesCodes', label: 'Species codes (comma separated)', defaultValue: joined(row?.speciesCodes) }, { name: 'targetDiseases', label: 'Target diseases (comma separated)', defaultValue: joined(row?.targetDiseases) }, source, active],
    medications: [{ name: 'name', label: 'Name', required: true, defaultValue: row?.name }, { name: 'activeIngredient', label: 'Active ingredient', required: true, defaultValue: (row?.activeIngredient as string) ?? '' }, { name: 'form', label: 'Form (tablet, injection…)', defaultValue: (row?.form as string) ?? '' }, { name: 'strengths', label: 'Strengths (comma separated)', defaultValue: joined(row?.strengths) }, { name: 'species', label: 'Species codes (comma separated)', defaultValue: joined(row?.species) }, source, active],
    foods: [{ name: 'name', label: 'Name', required: true, defaultValue: row?.name }, { name: 'brand', label: 'Brand', defaultValue: (row?.brand as string) ?? '' }, { name: 'type', label: 'Type', type: 'select', required: true, defaultValue: (row?.type as string) ?? 'DRY', options: [['DRY', 'Dry'], ['WET', 'Wet'], ['RAW', 'Raw'], ['HOMEMADE', 'Homemade'], ['TREAT', 'Treat'], ['SUPPLEMENT', 'Supplement'], ['OTHER', 'Other']] }, active],
  };
  const toBody = (v: Record<string, string>) => {
    const b: Record<string, unknown> = { name: v.name, isActive: v.isActive === 'true' };
    if (v.source) b.source = v.source;
    if (kind === 'species') { if (v.code) b.code = v.code.toUpperCase(); b.sortOrder = Number(v.sortOrder || 0); }
    if (kind === 'breeds' && v.speciesCode) b.speciesCode = v.speciesCode;
    if (kind === 'vaccines') { b.speciesCodes = list(v.speciesCodes); b.targetDiseases = list(v.targetDiseases); }
    if (kind === 'medications') Object.assign(b, { activeIngredient: v.activeIngredient, form: v.form || undefined, strengths: list(v.strengths), species: list(v.species) });
    if (kind === 'foods') Object.assign(b, { brand: v.brand || undefined, type: v.type });
    return b;
  };
  const detail = (r: Row) => kind === 'species' ? `${(r._count as { breeds: number; pets: number })?.breeds ?? 0} breeds · ${(r._count as { pets: number })?.pets ?? 0} pets` : kind === 'breeds' ? (r.species as { name: string })?.name : kind === 'vaccines' ? `${joined(r.speciesCodes)} · ${joined(r.targetDiseases)}` : kind === 'medications' ? `${r.activeIngredient}${r.form ? ` · ${r.form}` : ''}${(r.strengths as string[])?.length ? ` · ${joined(r.strengths)}` : ''}` : `${r.brand ?? ''} · ${String(r.type).toLowerCase()}`;
  return (
    <>
      <PageHeader title="Catalogs" description="Reference data users pick from. Deactivate instead of deleting so existing records keep their links." actions={<Button onClick={() => setEdit('new')}><Plus /> Add</Button>} />
      <Tabs value={kind} onValueChange={(v) => { setKind(v as Kind); setPage(1); setSearch(''); }}><TabsList>{(['species', 'breeds', 'vaccines', 'medications', 'foods'] as Kind[]).map((k) => <TabsTrigger key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</TabsTrigger>)}</TabsList></Tabs>
      {kind !== 'species' && <Input className="my-3 max-w-xs" placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search" />}
      <div className="mt-3">{q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={BookOpen} title="No entries" /> : (
        <Card><Table><THead><TR><TH>Name</TH><TH>Details</TH><TH>Source</TH><TH>Status</TH></TR></THead><TBody>
          {q.data.data.map((r) => <TR key={r.id} className="cursor-pointer" onClick={() => setEdit(r)}><TD className="font-medium">{r.name}{kind === 'species' && <span className="ml-1 font-mono text-xs text-muted-foreground">{String(r.code)}</span>}</TD><TD className="text-muted-foreground">{detail(r)}</TD><TD className="text-xs text-muted-foreground">{(r.source as string) ?? '—'}</TD><TD>{r.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}</TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}</div>
      <QuickFormDialog key={`${kind}-${row?.id ?? edit}`} open={Boolean(edit)} onOpenChange={(o) => !o && setEdit(null)} title={row ? `Edit ${row.name}` : `Add to ${kind}`} fields={fields[kind]}
        onSubmit={async (v) => { if (row) await api.patch(`/admin/catalogs/${kind}/${row.id}`, toBody(v)); else await api.post(`/admin/catalogs/${kind}`, toBody(v)); qc.invalidateQueries({ queryKey: ['admin', 'catalog', kind] }); qc.invalidateQueries({ queryKey: ['species'] }); toast.success('Saved'); }} />
    </>
  );
}

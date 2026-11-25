'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ArticleBody } from '@/components/content/article-body';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { Pagination, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';

interface Article { id: string; type: 'BLOG' | 'HELP' | 'LIBRARY'; slug: string; title: string; excerpt: string; body: string; category: string | null; status: string; publishedAt: string | null; source: string | null; updatedAt: string }
const TYPES: [Article['type'], string][] = [['BLOG', 'Blog'], ['HELP', 'Help centre'], ['LIBRARY', 'Pet-care library']];
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 120);
const pathFor = (a: Pick<Article, 'type' | 'slug'>) => `/${a.type === 'BLOG' ? 'blog' : a.type === 'HELP' ? 'help' : 'library'}/${a.slug}`;

function Editor({ article, onClose }: { article: Article | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ type: article?.type ?? 'BLOG', slug: article?.slug ?? '', title: article?.title ?? '', excerpt: article?.excerpt ?? '', body: article?.body ?? '', category: article?.category ?? '', source: article?.source ?? '' });
  const [slugTouched, setSlugTouched] = useState(Boolean(article));
  const inv = () => qc.invalidateQueries({ queryKey: ['admin', 'content'] });
  const save = useMutation({ mutationFn: () => (article ? api.put<Article>(`/admin/content/${article.id}`, { ...v, category: v.category || undefined, source: v.source || undefined }) : api.post<Article>('/admin/content', { ...v, category: v.category || undefined, source: v.source || undefined })), meta: { silent: true }, onSuccess: () => { inv(); toast.success('Saved'); onClose(); } });
  const status = useMutation({ mutationFn: (s: string) => api.post(`/admin/content/${article!.id}/status`, { status: s }), meta: { silent: true }, onSuccess: () => { inv(); toast.success('Status updated'); onClose(); } });
  const err = save.error ?? status.error;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent side="right" title={article ? 'Edit article' : 'New article'} description={article ? `${pathFor(article)} · ${article.status.toLowerCase()}` : undefined} className="sm:max-w-3xl">
      {err && <InlineAlert tone="danger" className="mb-3">{errorMessage(err)}</InlineAlert>}
      <Tabs defaultValue="write"><TabsList><TabsTrigger value="write">Write</TabsTrigger><TabsTrigger value="preview">Preview</TabsTrigger></TabsList>
        <TabsContent value="write" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Section" htmlFor="ar-type"><Select id="ar-type" value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as Article['type'] })}>{TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</Select></Field><Field label="Category" htmlFor="ar-cat"><Input id="ar-cat" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} /></Field></div>
          <Field label="Title" htmlFor="ar-title"><Input id="ar-title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value, slug: slugTouched ? v.slug : slugify(e.target.value) })} /></Field>
          <Field label="URL slug" htmlFor="ar-slug" hint={`Published at ${pathFor({ type: v.type, slug: v.slug || '…' })}`}><Input id="ar-slug" value={v.slug} onChange={(e) => { setSlugTouched(true); setV({ ...v, slug: e.target.value }); }} /></Field>
          <Field label="Summary" htmlFor="ar-ex"><Textarea id="ar-ex" rows={2} value={v.excerpt} onChange={(e) => setV({ ...v, excerpt: e.target.value })} maxLength={400} /></Field>
          <Field label="Body" htmlFor="ar-body" hint="Paragraphs separated by a blank line. Supports #/## headings, - lists, **bold** and [links](https://…)."><Textarea id="ar-body" rows={14} className="font-mono text-xs" value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          <Field label={v.type === 'LIBRARY' ? 'Source (required to publish)' : 'Source (optional)'} htmlFor="ar-src" hint="Cite vetted veterinary guidance, e.g. WSAVA Vaccination Guidelines 2024."><Input id="ar-src" value={v.source} onChange={(e) => setV({ ...v, source: e.target.value })} /></Field>
        </TabsContent>
        <TabsContent value="preview"><article className="prose-sm"><h1 className="mb-2 text-2xl font-semibold">{v.title || 'Untitled'}</h1><p className="mb-4 text-muted-foreground">{v.excerpt}</p><ArticleBody body={v.body} />{v.source && <p className="mt-6 text-xs text-muted-foreground">Source: {v.source}</p>}</article></TabsContent>
      </Tabs>
      <DialogFooter className="flex-wrap">
        {article && article.status !== 'PUBLISHED' && <Button variant="outline" loading={status.isPending} onClick={() => status.mutate('PUBLISHED')}>Publish</Button>}
        {article && article.status === 'PUBLISHED' && <Button variant="outline" loading={status.isPending} onClick={() => status.mutate('DRAFT')}>Unpublish</Button>}
        {article && article.status !== 'ARCHIVED' && <Button variant="ghost" onClick={() => status.mutate('ARCHIVED')}>Archive</Button>}
        <Button loading={save.isPending} onClick={() => save.mutate()}>Save {article ? 'changes' : 'draft'}</Button>
      </DialogFooter>
    </DialogContent></Dialog>
  );
}

export default function AdminContent() {
  const [f, setF] = useState({ type: '', status: '', q: '' });
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Article | 'new' | null>(null);
  const q = useQuery({ queryKey: ['admin', 'content', f, page], queryFn: () => api.list<Article>('/admin/content', { query: { type: f.type || undefined, status: f.status || undefined, q: f.q || undefined, page, pageSize: 25 } }) });
  return (
    <>
      <PageHeader title="Content" description="Blog, help centre and the pet-care library. Clinical library articles must cite a source." actions={<Button onClick={() => setEdit('new')}><Plus /> New article</Button>} />
      <div className="mb-4 flex flex-wrap gap-2"><Input className="max-w-xs" placeholder="Title" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} aria-label="Search" /><Select className="w-44" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} aria-label="Section"><option value="">All sections</option>{TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</Select><Select className="w-36" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="">Any status</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></Select></div>
      {q.isLoading ? <CardSkeleton rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={FileText} title="No articles" /> : (
        <Card><Table><THead><TR><TH>Title</TH><TH>Section</TH><TH>Category</TH><TH>Status</TH><TH>Updated</TH></TR></THead><TBody>
          {q.data.data.map((a) => <TR key={a.id} className="cursor-pointer" onClick={() => setEdit(a)}><TD className="font-medium">{a.title}<span className="block font-mono text-xs text-muted-foreground">{pathFor(a)}</span></TD><TD>{TYPES.find(([t]) => t === a.type)?.[1]}</TD><TD>{a.category ?? '—'}</TD><TD><StatusBadge status={a.status} /></TD><TD>{fmtDate(a.updatedAt)}</TD></TR>)}
        </TBody></Table><Pagination meta={q.data.meta} onPage={setPage} /></Card>
      )}
      {edit && <Editor key={edit === 'new' ? 'new' : edit.id} article={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

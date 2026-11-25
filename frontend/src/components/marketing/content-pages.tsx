import { ArrowLeft, BookOpen } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArticleBody } from '@/components/content/article-body';
import { serverGet } from '@/lib/server-api';

export type Section = 'BLOG' | 'HELP' | 'LIBRARY';
export const SECTION: Record<Section, { path: string; title: string; intro: string }> = {
  BLOG: { path: '/blog', title: 'Blog', intro: 'News and stories from the PetCare team.' },
  HELP: { path: '/help', title: 'Help centre', intro: 'How to use PetCare: accounts, pets, appointments, records and billing.' },
  LIBRARY: { path: '/library', title: 'Pet care library', intro: 'Practical guidance on pet health and care, based on published veterinary guidelines. It doesn’t replace advice from your veterinarian.' },
};
interface Row { id: string; slug: string; title: string; excerpt: string; category: string | null; publishedAt: string; source: string | null }
interface Article extends Row { body: string; sourceUpdatedAt: string | null; updatedAt: string; type: Section }
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export async function ArticleList({ type, searchParams }: { type: Section; searchParams: Promise<{ category?: string; page?: string; q?: string }> }) {
  const sp = await searchParams;
  const s = SECTION[type];
  const page = Math.max(1, Number(sp.page) || 1);
  const qs = new URLSearchParams({ type, page: String(page), pageSize: '12', ...(sp.category ? { category: sp.category } : {}), ...(sp.q ? { q: sp.q } : {}) });
  let res: Awaited<ReturnType<typeof serverGet<Row[]>>> = null;
  let failed = false;
  try { res = await serverGet<Row[]>(`/content?${qs}`); } catch { failed = true; }
  const rows = res?.data ?? [];
  const categories = (res?.meta?.categories as string[] | undefined) ?? [];
  const totalPages = Number(res?.meta?.totalPages ?? 1);
  const link = (p: Record<string, string | undefined>) => `${s.path}?${new URLSearchParams(Object.entries({ category: sp.category, q: sp.q, ...p }).filter((e): e is [string, string] => Boolean(e[1])))}`;
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">{s.title}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{s.intro}</p>
      <form className="mt-6 flex max-w-md gap-2" action={s.path}><input name="q" defaultValue={sp.q} placeholder="Search articles" aria-label="Search articles" className="h-10 flex-1 rounded-md border bg-surface px-3 text-sm" />{sp.category && <input type="hidden" name="category" value={sp.category} />}<button className="h-10 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Search</button></form>
      {!!categories.length && <div className="mt-4 flex flex-wrap gap-2 text-sm"><Link href={link({ category: undefined, page: undefined })} className={`rounded-full border px-3 py-1 ${!sp.category ? 'border-primary bg-primary-soft' : ''}`}>All</Link>{categories.map((c) => <Link key={c} href={link({ category: c, page: undefined })} className={`rounded-full border px-3 py-1 ${sp.category === c ? 'border-primary bg-primary-soft' : ''}`}>{c}</Link>)}</div>}
      {failed ? <p className="mt-10 rounded-md border border-danger/20 bg-danger-soft p-4 text-sm" role="alert">Articles couldn’t be loaded right now. Please try again shortly.</p>
        : !rows.length ? <div className="mt-12 flex flex-col items-center text-center text-muted-foreground"><BookOpen className="h-10 w-10" /><p className="mt-3 font-medium text-foreground">No articles {sp.q || sp.category ? 'match your search' : 'published yet'}</p>{type === 'HELP' && <p className="mt-1 text-sm">Signed in? <Link className="text-primary hover:underline" href="/support">Contact support</Link>.</p>}</div>
        : <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rows.map((a) => <li key={a.id}><Link href={`${s.path}/${a.slug}`} className="block h-full rounded-xl border bg-surface p-5 transition-colors hover:border-primary/40"><p className="text-xs text-muted-foreground">{a.category ?? s.title} · {day(a.publishedAt)}</p><p className="mt-1.5 font-semibold">{a.title}</p><p className="mt-1.5 line-clamp-3 text-sm text-muted-foreground">{a.excerpt}</p></Link></li>)}</ul>}
      {totalPages > 1 && <nav className="mt-8 flex justify-center gap-3 text-sm" aria-label="Pagination">{page > 1 && <Link className="text-primary hover:underline" href={link({ page: String(page - 1) })}>← Newer</Link>}<span className="text-muted-foreground">Page {page} of {totalPages}</span>{page < totalPages && <Link className="text-primary hover:underline" href={link({ page: String(page + 1) })}>Older →</Link>}</nav>}
    </div>
  );
}

export async function getArticle(type: Section, slug: string) {
  const res = await serverGet<Article>(`/content/${encodeURIComponent(slug)}`);
  if (!res || res.data.type !== type) return null;
  return res.data;
}

export async function ArticleView({ type, params }: { type: Section; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await getArticle(type, slug);
  if (!a) notFound();
  const s = SECTION[type];
  return (
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <Link href={s.path} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {s.title}</Link>
      <p className="mt-6 text-sm text-muted-foreground">{a.category ? `${a.category} · ` : ''}{day(a.publishedAt)}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">{a.title}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{a.excerpt}</p>
      <div className="mt-8"><ArticleBody body={a.body} /></div>
      {a.source && <p className="mt-10 border-t pt-4 text-sm text-muted-foreground">Source: {a.source}{a.sourceUpdatedAt ? ` (reviewed ${day(a.sourceUpdatedAt)})` : ''}</p>}
      {type === 'LIBRARY' && <p className="mt-4 rounded-md border border-warning/25 bg-warning-soft p-3 text-sm">General information only. Every pet is different. Ask your veterinarian about your pet, and contact a vet immediately in an emergency.</p>}
    </article>
  );
}

export async function articleMetadata(type: Section, params: Promise<{ slug: string }>) {
  const { slug } = await params;
  try {
    const a = await getArticle(type, slug);
    return a ? { title: `${a.title} · PetCare`, description: a.excerpt, openGraph: { title: a.title, description: a.excerpt, type: 'article' as const } } : { title: 'Not found · PetCare' };
  } catch { return { title: `${SECTION[type].title} · PetCare` }; }
}

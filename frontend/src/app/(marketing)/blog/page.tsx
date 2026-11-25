import type { Metadata } from 'next';
import { ArticleList, SECTION } from '@/components/marketing/content-pages';

export const metadata: Metadata = { title: `${SECTION.BLOG.title} · PetCare`, description: SECTION.BLOG.intro };
export default function Page({ searchParams }: { searchParams: Promise<{ category?: string; page?: string; q?: string }> }) {
  return <ArticleList type="BLOG" searchParams={searchParams} />;
}

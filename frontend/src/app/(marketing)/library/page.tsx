import type { Metadata } from 'next';
import { ArticleList, SECTION } from '@/components/marketing/content-pages';

export const metadata: Metadata = { title: `${SECTION.LIBRARY.title} · PetCare`, description: SECTION.LIBRARY.intro };
export default function Page({ searchParams }: { searchParams: Promise<{ category?: string; page?: string; q?: string }> }) {
  return <ArticleList type="LIBRARY" searchParams={searchParams} />;
}

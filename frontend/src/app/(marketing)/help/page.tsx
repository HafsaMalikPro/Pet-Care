import type { Metadata } from 'next';
import { ArticleList, SECTION } from '@/components/marketing/content-pages';

export const metadata: Metadata = { title: `${SECTION.HELP.title} · PetCare`, description: SECTION.HELP.intro };
export default function Page({ searchParams }: { searchParams: Promise<{ category?: string; page?: string; q?: string }> }) {
  return <ArticleList type="HELP" searchParams={searchParams} />;
}

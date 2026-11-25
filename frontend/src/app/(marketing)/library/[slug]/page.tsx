import { articleMetadata, ArticleView } from '@/components/marketing/content-pages';

export function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { return articleMetadata('LIBRARY', params); }
export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <ArticleView type="LIBRARY" params={params} />;
}

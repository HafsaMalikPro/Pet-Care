import { articleMetadata, ArticleView } from '@/components/marketing/content-pages';

export function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { return articleMetadata('BLOG', params); }
export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <ArticleView type="BLOG" params={params} />;
}

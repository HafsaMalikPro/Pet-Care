import { articleMetadata, ArticleView } from '@/components/marketing/content-pages';

export function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { return articleMetadata('HELP', params); }
export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <ArticleView type="HELP" params={params} />;
}

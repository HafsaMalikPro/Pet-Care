import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-lg flex-col items-center px-6 py-20 text-center" data-testid="not-found">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">The link may be out of date, or the page was moved.</p>
      <Link href="/" className="mt-6 text-sm font-medium text-primary hover:underline">Go to the home page</Link>
    </main>
  );
}

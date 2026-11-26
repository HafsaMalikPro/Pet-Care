'use client';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Shown when a page throws while rendering, instead of the framework's blank "Application error" screen. The app
 * shell (navigation) stays usable, "Try again" re-renders the page without a reload, and nothing typed elsewhere is
 * lost. The error is logged to the browser console only (no data leaves the device); `digest` is the server-side
 * id Next.js gives errors raised during server rendering, useful to support without exposing details.
 */
export function RouteError({ error, reset, home = '/' }: { error: Error & { digest?: string }; reset: () => void; home?: string }) {
  useEffect(() => { console.error('Page error', error); }, [error]);
  return (
    <div role="alert" className="mx-auto flex max-w-lg flex-col items-center px-6 py-16 text-center" data-testid="route-error">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger/10"><AlertTriangle className="h-5 w-5 text-danger" /></span>
      <h1 className="text-lg font-semibold">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your records are safe. Try again; if it keeps happening, contact support{error.digest ? ` and mention reference ${error.digest}` : ''}.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={reset}><RefreshCw /> Try again</Button>
        <Button variant="outline" asChild><Link href={home}><Home /> Go to start</Link></Button>
      </div>
    </div>
  );
}

'use client';
import './globals.css';
import { RouteError } from '@/components/layout/route-error';

/** Last resort when the root layout itself fails: renders its own document. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body><RouteError error={error} reset={reset} /></body>
    </html>
  );
}

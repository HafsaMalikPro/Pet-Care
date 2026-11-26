import type { Metadata } from 'next';

/** Shared medical summaries are private to whoever holds the link: never indexed, never sent as a referrer. */
export const metadata: Metadata = {
  title: 'Shared pet medical summary',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

export default function SharedLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-background">{children}</div>;
}

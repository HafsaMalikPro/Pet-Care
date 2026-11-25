import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { connection } from 'next/server';
import './globals.css';
import { Providers } from './providers';

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta', display: 'swap' });
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'PetCare: everything your pet needs, in one place', template: '%s · PetCare' },
  description: 'PetCare connects pet owners, veterinarians and clinics: portable medical records, appointment booking, medication and vaccination tracking, household care and complete clinic management.',
  applicationName: 'PetCare',
  openGraph: { type: 'website', siteName: 'PetCare', title: 'PetCare', description: 'Everything your pet needs, in one place, from everyday care to professional veterinary treatment.' },
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = { themeColor: '#6941c6', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Nonce-based CSP (src/proxy.ts): every page renders per request so Next.js can stamp the request's nonce on its
  // scripts. A statically prerendered page would carry no nonce and be blocked by the policy.
  await connection();
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="min-h-dvh font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

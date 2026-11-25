import Link from 'next/link';
import { Logo } from '@/components/layout/app-shell';
import { MarketingNavActions } from './nav-actions';

const LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/pet-health', label: 'Pet health' },
  { href: '/for-clinics', label: 'For clinics' },
  { href: '/clinics', label: 'Find a clinic' },
  { href: '/library', label: 'Pet care library' },
];

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b bg-surface/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-5 text-sm text-foreground/80 lg:flex" aria-label="Primary">
            {LINKS.map((l) => <Link key={l.href} href={l.href} className="hover:text-foreground">{l.label}</Link>)}
          </nav>
          <div className="ml-auto"><MarketingNavActions links={LINKS} /></div>
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="border-t bg-surface">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div><Logo /><p className="mt-3 max-w-xs text-sm text-muted-foreground">Everything your pet needs, in one place, from everyday care to professional veterinary treatment.</p></div>
          <FooterCol title="Product" links={[['/features', 'Features'], ['/how-it-works', 'How it works'], ['/for-clinics', 'For veterinary clinics']]} />
          <FooterCol title="Resources" links={[['/library', 'Pet care library'], ['/blog', 'Blog'], ['/help', 'Help center'], ['/clinics', 'Clinic directory']]} />
          <FooterCol title="Company" links={[['/about', 'About'], ['/contact', 'Contact'], ['/privacy', 'Privacy policy'], ['/terms', 'Terms of service']]} />
        </div>
        <div className="border-t py-5 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} PetCare. PetCare does not replace professional veterinary advice. In an emergency, contact a veterinarian immediately.</div>
      </footer>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <ul className="mt-3 space-y-2 text-sm text-muted-foreground">{links.map(([h, l]) => <li key={h}><Link href={h} className="hover:text-foreground">{l}</Link></li>)}</ul>
    </div>
  );
}

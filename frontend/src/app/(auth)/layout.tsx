import { Check } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Logo } from '@/components/layout/app-shell';

const POINTS = ['A portable medical passport that stays with your pet, not with one clinic', 'Reminders that follow real appointment and prescription changes', 'Shared care for your whole household'];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-4 py-8 sm:px-10">
        <Logo />
        <main id="main" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</main>
        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} PetCare · <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link></p>
      </div>
      <div className="relative hidden p-4 lg:block">
        <div className="relative h-full overflow-hidden rounded-[32px]">
          <Image src="/images/senior-dog.jpg" alt="" fill priority sizes="50vw" className="object-cover object-[55%_40%]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#2a1366]/90 via-[#4c2a9e]/35 to-transparent" />
          <div className="relative flex h-full flex-col justify-end p-12 text-white">
            <p className="max-w-md text-[28px] font-bold leading-snug">Everything your pet needs, in one place, from everyday care to professional veterinary treatment.</p>
            <ul className="mt-6 space-y-3 text-sm text-white/90">
              {POINTS.map((p) => <li key={p} className="flex items-start gap-2.5"><span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20"><Check className="h-3 w-3" /></span>{p}</li>)}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

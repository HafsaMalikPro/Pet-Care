'use client';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSession } from '@/hooks/use-session';

export function MarketingNavActions({ links }: { links: { href: string; label: string }[] }) {
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {me ? (
        <Button asChild size="sm"><Link href="/dashboard">Open dashboard</Link></Button>
      ) : (
        <>
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link href="/login">Sign in</Link></Button>
          <Button asChild size="sm"><Link href="/register">Get started free</Link></Button>
        </>
      )}
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Trigger className="rounded-md p-2 hover:bg-muted lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/30" />
          <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 w-72 max-w-[85vw] bg-surface p-5 shadow-xl">
            <DialogPrimitive.Title className="text-sm font-semibold">Menu</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Site navigation</DialogPrimitive.Description>
            <DialogPrimitive.Close className="absolute right-3 top-3 rounded-md p-1.5 hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></DialogPrimitive.Close>
            <nav className="mt-6 flex flex-col gap-1">
              {links.map((l) => <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-md px-2 py-2 text-sm hover:bg-muted">{l.label}</Link>)}
              {!me && <Link href="/login" onClick={() => setOpen(false)} className="rounded-md px-2 py-2 text-sm hover:bg-muted">Sign in</Link>}
            </nav>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}

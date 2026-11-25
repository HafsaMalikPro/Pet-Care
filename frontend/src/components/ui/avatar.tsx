'use client';
import * as A from '@radix-ui/react-avatar';
import { cn } from '@/lib/utils';

export function Avatar({ src, fallback, className }: { src?: string | null; fallback: string; className?: string }) {
  return (
    <A.Root className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-semibold text-secondary-foreground', className)}>
      {src && <A.Image src={src} alt="" className="h-full w-full object-cover" />}
      <A.Fallback delayMs={src ? 400 : 0}>{fallback}</A.Fallback>
    </A.Root>
  );
}

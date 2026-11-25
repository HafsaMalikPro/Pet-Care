'use client';
import * as T from '@radix-ui/react-tabs';
import * as React from 'react';
import { cn } from '@/lib/utils';

export const Tabs = T.Root;
export function TabsList({ className, ...props }: React.ComponentPropsWithoutRef<typeof T.List>) {
  return <T.List className={cn('inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl bg-muted p-1 ring-1 ring-border/70 [scrollbar-width:none]', className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentPropsWithoutRef<typeof T.Trigger>) {
  return <T.Trigger className={cn('whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-surface data-[state=active]:text-primary data-[state=active]:shadow-[0_1px_3px_rgb(27_24_48/0.08)] cursor-pointer', className)} {...props} />;
}
export const TabsContent = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof T.Content>) => <T.Content className={cn('pt-5 focus:outline-none', className)} {...props} />;

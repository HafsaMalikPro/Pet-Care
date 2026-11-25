'use client';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Bell, Building2, ChevronDown, LogOut, Menu, PawPrint, Settings, ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { DemoBadge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { isPlatformAdmin, useLogout } from '@/hooks/use-session';
import { api } from '@/lib/api';
import { cn, initials } from '@/lib/utils';
import type { Me } from '@/types/api';
import { type NavGroup, visibleNav } from './nav';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn('flex items-center gap-2.5 font-bold text-foreground', className)}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#8b5cf6] to-primary text-white shadow-[0_6px_14px_-6px_rgb(105_65_198/0.8)]"><PawPrint className="h-[18px] w-[18px]" /></span>
      <span className="text-lg tracking-tight">Pet<span className="text-primary">Care</span></span>
    </Link>
  );
}

function SidebarNav({ groups, permissions, onNavigate }: { groups: NavGroup[]; permissions?: string[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-6" aria-label="Main">
      {visibleNav(groups, permissions).map(({ label, items }, i) => {
        return (
          <div key={i}>
            {label && <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/70">{label}</p>}
            <ul className="space-y-1">
              {items.map((it) => {
                const active = pathname === it.href || pathname.startsWith(`${it.href}/`);
                return (
                  <li key={it.href}>
                    <Link href={it.href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                      className={cn('group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors', active ? 'bg-primary-soft font-semibold text-primary' : 'font-medium text-foreground/75 hover:bg-muted hover:text-foreground')}>
                      {active && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary" aria-hidden />}
                      <it.icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')} />
                      {it.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function AreaSwitcher({ me, current }: { me: Me; current: string }) {
  const router = useRouter();
  const admin = isPlatformAdmin(me);
  if (!me.clinics.length && !admin) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2.5 text-left text-sm hover:bg-primary-soft cursor-pointer">
        <span className="flex min-w-0 items-center gap-2"><Building2 className="h-4 w-4 shrink-0 text-primary" /><span className="truncate font-semibold">{current}</span></span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => router.push('/dashboard')}><PawPrint /> My pets</DropdownMenuItem>
        {me.clinics.map((c) => (
          <DropdownMenuItem key={c.clinicId} onSelect={() => { try { localStorage.setItem('pc_clinic', c.clinicId); } catch { /* ignore */ } router.push(`/clinic/dashboard?clinic=${c.clinicId}`); }}>
            <Building2 /> <span className="truncate">{c.name}</span>
          </DropdownMenuItem>
        ))}
        {admin && (<><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => router.push('/admin/dashboard')}><ShieldCheck /> Platform admin</DropdownMenuItem></>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NotificationBell() {
  useRealtimeInvalidate('notification', [['notifications']]);
  const { data } = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => api.get<{ unread: number }>('/notifications/unread-count'), refetchInterval: 60_000, meta: { silent: true } });
  const unread = data?.unread ?? 0;
  return (
    <Link href="/notifications" className="relative flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary transition-colors hover:bg-secondary" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
      <Bell className="h-[18px] w-[18px]" />
      {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white ring-2 ring-surface">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}

export function AppShell({ me, groups, permissions, areaLabel, children, banner }: { me: Me; groups: NavGroup[]; permissions?: string[]; areaLabel: string; children: React.ReactNode; banner?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const logout = useLogout();
  const sidebar = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-[72px] items-center px-5"><Logo /></div>
      <div className="px-4 pb-4"><AreaSwitcher me={me} current={areaLabel} /></div>
      <div className="flex-1 overflow-y-auto px-4 pb-4"><SidebarNav groups={groups} permissions={permissions} onNavigate={onNavigate} /></div>
      <div className="border-t border-border/70 p-4">
        <Link href="/settings" onClick={onNavigate} className="flex items-center gap-3 rounded-2xl bg-muted/70 p-3 transition-colors hover:bg-primary-soft">
          <Avatar fallback={initials(me.profile.firstName, me.profile.lastName)} className="h-10 w-10 bg-gradient-to-br from-[#c4b5fd] to-[#a78bfa] text-white" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{me.profile.firstName} {me.profile.lastName}</span>
            <span className="block truncate text-xs text-muted-foreground">{areaLabel === 'My pets' ? 'Pet parent' : areaLabel}</span>
          </span>
        </Link>
      </div>
    </div>
  );
  return (
    <div className="min-h-dvh lg:pl-[272px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[272px] border-r border-border/70 bg-surface lg:block">{sidebar()}</aside>
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/30 lg:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r bg-surface shadow-xl lg:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Main navigation</DialogPrimitive.Description>
            <DialogPrimitive.Close className="absolute right-3 top-3.5 rounded-md p-1.5 hover:bg-muted" aria-label="Close menu"><X className="h-4 w-4" /></DialogPrimitive.Close>
            {sidebar(() => setOpen(false))}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <header className="sticky top-0 z-20 flex h-[72px] items-center gap-2 border-b border-border/60 bg-background/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
        <button className="-ml-1 rounded-md p-2 hover:bg-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
        <div className="lg:hidden"><Logo /></div>
        <div className="ml-auto flex items-center gap-2">
          {me.isDemo && <DemoBadge className="mr-1 hidden sm:inline-flex" />}
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-3 hover:border-primary/30 hover:bg-primary-soft cursor-pointer" aria-label="Account menu">
              <Avatar fallback={initials(me.profile.firstName, me.profile.lastName)} className="h-8 w-8 bg-gradient-to-br from-[#c4b5fd] to-[#a78bfa] text-white" />
              <span className="hidden text-sm font-semibold md:inline">{me.profile.firstName}</span>
              <ChevronDown className="hidden h-4 w-4 text-muted-foreground md:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel><span className="block font-medium text-foreground">{me.profile.firstName} {me.profile.lastName}</span>{me.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild><Link href="/settings"><Settings /> Account settings</Link></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => logout(false)}><LogOut /> Sign out</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => logout(true)}><LogOut /> Sign out of all devices</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      {banner}
      <main id="main" className="mx-auto w-full max-w-[1400px] px-4 py-7 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}

export function FullPageLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading">
      <div className="flex items-center gap-3 text-sm text-muted-foreground"><span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" /> Loading PetCare…</div>
    </div>
  );
}

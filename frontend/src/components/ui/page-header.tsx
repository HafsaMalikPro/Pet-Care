import * as React from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({ title, description, actions, className, eyebrow }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string; eyebrow?: React.ReactNode }) {
  return (
    <div className={cn('mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon: Icon, tone = 'primary' }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; tone?: 'primary' | 'accent' | 'warning' | 'success' | 'danger' }) {
  const tones = { primary: 'bg-primary-soft text-primary', accent: 'bg-accent-soft text-accent', warning: 'bg-warning-soft text-warning', success: 'bg-success-soft text-success', danger: 'bg-danger-soft text-danger' };
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border/80 bg-surface p-5 shadow-[var(--shadow-card)]">
      {Icon && <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', tones[tone])}><Icon className="h-5 w-5" /></span>}
      <div className="min-w-0">
        <p className="line-clamp-2 text-xs font-medium leading-snug text-muted-foreground" title={label}>{label}</p>
        <p className="mt-0.5 text-2xl font-bold tabular-nums leading-tight">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

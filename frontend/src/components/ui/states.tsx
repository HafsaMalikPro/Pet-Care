import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import * as React from 'react';
import { ApiError, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { CardSkeleton } from './skeleton';

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: { icon?: React.ComponentType<{ className?: string }>; title: string; description?: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface/70 px-6 py-12 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f3f0ff] to-[#ddd6fe]"><Icon className="h-6 w-6 text-primary" /></div>
      <p className="text-base font-bold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  // Retrying cannot fix a permission or not-found answer, so only offer it for transient failures.
  const permanent = error instanceof ApiError && (error.status === 403 || error.status === 404);
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center rounded-2xl border border-danger/15 bg-danger-soft/40 px-6 py-10 text-center', className)}>
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger/10"><AlertTriangle className="h-5 w-5 text-danger" /></span>
      <p className="text-sm font-bold text-foreground">{error instanceof ApiError && error.status === 403 ? 'You don’t have access to this' : 'We couldn’t load this'}</p>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{errorMessage(error)}</p>
      {onRetry && !permanent && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}><RefreshCw /> Try again</Button>}
    </div>
  );
}

export function InlineAlert({ tone = 'info', title, children, className }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: string; children?: React.ReactNode; className?: string }) {
  const tones = { info: 'bg-info-soft border-info/20', warning: 'bg-warning-soft border-warning/25', danger: 'bg-danger-soft border-danger/20', success: 'bg-success-soft border-success/20' };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('rounded-xl border px-4 py-3 text-sm', tones[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className="text-foreground/80">{children}</div>}
    </div>
  );
}

/**
 * Loading and error handling for one query section: a skeleton while loading, an error with retry when the request
 * failed, otherwise the children. Prevents a failed load from looking like an empty list.
 */
export function QueryBoundary({ query, rows = 3, children }: { query: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; rows?: number; children: React.ReactNode }) {
  if (query.isLoading) return <CardSkeleton rows={rows} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return <>{children}</>;
}

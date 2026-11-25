'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { QuickFormDialog } from '@/components/forms/quick-form';
import { type Ticket, TicketThread } from '@/components/support/ticket-thread';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { StatusBadge } from '@/components/ui/status-badge';
import { api, errorMessage } from '@/lib/api';
import { fromNow } from '@/lib/format';
import { cn, titleCase } from '@/lib/utils';

const CATEGORIES: [string, string][] = ['ACCOUNT', 'BILLING', 'APPOINTMENTS', 'MEDICAL_RECORDS', 'CLINIC', 'PRIVACY', 'BUG', 'OTHER'].map((c) => [c, titleCase(c)]);

function Inner() {
  const qc = useQueryClient();
  const router = useRouter();
  const sel = useSearchParams().get('t');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['support', 'tickets'], queryFn: () => api.get<{ id: string; subject: string; category: string; status: string; updatedAt: string }[]>('/support/tickets') });
  const current = sel ?? list.data?.[0]?.id ?? null;
  const t = useQuery({ queryKey: ['support', 'ticket', current], queryFn: () => api.get<Ticket>(`/support/tickets/${current}`), enabled: Boolean(current) });
  const reply = useMutation({ mutationFn: (body: string) => api.post<Ticket>(`/support/tickets/${current}/messages`, { body }), meta: { silent: true }, onSuccess: (d) => { qc.setQueryData(['support', 'ticket', current], d); qc.invalidateQueries({ queryKey: ['support', 'tickets'] }); } });
  return (
    <>
      <PageHeader title="Support" description={<>Questions about your account, billing or the app. For medical questions, contact your clinic. Try the <Link className="text-primary hover:underline" href="/help">help centre</Link> first for quick answers.</>} actions={<Button onClick={() => setCreating(true)}><Plus /> New request</Button>} />
      {list.isLoading ? <CardSkeleton rows={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState icon={LifeBuoy} title="No support requests" description="We usually reply within one business day." /> : (
        <div className="grid gap-4 md:grid-cols-[280px_1fr]">
          <Card><CardContent className="p-0"><ul className="divide-y">{list.data.map((x) => <li key={x.id}><button className={cn('w-full cursor-pointer px-3 py-2.5 text-left text-sm hover:bg-muted', current === x.id && 'bg-muted')} onClick={() => router.replace(`/support?t=${x.id}`)}><p className="truncate font-medium">{x.subject}</p><p className="flex items-center gap-2 text-xs text-muted-foreground"><StatusBadge status={x.status} />{fromNow(x.updatedAt)}</p></button></li>)}</ul></CardContent></Card>
          <Card><CardHeader><CardTitle>{t.data?.subject ?? '…'}</CardTitle>{t.data && <StatusBadge status={t.data.status} />}</CardHeader><CardContent>{t.data ? <TicketThread t={t.data} staff={false} onReply={(b) => reply.mutateAsync(b)} sending={reply.isPending} error={reply.error ? errorMessage(reply.error) : null} /> : <CardSkeleton />}</CardContent></Card>
        </div>
      )}
      <QuickFormDialog open={creating} onOpenChange={setCreating} title="New support request" fields={[{ name: 'subject', label: 'Subject', required: true }, { name: 'category', label: 'Topic', type: 'select', required: true, defaultValue: 'ACCOUNT', options: CATEGORIES }, { name: 'body', label: 'Describe the problem', type: 'textarea', required: true, hint: 'Please don’t include passwords or card numbers.' }]}
        onSubmit={async (v) => { const tk = await api.post<Ticket>('/support/tickets', v); qc.invalidateQueries({ queryKey: ['support'] }); toast.success('Request sent'); router.replace(`/support?t=${tk.id}`); }} />
    </>
  );
}
export default function SupportPage() { return <Suspense><Inner /></Suspense>; }

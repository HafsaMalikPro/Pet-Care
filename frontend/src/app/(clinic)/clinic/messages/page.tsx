'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConversationList, type ConversationRow, type Thread, ThreadView } from '@/components/messaging/chat';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { clinicKeys, useClinic } from '@/features/clinic/context';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';
import { api, errorMessage } from '@/lib/api';

export default function ClinicMessagesPage() {
  const clinic = useClinic();
  const qc = useQueryClient();
  const [status, setStatus] = useState<'OPEN' | 'CLOSED' | ''>('OPEN');
  const [sel, setSel] = useState<string | null>(null);
  const base = clinicKeys.sub(clinic.clinicId, 'conversations');
  useRealtimeInvalidate('message', [base]);
  const list = useQuery({ queryKey: [...base, status], queryFn: () => api.list<ConversationRow>('/clinic/conversations', { clinic: true, query: { status: status || undefined, pageSize: 50 } }) });
  const current = sel ?? list.data?.data[0]?.id ?? null;
  const thread = useQuery({ queryKey: [...base, 'thread', current], queryFn: () => api.get<Thread>(`/clinic/conversations/${current}`, { clinic: true }), enabled: Boolean(current) });
  const inv = () => qc.invalidateQueries({ queryKey: base });
  const send = useMutation({ mutationFn: (v: { body: string; clientMessageId: string; attachmentIds: string[] }) => api.post<Thread>(`/clinic/conversations/${current}/messages`, v, { clinic: true }), meta: { silent: true }, onSuccess: inv });
  const setConvStatus = useMutation({ mutationFn: (s: 'OPEN' | 'CLOSED') => api.post(`/clinic/conversations/${current}/status`, { status: s }, { clinic: true }), onSuccess: inv });
  const t = thread.data;
  return (
    <>
      <PageHeader title="Messages" description="Client questions. Bold conversations are waiting for a reply." actions={<Select value={status} onChange={(e) => { setStatus(e.target.value as 'OPEN' | 'CLOSED' | ''); setSel(null); }} aria-label="Status"><option value="OPEN">Open</option><option value="CLOSED">Closed</option><option value="">All</option></Select>} />
      {list.isLoading ? <CardSkeleton rows={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.data.length ? <EmptyState icon={MessageSquare} title="No conversations" /> : (
        <Card className="grid h-[70vh] grid-cols-1 overflow-hidden md:grid-cols-[300px_1fr]">
          <div className="overflow-y-auto border-b md:border-b-0 md:border-r"><ConversationList rows={list.data.data} selected={current} onSelect={setSel} side="clinic" /></div>
          <div className="min-h-0">{t ? <>
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2"><div><p className="font-medium">{t.subject}</p><p className="text-xs text-muted-foreground">{t.pet ? <Link className="text-primary hover:underline" href={`/clinic/patients/${t.pet.id}`}>{t.pet.name} ({t.pet.species.name})</Link> : 'General question'}</p></div>
              <Button size="sm" variant="outline" loading={setConvStatus.isPending} onClick={() => setConvStatus.mutate(t.status === 'OPEN' ? 'CLOSED' : 'OPEN')}>{t.status === 'OPEN' ? 'Close' : 'Reopen'}</Button></div>
            <div className="h-[calc(100%-52px)]"><ThreadView thread={t} side="clinic" onSend={(body, clientMessageId, attachmentIds) => send.mutateAsync({ body, clientMessageId, attachmentIds })} canSend /></div>
          </> : <CardSkeleton />}</div>
        </Card>
      )}
    </>
  );
}

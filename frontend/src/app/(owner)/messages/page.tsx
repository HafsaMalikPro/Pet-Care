'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ConversationList, type ConversationRow, type Thread, ThreadView } from '@/components/messaging/chat';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, InlineAlert } from '@/components/ui/states';
import { usePets } from '@/features/pets/hooks';
import { useRealtimeInvalidate } from '@/hooks/use-realtime';
import { api, errorMessage } from '@/lib/api';

function NewConversation({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const clinics = useQuery({ queryKey: ['conversations', 'clinics'], queryFn: () => api.get<{ id: string; name: string }[]>('/conversations/clinics') });
  const pets = usePets();
  const [v, setV] = useState({ clinicId: '', petId: '', subject: '', body: '' });
  const create = useMutation({ mutationFn: () => api.post<Thread>('/conversations', { clinicId: v.clinicId || clinics.data?.[0]?.id, petId: v.petId || undefined, subject: v.subject, body: v.body }), meta: { silent: true }, onSuccess: (t) => onCreated(t.id) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title="Message a clinic">
      {clinics.data && !clinics.data.length ? <InlineAlert>You can message clinics once you’ve booked an appointment with them or shared a pet’s records.</InlineAlert> : <>
        {create.error && <InlineAlert tone="danger" className="mb-3">{errorMessage(create.error)}</InlineAlert>}
        <div className="space-y-3">
          <Field label="Clinic" htmlFor="nc-clinic"><Select id="nc-clinic" value={v.clinicId || clinics.data?.[0]?.id || ''} onChange={(e) => setV({ ...v, clinicId: e.target.value })}>{clinics.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="About (optional)" htmlFor="nc-pet"><Select id="nc-pet" value={v.petId} onChange={(e) => setV({ ...v, petId: e.target.value })}><option value="">General question</option>{pets.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Subject" htmlFor="nc-subj"><Input id="nc-subj" value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} maxLength={140} /></Field>
          <Field label="Message" htmlFor="nc-body"><Textarea id="nc-body" rows={4} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} maxLength={5000} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={create.isPending} disabled={v.subject.trim().length < 2 || !v.body.trim()} onClick={() => create.mutate()}>Send</Button></DialogFooter>
      </>}
    </DialogContent></Dialog>
  );
}

function Inner() {
  const qc = useQueryClient();
  const router = useRouter();
  const selected = useSearchParams().get('c');
  const [creating, setCreating] = useState(false);
  useRealtimeInvalidate('message', [['conversations']]);
  const list = useQuery({ queryKey: ['conversations'], queryFn: () => api.get<ConversationRow[]>('/conversations') });
  const current = selected ?? list.data?.[0]?.id ?? null;
  const thread = useQuery({ queryKey: ['conversations', current], queryFn: () => api.get<Thread>(`/conversations/${current}`), enabled: Boolean(current) });
  const send = useMutation({ mutationFn: (v: { body: string; clientMessageId: string; attachmentIds: string[] }) => api.post<Thread>(`/conversations/${current}/messages`, v), meta: { silent: true }, onSuccess: (t) => { qc.setQueryData(['conversations', current], t); qc.invalidateQueries({ queryKey: ['conversations'], exact: true }); } });
  const select = (id: string) => router.replace(`/messages?c=${id}`);
  return (
    <>
      <PageHeader title="Messages" description="Non-urgent questions to clinics you’ve visited." actions={<Button onClick={() => setCreating(true)}><Plus /> New message</Button>} />
      {list.isLoading ? <CardSkeleton rows={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState icon={MessageSquare} title="No conversations yet" description="Ask a clinic about results, medication or follow-ups." /> : (
        <Card className="grid h-[70vh] grid-cols-1 overflow-hidden md:grid-cols-[280px_1fr]">
          <div className="overflow-y-auto border-b md:border-b-0 md:border-r"><ConversationList rows={list.data} selected={current} onSelect={select} side="owner" /></div>
          <div className="min-h-0">{thread.data ? <><div className="border-b px-3 py-2"><p className="font-medium">{thread.data.subject}</p><p className="text-xs text-muted-foreground">{thread.data.clinic.name}{thread.data.pet ? ` · ${thread.data.pet.name}` : ''}</p></div><div className="h-[calc(100%-52px)]"><ThreadView thread={thread.data} side="owner" onSend={(body, clientMessageId, attachmentIds) => send.mutateAsync({ body, clientMessageId, attachmentIds })} canSend={thread.data.status === 'OPEN'} closedNote="The clinic closed this conversation. Start a new message if you need more help." /></div></> : <CardSkeleton />}</div>
        </Card>
      )}
      {creating && <NewConversation onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); qc.invalidateQueries({ queryKey: ['conversations'] }); select(id); }} />}
    </>
  );
}
export default function MessagesPage() {
  return <Suspense><Inner /></Suspense>;
}

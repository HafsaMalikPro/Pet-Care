'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bot, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Textarea } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CardSkeleton } from '@/components/ui/skeleton';
import { ErrorState, InlineAlert } from '@/components/ui/states';
import { Switch } from '@/components/ui/switch';
import { usePets } from '@/features/pets/hooks';
import { api, errorMessage } from '@/lib/api';
import { fromNow } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Source { title: string; path: string; source: string | null }
interface Turn { role: 'user' | 'assistant'; content: string; escalation?: boolean; sources?: Source[] }
interface ChatRes { reply: string; escalation: boolean; disclaimer: string; conversationId: string | null; stored: boolean; sources: Source[] }
interface Status { enabled: boolean; disclaimer: string; retentionOptions: number[] }
const SUGGESTIONS = ['Summarize my pet’s medical history', 'Explain the latest lab results in plain language', 'Help me prepare questions for our next vet visit', 'Organize the symptoms I’ve noticed into a note for the vet'];

export default function AssistantPage() {
  const qc = useQueryClient();
  const pets = usePets();
  const status = useQuery({ queryKey: ['assistant', 'status'], queryFn: () => api.get<Status>('/assistant/status') });
  const saved = useQuery({ queryKey: ['assistant', 'conversations'], queryFn: () => api.get<{ id: string; title: string; updatedAt: string; retainUntil: string | null }[]>('/assistant/conversations') });
  const [petId, setPetId] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [store, setStore] = useState(false);
  const [retention, setRetention] = useState(30);
  const [input, setInput] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns.length]);

  const send = useMutation({
    mutationFn: (message: string) => api.post<ChatRes>('/assistant/chat', { message, petId: conversationId ? undefined : petId || undefined, conversationId: conversationId ?? undefined, store: conversationId ? undefined : store, retentionDays: store && !conversationId ? retention : undefined, history: conversationId ? undefined : turns.map(({ role, content }) => ({ role, content })) }),
    meta: { silent: true },
    onSuccess: (r, message) => { setTurns((t) => [...t, { role: 'user', content: message }, { role: 'assistant', content: r.reply, escalation: r.escalation, sources: r.sources }]); setInput(''); if (r.conversationId) { setConversationId(r.conversationId); qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }); } },
  });
  const open = async (id: string) => {
    const c = await api.get<{ id: string; petId: string | null; messages: { role: 'user' | 'assistant'; content: string; escalation: boolean }[] }>(`/assistant/conversations/${id}`);
    setConversationId(c.id); setPetId(c.petId ?? ''); setTurns(c.messages); setStore(true);
  };
  const [clearAll, setClearAll] = useState(false);
  const delAll = useMutation({ mutationFn: () => api.delete<{ deleted: number }>('/assistant/conversations'), onSuccess: (r) => { setConversationId(null); setTurns([]); setClearAll(false); qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }); toast.success(`${r.deleted} conversation(s) deleted`); } });
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/assistant/conversations/${id}`), onSuccess: (_d, id) => { if (id === conversationId) { setConversationId(null); setTurns([]); } qc.invalidateQueries({ queryKey: ['assistant', 'conversations'] }); } });
  const reset = () => { setConversationId(null); setTurns([]); send.reset(); };
  const submit = (m = input) => { if (m.trim() && !send.isPending) send.mutate(m.trim()); };

  if (status.isLoading) return <CardSkeleton rows={4} />;
  if (status.isError) return <ErrorState error={status.error} onRetry={() => status.refetch()} />;
  return (
    <>
      <PageHeader title="Care assistant" description="Plain-language explanations of your pet’s records and general care. It never diagnoses, prescribes or suggests doses." actions={<Badge tone="warning">Optional · AI</Badge>} />
      {!status.data?.enabled && <InlineAlert className="mb-4" title="Assistant not configured">The AI assistant isn’t enabled on this PetCare deployment. Emergency warnings still work: if you describe urgent symptoms, you’ll be told to contact a vet.</InlineAlert>}
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <Card className="flex h-[70vh] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b p-3 text-sm">
            <Select className="w-48" value={petId} onChange={(e) => setPetId(e.target.value)} disabled={Boolean(conversationId) || turns.length > 0} aria-label="Pet"><option value="">No pet context</option>{pets.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            {!conversationId && <label className="flex items-center gap-2"><Switch checked={store} onCheckedChange={setStore} disabled={turns.length > 0} />Save this conversation</label>}
            {store && !conversationId && <Select className="w-32" value={String(retention)} onChange={(e) => setRetention(Number(e.target.value))} disabled={turns.length > 0} aria-label="Keep for">{(status.data?.retentionOptions ?? [7, 30, 90]).map((d) => <option key={d} value={d}>Keep {d} days</option>)}</Select>}
            {turns.length > 0 && <Button size="sm" variant="ghost" onClick={reset} className="ml-auto">New chat</Button>}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {!turns.length && <div className="space-y-3 text-sm text-muted-foreground"><p>{store ? `This conversation will be saved for ${retention} days, then deleted automatically.` : 'Not saved: this conversation disappears when you leave the page.'}</p><div className="flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <Button key={s} size="sm" variant="outline" onClick={() => submit(s)} disabled={!status.data?.enabled}>{s}</Button>)}</div></div>}
            {turns.map((t, i) => (
              <div key={i} className={cn('flex', t.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] rounded-lg px-3 py-2 text-sm', t.role === 'user' ? 'bg-primary text-primary-foreground' : t.escalation ? 'border border-danger/30 bg-danger-soft' : 'bg-muted')}>
                  {t.role === 'assistant' && t.escalation && <p className="mb-1 flex items-center gap-1 font-semibold text-danger"><AlertTriangle className="h-4 w-4" /> Possible emergency</p>}
                  <p className="whitespace-pre-wrap break-words">{t.content}</p>
                  {!!t.sources?.length && <div className="mt-2 border-t pt-1.5 text-xs"><p className="font-medium">From the PetCare library</p><ul>{t.sources.map((s) => <li key={s.path}><Link className="text-primary hover:underline" href={s.path} target="_blank">{s.title}</Link>{s.source ? <span className="text-muted-foreground"> · {s.source}</span> : ''}</li>)}</ul></div>}
                  {t.role === 'assistant' && <p className="mt-1.5 flex items-center gap-1 text-[10px] text-muted-foreground"><Bot className="h-3 w-3" />{status.data?.disclaimer}</p>}
                </div>
              </div>
            ))}
            {send.isPending && <p className="text-sm text-muted-foreground">Thinking…</p>}
            <div ref={end} />
          </div>
          <div className="border-t p-3">
            {send.error && <InlineAlert tone="danger" className="mb-2">{errorMessage(send.error)}</InlineAlert>}
            <div className="flex gap-2"><Textarea rows={2} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} placeholder="Ask about your pet’s care or records…" maxLength={4000} aria-label="Message" /><Button onClick={() => submit()} loading={send.isPending} disabled={!input.trim()} aria-label="Send"><Send /></Button></div>
            {petId && <p className="mt-2 text-[11px] text-muted-foreground" role="note" data-testid="assistant-privacy-note">Because you chose a pet, its basic profile and a summary of its records (allergies, conditions, vaccinations, prescriptions, recent consultations and lab results) are sent to the external AI service to answer your questions. Choose “No pet context” to share nothing about your pet.</p>}
            <p className="mt-2 text-[11px] text-muted-foreground">In an emergency, call your vet or an emergency clinic immediately. The assistant’s answers are never added to your pet’s medical record.</p>
          </div>
        </Card>
        <Card><CardHeader><CardTitle>Saved conversations</CardTitle>{!!saved.data?.length && <Button size="sm" variant="ghost" onClick={() => setClearAll(true)}>Delete all</Button>}</CardHeader><CardContent>
          {!saved.data?.length ? <p className="text-sm text-muted-foreground">None. Conversations are saved only if you switch on “Save this conversation”.</p> : <ul className="space-y-1 text-sm">{saved.data.map((c) => <li key={c.id} className="flex items-center justify-between gap-1"><button className={cn('min-w-0 cursor-pointer truncate text-left hover:underline', c.id === conversationId && 'font-medium')} onClick={() => void open(c.id)}>{c.title}<span className="block text-[11px] text-muted-foreground">{fromNow(c.updatedAt)}{c.retainUntil ? ` · deleted ${fromNow(c.retainUntil)}` : ''}</span></button><Button size="sm" variant="ghost" aria-label="Delete conversation" onClick={() => del.mutate(c.id)}><Trash2 /></Button></li>)}</ul>}
        </CardContent></Card>
      </div>
      <ConfirmDialog open={clearAll} onOpenChange={setClearAll} title="Delete all saved conversations?" description="They are removed permanently. This cannot be undone." confirmLabel="Delete all" tone="danger" loading={delAll.isPending} onConfirm={() => delAll.mutate()} />
    </>
  );
}

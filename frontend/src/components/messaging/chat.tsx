'use client';
import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { fmtDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AttachButton, type AttachmentView, DraftChips, MessageAttachments, useAttachmentDrafts } from './attachments';

export interface ConversationRow { id: string; subject: string; status: 'OPEN' | 'CLOSED'; lastMessageAt: string; clinic: { id: string; name: string }; pet: { id: string; name: string } | null; lastMessage: { body: string; fromClinic: boolean; at: string } | null; unread: boolean; owner?: { firstName: string; lastName: string } | null }
export interface Thread { id: string; subject: string; status: 'OPEN' | 'CLOSED'; clinic: { id: string; name: string }; pet: { id: string; name: string; species: { name: string } } | null; messages: { id: string; body: string; createdAt: string; fromClinic: boolean; senderName: string | null; clientMessageId?: string | null; status?: 'SENT' | 'DELIVERED' | 'READ' | null; attachments?: AttachmentView[] }[] }

export function ConversationList({ rows, selected, onSelect, side }: { rows: ConversationRow[]; selected: string | null; onSelect: (id: string) => void; side: 'owner' | 'clinic' }) {
  return (
    <ul className="divide-y">{rows.map((c) => (
      <li key={c.id}><button onClick={() => onSelect(c.id)} className={cn('w-full cursor-pointer px-3 py-2.5 text-left text-sm hover:bg-muted', selected === c.id && 'bg-muted')}>
        <div className="flex items-center justify-between gap-2"><span className={cn('truncate', c.unread && 'font-semibold')}>{side === 'owner' ? c.clinic.name : c.owner ? `${c.owner.firstName} ${c.owner.lastName}` : 'Client'}{c.pet ? ` · ${c.pet.name}` : ''}</span>{c.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />}</div>
        <p className="truncate text-xs font-medium">{c.subject}{c.status === 'CLOSED' ? ' (closed)' : ''}</p>
        {c.lastMessage && <p className="truncate text-xs text-muted-foreground">{c.lastMessage.fromClinic === (side === 'clinic') ? 'You: ' : ''}{c.lastMessage.body}</p>}
      </button></li>
    ))}</ul>
  );
}

/** Messages typed on this device that the server has not confirmed yet: kept until stored, never silently dropped. */
interface Outgoing { clientMessageId: string; body: string; attachmentIds: string[]; attachmentNames: string[]; state: 'PENDING' | 'FAILED'; error?: string }
const STATUS_LABEL = { SENT: 'Sent', DELIVERED: 'Delivered', READ: 'Read' } as const;
/** Browser connectivity: while offline, sends wait (TanStack Query pauses them) and go out on reconnect. */
function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online;
}
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, '0').slice(-8)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`);

export function ThreadView({ thread, side, onSend, error, canSend, closedNote }: { thread: Thread; side: 'owner' | 'clinic'; onSend: (body: string, clientMessageId: string, attachmentIds: string[]) => Promise<unknown>; /** @deprecated per-message states replace it */ sending?: boolean; error?: string | null; canSend: boolean; closedNote?: string }) {
  const [body, setBody] = useState('');
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  const online = useOnline();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [thread.messages.length, outbox.length]);
  // Once the server's thread contains a message, it leaves the outbox (matched by its client id).
  const stored = new Set(thread.messages.map((m) => m.clientMessageId).filter(Boolean));
  const pending = outbox.filter((o) => !stored.has(o.clientMessageId));
  const deliver = async (o: Outgoing) => {
    setOutbox((xs) => [...xs.filter((x) => x.clientMessageId !== o.clientMessageId), { ...o, state: 'PENDING', error: undefined }]);
    try {
      await onSend(o.body, o.clientMessageId, o.attachmentIds);
      setOutbox((xs) => xs.filter((x) => x.clientMessageId !== o.clientMessageId));
    } catch (e) {
      setOutbox((xs) => xs.map((x) => (x.clientMessageId === o.clientMessageId ? { ...x, state: 'FAILED', error: e instanceof Error ? e.message : 'Not sent' } : x)));
    }
  };
  const base = side === 'clinic' ? `/clinic/conversations/${thread.id}` : `/conversations/${thread.id}`;
  const files = useAttachmentDrafts(base, side === 'clinic');
  const submit = () => {
    const text = body.trim();
    if ((!text && !files.readyIds.length) || files.busy) return;
    const names = files.drafts.filter((d) => d.state === 'ready').map((d) => d.file.name);
    const ids = files.readyIds;
    setBody(''); files.clear();
    void deliver({ clientMessageId: newId(), body: text, attachmentIds: ids, attachmentNames: names, state: 'PENDING' });
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
        {thread.messages.map((m) => {
          const mine = m.fromClinic === (side === 'clinic');
          return <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}><div className={cn('max-w-[80%] rounded-lg px-3 py-2 text-sm', mine ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}<MessageAttachments items={m.attachments ?? []} base={base} clinic={side === 'clinic'} mine={mine} /><p className={cn('mt-1 text-[10px]', mine ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{m.senderName ?? ''}{m.senderName ? ' · ' : ''}{fmtDateTime(m.createdAt)}{mine && m.status ? <span data-testid="message-status"> · {STATUS_LABEL[m.status]}</span> : null}</p></div></div>;
        })}
        {pending.map((o) => (
          <div key={o.clientMessageId} className="flex justify-end" data-testid="outgoing-message">
            <div className={cn('max-w-[80%] rounded-lg px-3 py-2 text-sm', o.state === 'FAILED' ? 'border border-danger/50 bg-danger-soft text-foreground' : 'bg-primary/70 text-primary-foreground')}>
              {o.body && <p className="whitespace-pre-wrap break-words">{o.body}</p>}
              {o.attachmentNames.length > 0 && <p className="mt-1 text-[11px] opacity-80">📎 {o.attachmentNames.join(', ')}</p>}
              {o.state === 'PENDING' ? <p className="mt-1 text-[10px]" data-testid="message-status">{online ? 'Sending…' : 'Waiting for connection… it will be sent automatically'}</p> : (
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px]" role="alert"><span data-testid="message-status">Not sent{o.error ? `: ${o.error}` : ''}</span>
                  <button type="button" className="font-semibold underline" onClick={() => void deliver(o)}>Retry</button>
                  <button type="button" className="underline" onClick={() => { setOutbox((xs) => xs.filter((x) => x.clientMessageId !== o.clientMessageId)); setBody(o.body); }}>Edit</button>
                </p>
              )}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t p-3">
        {error && <InlineAlert tone="danger" className="mb-2">{error}</InlineAlert>}
        {canSend ? (
          <><DraftChips drafts={files.drafts} onRetry={files.retry} onRemove={files.remove} /><div className="flex gap-2"><AttachButton onFiles={files.add} /><Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(); }} placeholder="Write a message… (Ctrl/⌘+Enter to send)" aria-label="Message" maxLength={5000} /><Button onClick={() => void submit()} disabled={(!body.trim() && !files.readyIds.length) || files.busy} aria-label="Send"><Send /></Button></div></>
        ) : <p className="text-sm text-muted-foreground">{closedNote}</p>}
        {side === 'owner' && <p className="mt-2 text-[11px] text-muted-foreground">Messages aren’t monitored around the clock. For emergencies, call the clinic or an emergency vet.</p>}
      </div>
    </div>
  );
}

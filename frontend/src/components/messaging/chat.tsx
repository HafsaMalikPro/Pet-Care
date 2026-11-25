'use client';
import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { fmtDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface ConversationRow { id: string; subject: string; status: 'OPEN' | 'CLOSED'; lastMessageAt: string; clinic: { id: string; name: string }; pet: { id: string; name: string } | null; lastMessage: { body: string; fromClinic: boolean; at: string } | null; unread: boolean; owner?: { firstName: string; lastName: string } | null }
export interface Thread { id: string; subject: string; status: 'OPEN' | 'CLOSED'; clinic: { id: string; name: string }; pet: { id: string; name: string; species: { name: string } } | null; messages: { id: string; body: string; createdAt: string; fromClinic: boolean; senderName: string | null }[] }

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

export function ThreadView({ thread, side, onSend, sending, error, canSend, closedNote }: { thread: Thread; side: 'owner' | 'clinic'; onSend: (body: string) => Promise<unknown>; sending: boolean; error?: string | null; canSend: boolean; closedNote?: string }) {
  const [body, setBody] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [thread.messages.length]);
  const submit = async () => { if (!body.trim()) return; await onSend(body); setBody(''); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
        {thread.messages.map((m) => {
          const mine = m.fromClinic === (side === 'clinic');
          return <div key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}><div className={cn('max-w-[80%] rounded-lg px-3 py-2 text-sm', mine ? 'bg-primary text-primary-foreground' : 'bg-muted')}><p className="whitespace-pre-wrap break-words">{m.body}</p><p className={cn('mt-1 text-[10px]', mine ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{m.senderName ?? ''}{m.senderName ? ' · ' : ''}{fmtDateTime(m.createdAt)}</p></div></div>;
        })}
        <div ref={end} />
      </div>
      <div className="border-t p-3">
        {error && <InlineAlert tone="danger" className="mb-2">{error}</InlineAlert>}
        {canSend ? (
          <div className="flex gap-2"><Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(); }} placeholder="Write a message… (Ctrl/⌘+Enter to send)" aria-label="Message" maxLength={5000} /><Button onClick={() => void submit()} loading={sending} disabled={!body.trim()} aria-label="Send"><Send /></Button></div>
        ) : <p className="text-sm text-muted-foreground">{closedNote}</p>}
        {side === 'owner' && <p className="mt-2 text-[11px] text-muted-foreground">Messages aren’t monitored around the clock. For emergencies, call the clinic or an emergency vet.</p>}
      </div>
    </div>
  );
}

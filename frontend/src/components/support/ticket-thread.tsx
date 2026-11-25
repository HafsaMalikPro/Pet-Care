'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { InlineAlert } from '@/components/ui/states';
import { fmtDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface Ticket { id: string; subject: string; category: string; status: string; priority: string; createdAt: string; assignedToId: string | null; requester?: { email: string; profile: { firstName: string; lastName: string } | null }; messages: { id: string; body: string; isStaff: boolean; createdAt: string; author: string }[] }

export function TicketThread({ t, staff, onReply, sending, error }: { t: Ticket; staff: boolean; onReply: (body: string) => Promise<unknown>; sending: boolean; error?: string | null }) {
  const [body, setBody] = useState('');
  const closed = t.status === 'CLOSED';
  return (
    <div className="space-y-3">
      <ul className="space-y-2">{t.messages.map((m) => <li key={m.id} className={cn('rounded-lg p-3 text-sm', m.isStaff ? 'border border-primary/20 bg-primary/5' : 'bg-muted')}><p className="mb-1 text-xs text-muted-foreground">{m.author} · {fmtDateTime(m.createdAt)}</p><p className="whitespace-pre-wrap break-words">{m.body}</p></li>)}</ul>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {closed && !staff ? <p className="text-sm text-muted-foreground">This ticket is closed. Open a new one if you need more help.</p> : (
        <div className="space-y-2"><Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={staff ? 'Reply to the user…' : 'Add a reply…'} aria-label="Reply" maxLength={5000} /><Button size="sm" loading={sending} disabled={!body.trim()} onClick={async () => { await onReply(body); setBody(''); }}>Send reply</Button></div>
      )}
    </div>
  );
}

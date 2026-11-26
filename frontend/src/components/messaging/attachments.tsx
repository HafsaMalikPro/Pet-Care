'use client';
import { FileText, Image as ImageIcon, Loader2, Paperclip, RotateCw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, sha256Hex, uploadToSignedUrl } from '@/lib/api';
import { bytes } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface AttachmentView { id: string; fileName: string; mimeType: string; sizeBytes: number; status: string; scanStatus: string; rejectReason: string | null }
const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/gif,image/heic';
const MAX = 16 * 1024 * 1024;

/** A file being attached in the composer. `id` exists once the server has issued an upload. */
export interface Draft { key: string; file: File; state: 'uploading' | 'verifying' | 'ready' | 'failed'; progress: number; id?: string; error?: string; init?: { attachment: { id: string }; upload: { method: 'PUT'; url: string; headers: Record<string, string> } } }

/**
 * Attachment uploads for one conversation: hash → init → signed PUT (retried on dropped connections) → server-side
 * verification. A failed step can be retried without creating a second attachment.
 */
export function useAttachmentDrafts(base: string, clinic: boolean) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const patch = (key: string, p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...p } : d)));
  const run = async (d: Draft) => {
    try {
      let init = d.init;
      if (!init) {
        const checksumSha256 = await sha256Hex(d.file);
        init = await api.post<NonNullable<Draft['init']>>(`${base}/attachments`, { fileName: d.file.name, mimeType: d.file.type, sizeBytes: d.file.size, checksumSha256 }, { clinic });
        patch(d.key, { init, id: init.attachment.id });
      }
      patch(d.key, { state: 'uploading', error: undefined });
      for (let attempt = 1; ; attempt++) {
        try { await uploadToSignedUrl(init.upload, d.file, (p) => patch(d.key, { progress: p })); break; } catch (e) {
          if (!(e instanceof Error && /connection/i.test(e.message)) || attempt >= 3) throw e;
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      patch(d.key, { state: 'verifying' });
      const done = await api.post<AttachmentView>(`${base}/attachments/${init.attachment.id}/complete`, {}, { clinic });
      if (done.status !== 'AVAILABLE') throw new Error(done.rejectReason ?? 'The file was rejected');
      patch(d.key, { state: 'ready', progress: 100 });
    } catch (e) {
      patch(d.key, { state: 'failed', error: e instanceof Error ? e.message : 'Upload failed' });
    }
  };
  const add = (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`;
      if (!ACCEPT.split(',').includes(file.type)) { setDrafts((ds) => [...ds, { key, file, state: 'failed', progress: 0, error: 'Allowed: PDF or image' }]); continue; }
      if (file.size > MAX) { setDrafts((ds) => [...ds, { key, file, state: 'failed', progress: 0, error: 'Up to 16 MB' }]); continue; }
      const d: Draft = { key, file, state: 'uploading', progress: 0 };
      setDrafts((ds) => [...ds, d]);
      void run(d);
    }
  };
  return {
    drafts, add,
    retry: (d: Draft) => void run(d),
    remove: (key: string) => setDrafts((ds) => ds.filter((d) => d.key !== key)),
    clear: () => setDrafts([]),
    readyIds: drafts.filter((d) => d.state === 'ready' && d.id).map((d) => d.id!),
    busy: drafts.some((d) => d.state === 'uploading' || d.state === 'verifying'),
  };
}

export function AttachButton({ onFiles, disabled }: { onFiles: (f: FileList) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Attach files" onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ''; }} />
      <button type="button" className="rounded-md p-2 text-muted-foreground hover:bg-muted disabled:opacity-50" onClick={() => input.current?.click()} disabled={disabled} aria-label="Attach a photo or document"><Paperclip className="h-4 w-4" /></button>
    </>
  );
}

export function DraftChips({ drafts, onRetry, onRemove }: { drafts: Draft[]; onRetry: (d: Draft) => void; onRemove: (key: string) => void }) {
  if (!drafts.length) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-2" aria-label="Attachments to send">
      {drafts.map((d) => (
        <li key={d.key} data-testid="attachment-draft" data-state={d.state} className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs', d.state === 'failed' && 'border-danger/50 bg-danger-soft')}>
          {d.file.type.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
          <span className="max-w-[10rem] truncate">{d.file.name}</span>
          {d.state === 'uploading' && <span className="inline-flex items-center gap-1 text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />{d.progress}%</span>}
          {d.state === 'verifying' && <span className="inline-flex items-center gap-1 text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Checking…</span>}
          {d.state === 'ready' && <span className="text-success">Ready</span>}
          {d.state === 'failed' && <><span role="alert" className="text-danger">{d.error}</span>{d.init || d.file.size <= MAX ? <button type="button" onClick={() => onRetry(d)} aria-label={`Retry ${d.file.name}`}><RotateCw className="h-3.5 w-3.5" /></button> : null}</>}
          <button type="button" onClick={() => onRemove(d.key)} aria-label={`Remove ${d.file.name}`}><X className="h-3.5 w-3.5" /></button>
        </li>
      ))}
    </ul>
  );
}

/** Attachments inside a message bubble; each opens through a short-lived signed link (logged on the server). */
export function MessageAttachments({ items, base, clinic, mine }: { items: AttachmentView[]; base: string; clinic: boolean; mine: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  if (!items.length) return null;
  const open = async (a: AttachmentView) => {
    setErr(null);
    try {
      const { url } = await api.get<{ url: string }>(`${base}/attachments/${a.id}/download`, { clinic });
      const w = window.open(url, '_blank');
      if (w) w.opener = null;
    } catch { setErr('This attachment is not available.'); }
  };
  return (
    <div className="mt-1.5 space-y-1">
      {items.map((a) => (
        <button key={a.id} type="button" onClick={() => void open(a)} data-testid="message-attachment" className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs', mine ? 'bg-white/15 hover:bg-white/25' : 'bg-surface hover:bg-muted')}>
          {a.mimeType.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5 shrink-0" /> : <FileText className="h-3.5 w-3.5 shrink-0" />}
          <span className="truncate">{a.fileName}</span><span className="ml-auto shrink-0 opacity-75">{bytes(a.sizeBytes)}</span>
        </button>
      ))}
      {err && <p role="alert" className="text-[11px]">{err}</p>}
    </div>
  );
}

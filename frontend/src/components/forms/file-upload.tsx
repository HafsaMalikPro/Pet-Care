'use client';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api, errorMessage, sha256Hex, uploadPart, uploadToSignedUrl } from '@/lib/api';
import { bytes } from '@/lib/format';
import { cn } from '@/lib/utils';

const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/gif,image/heic';
const MAX = 25 * 1024 * 1024;

type Phase = 'idle' | 'hashing' | 'uploading' | 'verifying' | 'done' | 'error';
interface InitResponse {
  document: { id: string }; version: number;
  /** Single signed PUT (local storage, or files up to 16 MB). */
  upload?: { method: 'PUT'; url: string; headers: Record<string, string> };
  /** Large files on S3/R2: one presigned URL per part. */
  multipart?: { uploadId: string; partUrls: string[]; partSize: number };
}
interface StatusResponse { uploadStatus: string; rejectReason: string | null }

/**
 * Reliable document upload (Part 3.2 / 29): client-side SHA-256, signed-URL upload with progress,
 * server-side integrity verification, and an explicit result. Never fails silently.
 */
export function DocumentUpload({ initPath, completePath, meta, onUploaded, invalidate, label = 'Upload document', clinicMode = false }: {
  initPath: string;
  completePath?: (documentId: string, version: number) => string;
  meta: Record<string, unknown>;
  onUploaded?: (documentId: string) => void;
  invalidate?: readonly unknown[][];
  label?: string;
  clinicMode?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  // An upload in progress survives a failure, so Retry resumes from the failed step instead of starting over
  // (which would create a second document). The signed URL is reused while valid; "complete" is idempotent.
  const pendingInit = useRef<{ file: File; init: InitResponse; step: 'upload' | 'complete' } | null>(null);
  // Parts already stored, so a resumed multipart upload sends only what is missing.
  const doneParts = useRef<Map<number, string>>(new Map());

  // Network drops are retried automatically (same signed URL, short back-off); server refusals are not.
  async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try { return await fn(); } catch (e) {
        const network = e instanceof Error && /connection/i.test(e.message);
        if (!network || attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }

  async function transfer(f: File, init: InitResponse) {
    if (init.multipart) {
      const { partUrls, partSize } = init.multipart;
      for (let i = 0; i < partUrls.length; i++) {
        if (doneParts.current.has(i + 1)) continue;
        const part = f.slice(i * partSize, Math.min(f.size, (i + 1) * partSize));
        const etag = await withRetry(() => uploadPart(partUrls[i], part, (loaded) => setProgress(Math.round(((i * partSize + loaded) / f.size) * 100))));
        doneParts.current.set(i + 1, etag);
      }
      setProgress(100);
      return;
    }
    await withRetry(() => uploadToSignedUrl(init.upload!, f, setProgress));
  }

  async function finish(f: File, init: InitResponse) {
    pendingInit.current = { file: f, init, step: 'complete' };
    setPhase('verifying');
    const body = init.multipart ? { uploadId: init.multipart.uploadId, parts: [...doneParts.current.entries()].sort((a, b) => a[0] - b[0]).map(([partNumber, etag]) => ({ partNumber, etag })) } : {};
    const done = await api.post<StatusResponse>(completePath ? completePath(init.document.id, init.version) : `/documents/${init.document.id}/versions/${init.version}/complete`, body, { clinic: clinicMode });
    pendingInit.current = null;
    if (done.uploadStatus === 'REJECTED') throw new Error(done.rejectReason ?? 'The file was rejected');
    setPhase('done');
    toast.success(`${f.name} uploaded and verified`);
    invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k }));
    onUploaded?.(init.document.id);
  }

  const fail = (e: unknown) => { setPhase('error'); setError(e instanceof Error && !(e as { status?: number }).status ? e.message : errorMessage(e)); };

  async function start(f: File) {
    setFile(f); setError(null); setProgress(0); pendingInit.current = null; doneParts.current = new Map();
    if (f.size > MAX) { setPhase('error'); setError(`Files can be up to ${bytes(MAX)}.`); return; }
    if (!ACCEPT.split(',').includes(f.type)) { setPhase('error'); setError('Allowed: PDF, PNG, JPEG, WebP, GIF or HEIC.'); return; }
    try {
      setPhase('hashing');
      const checksumSha256 = await sha256Hex(f);
      const init = await api.post<InitResponse>(initPath, { ...meta, fileName: f.name, mimeType: f.type, sizeBytes: f.size, checksumSha256 }, { clinic: clinicMode });
      pendingInit.current = { file: f, init, step: 'upload' };
      setPhase('uploading');
      await transfer(f, init);
      await finish(f, init);
    } catch (e) {
      fail(e);
    }
  }

  async function resume() {
    const p = pendingInit.current;
    if (!p) return file && start(file);
    setError(null);
    try {
      if (p.step === 'upload') {
        setPhase('uploading'); setProgress(0);
        try { await transfer(p.file, p.init); } catch (e) {
          // The signed URL expired (or was refused): begin a fresh upload of the same file.
          if (e instanceof Error && /\((401|403|404)\)/.test(e.message)) return start(p.file);
          throw e;
        }
      }
      await finish(p.file, p.init);
    } catch (e) {
      fail(e);
    }
  }

  const busy = phase === 'hashing' || phase === 'uploading' || phase === 'verifying';
  return (
    <div className={cn('rounded-lg border border-dashed p-4', phase === 'error' && 'border-danger/40 bg-danger-soft/30', phase === 'done' && 'border-success/40 bg-success-soft/30')}>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => e.target.files?.[0] && start(e.target.files[0])} aria-label={label} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy}><FileUp /> {phase === 'done' || phase === 'error' ? 'Choose another file' : label}</Button>
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {phase === 'idle' && 'PDF or image, up to 25 MB. Files are checked for integrity and stored privately.'}
          {phase === 'hashing' && <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparing {file?.name}…</span>}
          {phase === 'uploading' && <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading {file?.name}: {progress}%</span>}
          {phase === 'verifying' && <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Verifying file integrity…</span>}
          {phase === 'done' && <span className="inline-flex items-center gap-1.5 text-success"><CheckCircle2 className="h-4 w-4" /> {file?.name} saved</span>}
          {phase === 'error' && <span role="alert" className="inline-flex items-center gap-1.5 text-danger"><XCircle className="h-4 w-4" /> {error}</span>}
          {phase === 'error' && file && <Button type="button" size="sm" variant="ghost" className="ml-2" onClick={() => void resume()}>Retry</Button>}
        </p>
      </div>
      {phase === 'uploading' && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} /></div>}
    </div>
  );
}

export async function openDocument(documentId: string, opts: { clinic?: boolean; verification?: boolean } = {}) {
  try {
    const path = opts.verification ? `/clinic/verification/documents/${documentId}/download` : opts.clinic ? `/clinic/documents/${documentId}/download` : `/documents/${documentId}/download`;
    const { url } = await api.get<{ url: string }>(path, { clinic: opts.clinic || opts.verification });
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

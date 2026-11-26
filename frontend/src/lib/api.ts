import { API_BASE } from './config';
import { clearClinicalDrafts } from './clinical-drafts';
/**
 * PetCare API client. Calls API_BASE: https://api.<domain>/api/v1 in production (credentialed CORS; auth
 * cookies are scoped to the parent domain), or the same-origin /api/v1 rewrite in development. Adds the CSRF double-submit header, the active clinic tenant header, idempotency
 * keys, a single-flight token refresh on expiry, and typed errors from the standard envelope.
 */
export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  [extra: string]: unknown;
}
export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public requestId?: string,
  ) {
    super(message);
  }
  get fieldErrors(): string[] {
    return Array.isArray(this.details) ? (this.details as string[]) : [];
  }
}

const BASE = API_BASE;
let clinicId: string | null = null;
export const setActiveClinic = (id: string | null) => {
  clinicId = id;
};
export const getActiveClinic = () => clinicId;

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie.split('; ').find((c) => c.startsWith(`${name}=`))?.split('=')[1];
}

/** Web Locks name serializing refreshes across tabs, and the (non-secret) timestamp of the last successful one. */
export const REFRESH_LOCK = 'pc-auth-refresh';
export const REFRESHED_AT_KEY = 'pc_refreshed_at';

function lastRefreshAt(): number {
  try { return Number(localStorage.getItem(REFRESHED_AT_KEY) ?? 0); } catch { return 0; }
}

/**
 * All tabs share one refresh cookie, and each refresh token is single-use (reuse revokes the session). So refreshes
 * are serialized across tabs with the Web Locks API (SEC-02): a tab that waited while another tab refreshed skips its
 * own call, because the shared cookies are already fresh. Browsers without Web Locks rely on the API's short
 * concurrent-refresh grace window instead.
 */
async function refreshAcrossTabs(): Promise<boolean> {
  const waitingSince = Date.now();
  const run = async () => {
    if (lastRefreshAt() > waitingSince) return true;
    const status = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': readCookie('pc_csrf') ?? '' } })
      .then((r) => r.status)
      .catch(() => 0);
    const ok = status >= 200 && status < 300;
    // The session is definitively over (not merely offline): unsigned clinical drafts must not outlive it (SEC-08).
    if (status === 401) clearClinicalDrafts();
    if (ok) { try { localStorage.setItem(REFRESHED_AT_KEY, String(Date.now())); } catch { /* storage unavailable */ } }
    return ok;
  };
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: { request<T>(name: string, cb: () => Promise<T>): Promise<T> } }).locks : undefined;
  return locks?.request ? locks.request(REFRESH_LOCK, run) : run();
}

let refreshing: Promise<boolean> | null = null;
async function refreshSession(): Promise<boolean> {
  // pc_session is a non-secret indicator set alongside the refresh cookie. Without it there is nothing to refresh,
  // so signed-out visitors do not make a doomed POST /auth/refresh (and log a 401) on every page.
  if (typeof document !== 'undefined' && !readCookie('pc_session')) return false;
  // Single flight within this tab; refreshAcrossTabs coordinates with the other tabs.
  refreshing ??= refreshAcrossTabs().finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null | string[]>;
  idempotencyKey?: string;
  clinic?: boolean | string;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestOptions['query']) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => qs.append(k, x));
    else qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${BASE}${path}${s ? `?${s}` : ''}`;
}

/**
 * Sensitive actions answer 403 STEP_UP_REQUIRED until the user re-confirms their identity.
 * The app registers a handler (a password/2FA dialog); the request is retried once after success.
 */
let stepUpHandler: (() => Promise<boolean>) | null = null;
let stepUpInFlight: Promise<boolean> | null = null;
export function setStepUpHandler(fn: (() => Promise<boolean>) | null) { stepUpHandler = fn; }

async function raw(path: string, opts: RequestOptions, retried = false, steppedUp = false): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const csrf = readCookie('pc_csrf');
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const tenant = typeof opts.clinic === 'string' ? opts.clinic : opts.clinic ? clinicId : null;
  if (tenant) headers['X-Clinic-Id'] = tenant;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  const res = await fetch(buildUrl(path, opts.query), {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'include',
    signal: opts.signal,
  });
  const refreshable = res.status === 401 && !retried && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh');
  const stepUpable = res.status === 403 && !steppedUp && !!stepUpHandler;
  if (!refreshable && !stepUpable) return res;
  // Read the error body exactly once and hand back a fresh Response. Peeking through res.clone() and reading the
  // original later (after a refresh or a step-up dialog) is unreliable: Node's fetch can drop the original body when
  // the clone is garbage-collected, which surfaced as a generic "Request failed (403)" instead of the real error.
  const text = await res.text().catch(() => '');
  const replay = () => new Response(text || null, { status: res.status, statusText: res.statusText, headers: res.headers });
  let code: string | undefined;
  try { code = (JSON.parse(text) as { error?: { code?: string } })?.error?.code; } catch { code = undefined; }
  if (refreshable && (code === 'TOKEN_INVALID' || code === 'UNAUTHORIZED' || code === 'SESSION_REVOKED')) {
    if (await refreshSession()) return raw(path, opts, true, steppedUp);
  }
  if (stepUpable && code === 'STEP_UP_REQUIRED') {
    stepUpInFlight ??= stepUpHandler!().finally(() => setTimeout(() => (stepUpInFlight = null), 0));
    if (await stepUpInFlight) return raw(path, opts, retried, true);
  }
  return replay();
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const e = body?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`, e?.details, e?.requestId);
  }
  return body as T;
}

export const api = {
  async get<T>(path: string, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return (await parse<{ data: T }>(await raw(path, opts))).data;
  },
  async list<T>(path: string, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<Paginated<T>> {
    return parse<Paginated<T>>(await raw(path, opts));
  },
  async post<T>(path: string, body?: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return (await parse<{ data: T }>(await raw(path, { ...opts, method: 'POST', body: body ?? {} }))).data;
  },
  async patch<T>(path: string, body: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return (await parse<{ data: T }>(await raw(path, { ...opts, method: 'PATCH', body }))).data;
  },
  async put<T>(path: string, body: unknown, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return (await parse<{ data: T }>(await raw(path, { ...opts, method: 'PUT', body }))).data;
  },
  async delete<T>(path: string, opts: Omit<RequestOptions, 'method' | 'body'> = {}): Promise<T> {
    return (await parse<{ data: T }>(await raw(path, { ...opts, method: 'DELETE' }))).data;
  },
};

export const newIdempotencyKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'VALIDATION_FAILED' && e.fieldErrors.length) return e.fieldErrors.join('. ');
    return e.message;
  }
  if (e instanceof Error && e.name !== 'AbortError') return 'Network error. Check your connection and try again.';
  return 'Something went wrong.';
}

/** Upload a file through a signed URL returned by the API (S3 presigned or local signed). */
export async function uploadToSignedUrl(upload: { method: 'PUT'; url: string; headers: Record<string, string> }, file: Blob, onProgress?: (pct: number) => void) {
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method, upload.url);
    for (const [k, v] of Object.entries(upload.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (ev) => ev.lengthComputable && onProgress?.(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(file);
  });
}

/**
 * Uploads one part of a multipart upload to its presigned URL and returns the part's ETag (the storage bucket's
 * CORS rule must expose the ETag header; see docs/INFRASTRUCTURE.md → Cloudflare R2).
 */
export async function uploadPart(url: string, part: Blob, onProgress?: (loaded: number) => void): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (ev) => onProgress?.(ev.loaded);
    xhr.onload = () => {
      const etag = xhr.getResponseHeader('ETag');
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag);
      else reject(new Error(xhr.status >= 200 && xhr.status < 300 ? 'Upload failed: the storage service did not return a part checksum (ETag)' : `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(part);
  });
}

/** SHA-256 of a file (hex), computed in the browser for upload integrity verification. */
export async function sha256Hex(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

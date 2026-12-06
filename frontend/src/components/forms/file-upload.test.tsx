import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderWithQuery } from '@/test/render';

const upload = vi.fn(async (_u: unknown, _f: Blob, onProgress?: (n: number) => void) => { onProgress?.(100); });
const part = vi.fn(async (_url: string, _b: Blob) => 'etag');
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), uploadToSignedUrl: (...a: Parameters<typeof upload>) => upload(...a), uploadPart: (...a: Parameters<typeof part>) => part(...a), sha256Hex: async () => 'a'.repeat(64) }));
const { DocumentUpload } = await import('./file-upload');

const file = (name: string, type: string, size = 1024) => { const f = new File(['x'], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };
const init = { document: { id: 'doc1' }, version: 1, upload: { method: 'PUT', url: 'https://bucket.example/put', headers: { 'Content-Type': 'application/pdf' } } };

describe('Document upload', () => {
  afterEach(() => { vi.unstubAllGlobals(); upload.mockClear(); });

  it('rejects files over 25 MB and disallowed types without contacting the server', async () => {
    const calls = mockApi({});
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{ title: 'Lab' }} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('scan.pdf', 'application/pdf', 26 * 1024 * 1024));
    expect((await screen.findByRole('alert')).textContent).toMatch(/up to 25\.0 MB/);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('run.exe', 'application/x-msdownload'), { applyAccept: false });
    expect((await screen.findByRole('alert')).textContent).toMatch(/Allowed: PDF, PNG/);
    expect(calls).toHaveLength(0);
    expect(upload).not.toHaveBeenCalled();
  });

  it('declares size, type and checksum, uploads to the signed URL, then asks the server to verify', async () => {
    const calls = mockApi({ 'POST /pets/p1/documents': () => init, 'POST /documents/doc1/versions/1/complete': () => ({ uploadStatus: 'AVAILABLE', rejectReason: null }) });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{ title: 'Lab' }} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('blood.pdf', 'application/pdf', 2048));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('doc1'));
    expect(calls[0].body).toEqual({ title: 'Lab', fileName: 'blood.pdf', mimeType: 'application/pdf', sizeBytes: 2048, checksumSha256: 'a'.repeat(64) });
    expect(upload.mock.calls[0][0]).toEqual(init.upload);
    expect(screen.getByText('blood.pdf saved')).toBeTruthy();
  });

  it('reports server-side rejection (e.g. checksum mismatch or malware) instead of claiming success', async () => {
    mockApi({ 'POST /pets/p1/documents': () => init, 'POST /documents/doc1/versions/1/complete': () => ({ uploadStatus: 'REJECTED', rejectReason: 'Checksum mismatch' }) });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('blood.pdf', 'application/pdf'));
    expect((await screen.findByRole('alert')).textContent).toContain('Checksum mismatch');
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('reports a transfer that keeps failing after automatic retries, and offers Retry', async () => {
    upload.mockRejectedValue(new Error('Upload failed. Check your connection.'));
    mockApi({ 'POST /pets/p1/documents': () => init });
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('blood.pdf', 'application/pdf'));
    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain('Upload failed. Check your connection.');
    expect(upload).toHaveBeenCalledTimes(3); // the first attempt plus two automatic retries
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    upload.mockReset();
    upload.mockImplementation(async (_u: unknown, _f: Blob, onProgress?: (n: number) => void) => { onProgress?.(100); });
  });

  it('a dropped connection is retried automatically on the same signed URL', async () => {
    upload.mockRejectedValueOnce(new Error('Upload failed. Check your connection.'));
    const calls = mockApi({ 'POST /pets/p1/documents': () => init, 'POST /documents/doc1/versions/1/complete': () => ({ uploadStatus: 'AVAILABLE', rejectReason: null }) });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('blood.pdf', 'application/pdf'));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('doc1'), { timeout: 5000 });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][0]).toEqual(init.upload);
    expect(calls.filter((c) => c.path === '/pets/p1/documents')).toHaveLength(1); // one document, not two
  });

  it('Retry after a failed verification call resumes at verification, without a second upload', async () => {
    let completes = 0;
    const calls = mockApi({
      'POST /pets/p1/documents': () => init,
      'POST /documents/doc1/versions/1/complete': () => { completes++; if (completes === 1) throw Object.assign(new Error('Service unavailable'), { status: 503 }); return { uploadStatus: 'AVAILABLE', rejectReason: null }; },
    });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('blood.pdf', 'application/pdf'));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('doc1'));
    expect(upload).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.path === '/pets/p1/documents')).toHaveLength(1);
  });

  it('large files on S3/R2: uploads every part in order and completes with the part ETags', async () => {
    part.mockReset();
    part.mockImplementation(async (url: string) => `"etag-${url.slice(-1)}"`);
    const mp = { document: { id: 'doc9' }, version: 1, multipart: { uploadId: 'up-1', partUrls: ['https://r2.example/p1', 'https://r2.example/p2', 'https://r2.example/p3'], partSize: 8 * 1024 * 1024 } };
    const calls = mockApi({ 'POST /pets/p1/documents': () => mp, 'POST /documents/doc9/versions/1/complete': () => ({ uploadStatus: 'AVAILABLE', rejectReason: null }) });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('ct-scan.pdf', 'application/pdf', 20 * 1024 * 1024));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('doc9'));
    expect(part.mock.calls.map((c) => c[0])).toEqual(mp.multipart.partUrls);
    expect(upload).not.toHaveBeenCalled();
    const complete = calls.find((c) => c.path === '/documents/doc9/versions/1/complete')!;
    expect(complete.body).toEqual({ uploadId: 'up-1', parts: [{ partNumber: 1, etag: '"etag-1"' }, { partNumber: 2, etag: '"etag-2"' }, { partNumber: 3, etag: '"etag-3"' }] });
  });

  it('Retry of a multipart upload sends only the parts that are still missing', async () => {
    part.mockReset();
    let failPart2 = 3; // fails on the first attempt and both automatic retries
    part.mockImplementation(async (url: string) => {
      if (url.endsWith('p2') && failPart2-- > 0) throw new Error('Upload failed. Check your connection.');
      return `"etag-${url.slice(-1)}"`;
    });
    const mp = { document: { id: 'doc8' }, version: 1, multipart: { uploadId: 'up-2', partUrls: ['https://r2.example/p1', 'https://r2.example/p2'], partSize: 10 * 1024 * 1024 } };
    const calls = mockApi({ 'POST /pets/p1/documents': () => mp, 'POST /documents/doc8/versions/1/complete': () => ({ uploadStatus: 'AVAILABLE', rejectReason: null }) });
    const onUploaded = vi.fn();
    renderWithQuery(<DocumentUpload initPath="/pets/p1/documents" meta={{}} onUploaded={onUploaded} />);
    await userEvent.upload(screen.getByLabelText('Upload document'), file('mri.pdf', 'application/pdf', 18 * 1024 * 1024));
    await screen.findByRole('alert', {}, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('doc8'), { timeout: 5000 });
    expect(part.mock.calls.filter((c) => c[0].endsWith('p1'))).toHaveLength(1); // not re-sent
    expect(calls.filter((c) => c.path === '/pets/p1/documents')).toHaveLength(1);
    expect(calls.find((c) => c.path.endsWith('/complete'))!.body).toEqual({ uploadId: 'up-2', parts: [{ partNumber: 1, etag: '"etag-1"' }, { partNumber: 2, etag: '"etag-2"' }] });
  });
});

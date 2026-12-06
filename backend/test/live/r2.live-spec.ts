import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { StorageService } from '../../src/infrastructure/storage/storage.service';

/**
 * R-1 proof against a REAL Cloudflare R2 bucket (never a mock). Runs only when credentials are provided:
 *   R2_TEST_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com R2_TEST_BUCKET=<staging bucket>
 *   R2_TEST_ACCESS_KEY_ID=... R2_TEST_SECRET_ACCESS_KEY=... pnpm test:r2
 * Use a staging bucket and an R2 token scoped to that bucket only. Objects are written under
 * `r2-live-test/` and deleted at the end.
 */
const env = { endpoint: process.env.R2_TEST_ENDPOINT, bucket: process.env.R2_TEST_BUCKET, key: process.env.R2_TEST_ACCESS_KEY_ID, secret: process.env.R2_TEST_SECRET_ACCESS_KEY };
const configured = Boolean(env.endpoint && env.bucket && env.key && env.secret);
if (!configured) console.warn('R2 live test SKIPPED: set R2_TEST_ENDPOINT, R2_TEST_BUCKET, R2_TEST_ACCESS_KEY_ID and R2_TEST_SECRET_ACCESS_KEY to run it.');

(configured ? describe : describe.skip)('Cloudflare R2 (live)', () => {
  const values: Record<string, unknown> = {
    'storage.driver': 's3', 'storage.signingSecret': randomBytes(32).toString('hex'), 'storage.signedUrlTtlSeconds': 300, 'storage.maxUploadBytes': 25 * 1024 * 1024,
    'storage.s3.bucket': env.bucket, 'storage.s3': { bucket: env.bucket, region: 'auto', endpoint: env.endpoint, forcePathStyle: true, accessKeyId: env.key, secretAccessKey: env.secret, checksumMode: 'WHEN_REQUIRED' },
    'app.appUrl': 'http://localhost:3000',
  };
  const config = { get: (k: string) => values[k], getOrThrow: (k: string) => { if (values[k] === undefined) throw new Error(k); return values[k]; } } as unknown as ConfigService;
  const storage = new StorageService(config);
  const prefix = `r2-live-test/${randomUUID()}`;
  const keys: string[] = [];
  afterAll(async () => { for (const k of keys) await storage.deleteObject(k); });

  it('accepts a browser-style presigned PUT, and HEAD/checksum match the bytes', async () => {
    const key = `${prefix}/report.pdf`; keys.push(key);
    const body = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(64 * 1024)]);
    const up = await storage.createUpload(key, 'application/pdf', body.length);
    expect(new URL(up.url).searchParams.has('x-amz-sdk-checksum-algorithm')).toBe(false);
    const res = await fetch(up.url, { method: 'PUT', headers: up.headers, body });
    expect({ status: res.status, text: res.ok ? '' : await res.text() }).toEqual({ status: 200, text: '' });
    expect(await storage.headObject(key)).toEqual({ size: body.length });
    expect(await storage.checksum(key)).toBe(createHash('sha256').update(body).digest('hex'));
  });

  it('serves a presigned GET with the requested disposition and type', async () => {
    const key = `${prefix}/scan.png`; keys.push(key);
    const body = randomBytes(2048);
    await storage.putObject(key, body, 'image/png');
    const { url } = await storage.getDownloadUrl(key, 'x-ray "left".png', 'image/png', false);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="x-ray _left_.png"');
    expect(Buffer.from(await res.arrayBuffer()).equals(body)).toBe(true);
  });

  it('rejects an expired or tampered presigned URL', async () => {
    const key = `${prefix}/private.pdf`; keys.push(key);
    await storage.putObject(key, Buffer.from('%PDF-1.4 secret'), 'application/pdf');
    const { url } = await storage.getDownloadUrl(key, 'private.pdf', 'application/pdf');
    const tampered = new URL(url); tampered.pathname = tampered.pathname.replace('private.pdf', 'other.pdf');
    expect((await fetch(tampered)).status).toBe(403);
    expect((await fetch(url.split('?')[0])).status).toBeGreaterThanOrEqual(400); // bucket is not public
  });

  it('completes a multipart upload through presigned part URLs', async () => {
    const key = `${prefix}/large.pdf`; keys.push(key);
    const part1 = Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(5 * 1024 * 1024)]);
    const part2 = randomBytes(1024);
    const mp = (await storage.createMultipart(key, 'application/pdf', 2))!;
    const etags: { partNumber: number; etag: string }[] = [];
    for (const [i, part] of [part1, part2].entries()) {
      const r = await fetch(mp.partUrls[i], { method: 'PUT', body: part });
      expect(r.status).toBe(200);
      etags.push({ partNumber: i + 1, etag: r.headers.get('etag')! });
    }
    await storage.completeMultipart(key, mp.uploadId, etags);
    expect(await storage.headObject(key)).toEqual({ size: part1.length + part2.length });
  });

  it('SEC-01/PERF-07: copies server-side to an immutable key and streams it back', async () => {
    const src = `${prefix}/quarantine/scan.png`; const dst = `${prefix}/documents/final-scan.png`; keys.push(src, dst);
    const body = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), randomBytes(4096)]);
    await storage.putObject(src, body, 'image/png');
    await storage.copyObject(src, dst);
    await storage.deleteObject(src);
    expect(await storage.headObject(src)).toBeNull();
    const chunks: Buffer[] = [];
    for await (const c of await storage.getObjectStream(dst)) chunks.push(Buffer.from(c as Buffer));
    expect(createHash('sha256').update(Buffer.concat(chunks)).digest('hex')).toBe(createHash('sha256').update(body).digest('hex'));
  });

  it('deletes objects', async () => {
    const key = `${prefix}/temp.pdf`;
    await storage.putObject(key, Buffer.from('%PDF-1.4'), 'application/pdf');
    await storage.deleteObject(key);
    expect(await storage.headObject(key)).toBeNull();
  });
});

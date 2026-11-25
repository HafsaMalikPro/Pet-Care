import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { s3ClientConfig } from '../../src/infrastructure/storage/storage.service';

/**
 * R-1: presigned URLs must be accepted by Cloudflare R2. Newer AWS SDKs add CRC32 checksum parameters to
 * presigned PUTs by default; R2 rejects those. This test presigns offline (no network, no real R2) and checks
 * the URL shape. Compatibility with a real R2 bucket still needs an integration check against R2 itself.
 */
const R2 = { region: 'auto', endpoint: 'https://0123456789abcdef.r2.cloudflarestorage.com', forcePathStyle: true, accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secretexample' };
const presignPut = (client: S3Client) => getSignedUrl(client, new PutObjectCommand({ Bucket: 'petcare-test', Key: 'documents/p/x.pdf', ContentType: 'application/pdf' }), { expiresIn: 300 });

describe('S3/R2 client configuration', () => {
  it('produces presigned PUT URLs without checksum parameters (default mode)', async () => {
    const url = new URL(await presignPut(new S3Client(s3ClientConfig(R2))));
    const params = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    expect(params.some((k) => k.startsWith('x-amz-checksum') || k === 'x-amz-sdk-checksum-algorithm')).toBe(false);
    expect(url.host).toBe('0123456789abcdef.r2.cloudflarestorage.com');
    expect(url.pathname).toBe('/petcare-test/documents/p/x.pdf'); // path-style
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/^AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request$/);
  });

  it('the SDK default (WHEN_SUPPORTED) would add checksum parameters, proving the setting matters', async () => {
    const url = new URL(await presignPut(new S3Client(s3ClientConfig({ ...R2, checksumMode: 'WHEN_SUPPORTED' }))));
    const params = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    expect(params.some((k) => k.startsWith('x-amz-checksum') || k === 'x-amz-sdk-checksum-algorithm')).toBe(true);
  });

  it('presigns short-lived private GETs with a forced download disposition', async () => {
    const client = new S3Client(s3ClientConfig(R2));
    const url = new URL(await getSignedUrl(client, new GetObjectCommand({ Bucket: 'petcare-test', Key: 'documents/p/x.pdf', ResponseContentDisposition: 'attachment; filename="x.pdf"' }), { expiresIn: 60 }));
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment; filename="x.pdf"');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses the default credential chain when no explicit keys are configured', () => {
    expect(s3ClientConfig({ region: 'auto', forcePathStyle: false })).not.toHaveProperty('credentials');
  });
});

describe('local storage driver URLs', () => {
  const { ConfigService } = jest.requireActual('@nestjs/config') as typeof import('@nestjs/config');
  const { StorageService } = jest.requireActual('../../src/infrastructure/storage/storage.service') as typeof import('../../src/infrastructure/storage/storage.service');
  const make = () => new StorageService(new ConfigService({ app: { appUrl: 'https://app.petcare.example', apiUrl: 'https://api.petcare.example/' }, storage: { driver: 'local', signingSecret: 'x'.repeat(48), signedUrlTtlSeconds: 300 } }));

  it('points signed upload and download URLs at the API origin, not the web app (split app./api. domains)', async () => {
    const s = make();
    const up = await s.createUpload('documents/p/x.pdf', 'application/pdf', 1024);
    const down = await s.getDownloadUrl('documents/p/x.pdf', 'x.pdf', 'application/pdf', false);
    expect(new URL(up.url).origin).toBe('https://api.petcare.example');
    expect(new URL(up.url).pathname).toMatch(/^\/api\/v1\/files\/[^/]+$/);
    expect(new URL(down.url).origin).toBe('https://api.petcare.example');
    expect(new URL(down.url).searchParams.get('download')).toBe('1');
    expect(s.verify(new URL(down.url).pathname.split('/').pop()!, 'get').key).toBe('documents/p/x.pdf');
  });
});

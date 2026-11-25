import { registerAs } from '@nestjs/config';

export const storageConfig = registerAs('storage', () => ({
  /** "local" (development: files on disk, HMAC-signed URLs served by the API) or "s3". */
  driver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 's3',
  localRoot: process.env.STORAGE_LOCAL_ROOT ?? 'storage',
  signingSecret: process.env.STORAGE_SIGNING_SECRET ?? '',
  signedUrlTtlSeconds: parseInt(process.env.SIGNED_URL_TTL_SECONDS ?? '300', 10),
  maxUploadBytes: parseInt(process.env.MAX_UPLOAD_BYTES ?? String(25 * 1024 * 1024), 10),
  s3: {
    bucket: process.env.S3_BUCKET ?? '',
    region: process.env.S3_REGION ?? 'us-east-1',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    /** Explicit credentials (Cloudflare R2 API token). When empty, the AWS default chain is used. */
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    /**
     * WHEN_REQUIRED keeps presigned URLs free of the default CRC32 checksum parameters that newer AWS SDKs
     * add, which Cloudflare R2 (and some other S3-compatible stores) do not accept. AWS S3 accepts both.
     */
    checksumMode: (process.env.S3_CHECKSUM_MODE ?? 'WHEN_REQUIRED') as 'WHEN_REQUIRED' | 'WHEN_SUPPORTED',
  },
  /** "none" disables scanning (recorded as SKIPPED); "clamav" uses clamd over TCP. */
  malwareScanner: (process.env.MALWARE_SCANNER ?? 'none') as 'none' | 'clamav',
  clamavHost: process.env.CLAMAV_HOST ?? '127.0.0.1',
  clamavPort: parseInt(process.env.CLAMAV_PORT ?? '3310', 10),
}));

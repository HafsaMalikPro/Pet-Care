import {
  CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand,
  HeadObjectCommand, PutObjectCommand, S3Client, S3ClientConfig, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve, sep } from 'path';
import type { Readable } from 'stream';
import { AppError } from '../../common/errors';
import { hmac, safeEqual } from '../../common/utils/crypto';

export interface SignedTokenPayload {
  key: string;
  op: 'get' | 'put';
  exp: number;
  fileName?: string;
  mimeType?: string;
  maxBytes?: number;
}

export interface UploadInstruction {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

/**
 * Private object storage (Part 29). Never exposes raw storage URLs: all access goes
 * through short-lived signed URLs. Drivers: "s3" (any S3-compatible service) and
 * "local" (development; files kept outside the iCloud-synced project directory).
 */
export interface S3Settings { region: string; endpoint?: string; forcePathStyle: boolean; accessKeyId?: string; secretAccessKey?: string; checksumMode?: 'WHEN_REQUIRED' | 'WHEN_SUPPORTED' }

/** S3 client options. Compatible with AWS S3, Cloudflare R2 (region "auto", account endpoint) and MinIO. */
export function s3ClientConfig(s: S3Settings): S3ClientConfig {
  const mode = s.checksumMode ?? 'WHEN_REQUIRED';
  return {
    region: s.region,
    endpoint: s.endpoint,
    forcePathStyle: s.forcePathStyle,
    requestChecksumCalculation: mode,
    responseChecksumValidation: mode,
    ...(s.accessKeyId && s.secretAccessKey ? { credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey } } : {}),
  };
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: 'local' | 's3';
  private readonly s3?: S3Client;
  private readonly bucket: string;
  private readonly root: string;
  private readonly secret: string;
  private readonly ttl: number;
  readonly maxUploadBytes: number;
  private readonly apiUrl: string;

  constructor(config: ConfigService) {
    this.driver = config.get('storage.driver') ?? 'local';
    this.secret = config.getOrThrow('storage.signingSecret');
    this.ttl = config.get('storage.signedUrlTtlSeconds') ?? 300;
    this.maxUploadBytes = config.get('storage.maxUploadBytes') ?? 25 * 1024 * 1024;
    // Local-driver signed URLs are served by the API (/api/v1/files), so they must use the API origin:
    // with app.<domain> and api.<domain> split, the web origin has no /api/v1 rewrite.
    this.apiUrl = (config.get<string>('app.apiUrl') ?? 'http://localhost:4000').replace(/\/+$/, '');
    const localRoot = config.get<string>('storage.localRoot') ?? 'storage';
    this.root = process.env.STORAGE_LOCAL_ROOT ? resolve(localRoot) : join(homedir(), '.petcare', process.env.NODE_ENV === 'test' ? 'storage-test' : 'storage');
    this.bucket = config.get('storage.s3.bucket') ?? '';
    if (this.driver === 's3') {
      this.s3 = new S3Client(s3ClientConfig(config.get('storage.s3')!));
    }
  }

  get isLocal() {
    return this.driver === 'local';
  }

  async createUpload(key: string, mimeType: string, maxBytes: number): Promise<UploadInstruction> {
    const expiresAt = new Date(Date.now() + this.ttl * 1000);
    if (this.driver === 's3') {
      const url = await getSignedUrl(this.s3!, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: mimeType }), { expiresIn: this.ttl });
      return { method: 'PUT', url, headers: { 'Content-Type': mimeType }, expiresAt: expiresAt.toISOString() };
    }
    const token = this.sign({ key, op: 'put', exp: expiresAt.getTime(), mimeType, maxBytes });
    return { method: 'PUT', url: `${this.apiUrl}/api/v1/files/${token}`, headers: { 'Content-Type': mimeType }, expiresAt: expiresAt.toISOString() };
  }

  /** Multipart upload for large files (S3 only; local driver accepts single PUT up to the size limit). */
  async createMultipart(key: string, mimeType: string, parts: number) {
    if (this.driver !== 's3') return null;
    const created = await this.s3!.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: mimeType }));
    const urls = await Promise.all(
      Array.from({ length: parts }, (_, i) =>
        getSignedUrl(this.s3!, new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: created.UploadId, PartNumber: i + 1 }), { expiresIn: 3600 }),
      ),
    );
    return { uploadId: created.UploadId!, partUrls: urls };
  }

  async completeMultipart(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]) {
    await this.s3!.send(new CompleteMultipartUploadCommand({
      Bucket: this.bucket, Key: key, UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
    }));
  }

  async getDownloadUrl(key: string, fileName: string, mimeType: string, inline = true): Promise<{ url: string; expiresAt: string }> {
    const expiresAt = new Date(Date.now() + this.ttl * 1000);
    const disposition = `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/[^\w.\- ]/g, '_')}"`;
    if (this.driver === 's3') {
      const url = await getSignedUrl(this.s3!, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition, ResponseContentType: mimeType }), { expiresIn: this.ttl });
      return { url, expiresAt: expiresAt.toISOString() };
    }
    const token = this.sign({ key, op: 'get', exp: expiresAt.getTime(), fileName, mimeType });
    return { url: `${this.apiUrl}/api/v1/files/${token}${inline ? '' : '?download=1'}`, expiresAt: expiresAt.toISOString() };
  }

  async putObject(key: string, body: Buffer, mimeType: string) {
    if (this.driver === 's3') {
      await this.s3!.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mimeType }));
      return;
    }
    const path = this.localPath(key);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, body);
  }

  async getObject(key: string): Promise<Buffer> {
    if (this.driver === 's3') {
      const res = await this.s3!.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const chunks: Buffer[] = [];
      for await (const chunk of res.Body as Readable) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks);
    }
    return fs.readFile(this.localPath(key));
  }

  async headObject(key: string): Promise<{ size: number } | null> {
    try {
      if (this.driver === 's3') {
        const h = await this.s3!.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
        return { size: Number(h.ContentLength ?? 0) };
      }
      const st = await fs.stat(this.localPath(key));
      return { size: st.size };
    } catch {
      return null;
    }
  }

  async checksum(key: string): Promise<string> {
    if (this.driver === 'local') {
      return new Promise((res, rej) => {
        const h = createHash('sha256');
        createReadStream(this.localPath(key)).on('data', (c) => h.update(c)).on('end', () => res(h.digest('hex'))).on('error', rej);
      });
    }
    return createHash('sha256').update(await this.getObject(key)).digest('hex');
  }

  async deleteObject(key: string) {
    try {
      if (this.driver === 's3') await this.s3!.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
      else await fs.unlink(this.localPath(key));
    } catch (e) {
      this.logger.warn(`Failed to delete ${key}: ${(e as Error).message}`);
    }
  }

  localPath(key: string): string {
    const root = resolve(this.root);
    const p = resolve(root, key);
    if (p === root || !p.startsWith(root + sep)) throw new AppError('INVALID_KEY', 'Invalid storage key', 400);
    return p;
  }

  sign(payload: SignedTokenPayload): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${hmac(this.secret, body)}`;
  }

  verify(token: string, op: 'get' | 'put'): SignedTokenPayload {
    const [body, sig] = token.split('.');
    if (!body || !sig || !safeEqual(sig, hmac(this.secret, body))) throw new AppError('INVALID_SIGNATURE', 'Invalid or tampered link', 403);
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as SignedTokenPayload;
    if (payload.op !== op) throw new AppError('INVALID_SIGNATURE', 'Invalid link', 403);
    if (Date.now() > payload.exp) throw new AppError('LINK_EXPIRED', 'This link has expired', 410);
    return payload;
  }
}

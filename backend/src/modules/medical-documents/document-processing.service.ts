import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { ALLOWED_MIME, detectMime } from '../../infrastructure/storage/file-signature';
import { MalwareScannerService } from '../../infrastructure/storage/malware-scanner.service';
import { StorageService } from '../../infrastructure/storage/storage.service';

/** Uploads land here; a signed upload URL is only ever issued for keys under this prefix. */
export const QUARANTINE_PREFIX = 'quarantine';
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };

/** Final (immutable) keys carry this marker; no upload URL is ever issued for them. */
export const isFinalKey = (key: string) => /\/final-[^/]+$/.test(key);

/** Final key for a version: same folder (quarantine → documents), fresh random name. */
export function finalKeyFor(uploadKey: string, version: number, mimeType: string): string {
  const folder = uploadKey.replace(new RegExp(`^${QUARANTINE_PREFIX}/`), 'documents/').replace(/\/[^/]+$/, '');
  return `${folder}/final-v${version}-${randomUUID()}.${EXT[mimeType] ?? 'bin'}`;
}

/**
 * Upload integrity pipeline (Part 29).
 *
 * 1. **Snapshot first (SEC-01):** the uploaded object is copied server-side to a fresh final key that no signed URL
 *    was ever issued for; the version is pointed at it; the upload object is deleted. Re-using the upload URL after
 *    this point can only create an orphan in quarantine (purged by the maintenance job / bucket lifecycle rule).
 * 2. **Verify the snapshot**, in one streaming pass (PERF-07): exact size, MIME by magic number, SHA-256 against the
 *    client-computed checksum; then a streaming malware scan (ClamAV, when enabled).
 * Only then is the version AVAILABLE. Rejected objects are deleted. The step order makes retries safe: a retry finds
 * the version already pointing at its final key and verifies that.
 */
@Injectable()
export class DocumentProcessingService {
  private readonly logger = new Logger(DocumentProcessingService.name);
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly scanner: MalwareScannerService) {}

  /** Size, SHA-256 and the first bytes (for magic-number detection) in a single streaming pass. */
  private async inspect(key: string): Promise<{ size: number; sha256: string; head: Buffer }> {
    const hash = createHash('sha256');
    let size = 0;
    let head = Buffer.alloc(0);
    for await (const raw of await this.storage.getObjectStream(key)) {
      const chunk = Buffer.from(raw as Buffer);
      hash.update(chunk);
      size += chunk.length;
      if (head.length < 64) head = Buffer.concat([head, chunk.subarray(0, 64 - head.length)]);
    }
    return { size, sha256: hash.digest('hex'), head };
  }

  async process(versionId: string): Promise<'AVAILABLE' | 'REJECTED'> {
    const v = await this.prisma.documentVersion.findUnique({ where: { id: versionId }, include: { document: true } });
    if (!v) return 'REJECTED';
    if (v.uploadStatus === 'AVAILABLE' || v.uploadStatus === 'REJECTED') return v.uploadStatus;
    let key = v.storageKey;
    const reject = async (reason: string) => {
      await this.storage.deleteObject(key);
      await this.prisma.$transaction(async (tx) => {
        await tx.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'REJECTED', rejectReason: reason, scanStatus: reason.startsWith('Malware') ? 'INFECTED' : v.scanStatus } });
        // A failed first upload leaves the document unusable; a failed new version keeps the previous one.
        if (v.version === 1) await tx.medicalDocument.update({ where: { id: v.documentId }, data: { status: 'REJECTED' } });
      });
      this.logger.warn(`Document version ${v.id} rejected: ${reason}`);
      return 'REJECTED' as const;
    };

    if (!isFinalKey(key)) {
      const uploaded = await this.storage.headObject(key);
      if (!uploaded) return reject('Upload not received');
      if (uploaded.size !== v.sizeBytes) return reject(`Size mismatch (expected ${v.sizeBytes}, got ${uploaded.size})`);
      const finalKey = finalKeyFor(key, v.version, v.mimeType);
      await this.storage.copyObject(key, finalKey);
      await this.prisma.documentVersion.update({ where: { id: v.id }, data: { storageKey: finalKey } });
      await this.storage.deleteObject(key);
      key = finalKey;
    }

    const info = await this.inspect(key).catch(() => null);
    if (!info) return reject('Upload not received');
    if (info.size !== v.sizeBytes) return reject(`Size mismatch (expected ${v.sizeBytes}, got ${info.size})`);
    const actual = detectMime(info.head);
    if (!actual || !(actual in ALLOWED_MIME)) return reject('Unsupported or unrecognized file type');
    if (actual !== v.mimeType) return reject(`File content (${actual}) does not match declared type (${v.mimeType})`);
    if (v.checksumSha256 && v.checksumSha256 !== info.sha256) return reject('Checksum mismatch: the file was corrupted during upload');
    const scan = this.scanner.enabled ? await this.scanner.scanStream(await this.storage.getObjectStream(key)) : { result: 'SKIPPED' as const, detail: undefined };
    if (scan.result === 'INFECTED') return reject(`Malware detected: ${scan.detail ?? ''}`);
    if (scan.result === 'FAILED') throw new Error(`Malware scan failed: ${scan.detail}`); // retried by the queue
    await this.prisma.$transaction(async (tx) => {
      await tx.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'AVAILABLE', scanStatus: scan.result, checksumSha256: info.sha256 } });
      await tx.medicalDocument.update({ where: { id: v.documentId }, data: { status: 'AVAILABLE', currentVersion: v.version } });
    });
    return 'AVAILABLE';
  }
}

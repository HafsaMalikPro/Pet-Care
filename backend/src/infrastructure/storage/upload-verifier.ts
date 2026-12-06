import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { ALLOWED_MIME, detectMime } from './file-signature';
import { MalwareScannerService } from './malware-scanner.service';
import { StorageService } from './storage.service';

export type VerifyResult =
  | { ok: true; key: string; sha256: string; scan: 'CLEAN' | 'SKIPPED' }
  | { ok: false; key: string; reason: string; infected: boolean };

/**
 * The upload integrity steps of the document pipeline, for other uploads (message attachments):
 * 1. snapshot the quarantined upload to a fresh final key no signed URL was issued for, and delete the upload;
 * 2. verify the snapshot in one streaming pass: exact size, type by magic number, SHA-256 against the declared value;
 * 3. stream it through the malware scanner when enabled.
 * `onSnapshot` persists the final key before verification, so a retry verifies the same object. A scanner outage
 * throws (the caller's job is retried); every other failure deletes the object and returns a reason.
 */
@Injectable()
export class UploadVerifier {
  constructor(private readonly storage: StorageService, private readonly scanner: MalwareScannerService) {}

  async verify(o: { key: string; finalKey: string; isFinal: boolean; sizeBytes: number; mimeType: string; checksumSha256: string; onSnapshot: (finalKey: string) => Promise<unknown> }): Promise<VerifyResult> {
    let key = o.key;
    const fail = async (reason: string, infected = false): Promise<VerifyResult> => {
      await this.storage.deleteObject(key).catch(() => undefined);
      return { ok: false, key, reason, infected };
    };
    if (!o.isFinal) {
      const uploaded = await this.storage.headObject(key);
      if (!uploaded) return fail('Upload not received');
      if (uploaded.size !== o.sizeBytes) return fail(`Size mismatch (expected ${o.sizeBytes}, got ${uploaded.size})`);
      await this.storage.copyObject(key, o.finalKey);
      await o.onSnapshot(o.finalKey);
      await this.storage.deleteObject(key);
      key = o.finalKey;
    }
    const hash = createHash('sha256');
    let size = 0;
    let head = Buffer.alloc(0);
    try {
      for await (const raw of await this.storage.getObjectStream(key)) {
        const chunk = Buffer.from(raw as Buffer);
        hash.update(chunk);
        size += chunk.length;
        if (head.length < 64) head = Buffer.concat([head, chunk.subarray(0, 64 - head.length)]);
      }
    } catch {
      return fail('Upload not received');
    }
    if (size !== o.sizeBytes) return fail(`Size mismatch (expected ${o.sizeBytes}, got ${size})`);
    const actual = detectMime(head);
    if (!actual || !(actual in ALLOWED_MIME)) return fail('Unsupported or unrecognized file type');
    if (actual !== o.mimeType) return fail(`File content (${actual}) does not match declared type (${o.mimeType})`);
    const sha256 = hash.digest('hex');
    if (sha256 !== o.checksumSha256) return fail('Checksum mismatch: the file was corrupted during upload');
    const scan = this.scanner.enabled ? await this.scanner.scanStream(await this.storage.getObjectStream(key)) : { result: 'SKIPPED' as const, detail: undefined };
    if (scan.result === 'INFECTED') return fail(`Malware detected: ${scan.detail ?? ''}`, true);
    if (scan.result === 'FAILED') throw new Error(`Malware scan failed: ${scan.detail}`);
    return { ok: true, key, sha256, scan: scan.result };
  }
}

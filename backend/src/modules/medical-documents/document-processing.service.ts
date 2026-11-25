import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { ALLOWED_MIME, detectMime } from '../../infrastructure/storage/file-signature';
import { MalwareScannerService } from '../../infrastructure/storage/malware-scanner.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { createHash } from 'crypto';

/**
 * Upload integrity pipeline (Part 29): size check, MIME verification by magic number,
 * SHA-256 checksum verification against the client-computed value, malware scan.
 * Only then is a version AVAILABLE. Rejected objects are deleted from storage.
 */
@Injectable()
export class DocumentProcessingService {
  private readonly logger = new Logger(DocumentProcessingService.name);
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly scanner: MalwareScannerService) {}

  async process(versionId: string): Promise<'AVAILABLE' | 'REJECTED'> {
    const v = await this.prisma.documentVersion.findUnique({ where: { id: versionId }, include: { document: true } });
    if (!v) return 'REJECTED';
    if (v.uploadStatus === 'AVAILABLE' || v.uploadStatus === 'REJECTED') return v.uploadStatus;
    const reject = async (reason: string) => {
      await this.storage.deleteObject(v.storageKey);
      await this.prisma.$transaction(async (tx) => {
        await tx.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'REJECTED', rejectReason: reason, scanStatus: reason.startsWith('Malware') ? 'INFECTED' : v.scanStatus } });
        // A failed first upload leaves the document unusable; a failed new version keeps the previous one.
        if (v.version === 1) await tx.medicalDocument.update({ where: { id: v.documentId }, data: { status: 'REJECTED' } });
      });
      this.logger.warn(`Document version ${v.id} rejected: ${reason}`);
      return 'REJECTED' as const;
    };
    const head = await this.storage.headObject(v.storageKey);
    if (!head) return reject('Upload not received');
    if (head.size !== v.sizeBytes) return reject(`Size mismatch (expected ${v.sizeBytes}, got ${head.size})`);
    const buf = await this.storage.getObject(v.storageKey);
    const actual = detectMime(buf);
    if (!actual || !(actual in ALLOWED_MIME)) return reject('Unsupported or unrecognized file type');
    if (actual !== v.mimeType) return reject(`File content (${actual}) does not match declared type (${v.mimeType})`);
    const checksum = createHash('sha256').update(buf).digest('hex');
    if (v.checksumSha256 && v.checksumSha256 !== checksum) return reject('Checksum mismatch: the file was corrupted during upload');
    const scan = await this.scanner.scan(buf);
    if (scan.result === 'INFECTED') return reject(`Malware detected: ${scan.detail ?? ''}`);
    if (scan.result === 'FAILED') throw new Error(`Malware scan failed: ${scan.detail}`); // retried by the queue
    await this.prisma.$transaction(async (tx) => {
      await tx.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'AVAILABLE', scanStatus: scan.result, checksumSha256: checksum } });
      await tx.medicalDocument.update({ where: { id: v.documentId }, data: { status: 'AVAILABLE', currentVersion: v.version } });
    });
    return 'AVAILABLE';
  }
}

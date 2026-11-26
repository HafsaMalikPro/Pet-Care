import { Injectable, Logger } from '@nestjs/common';
import { MessageAttachment, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { QUEUES } from '../../infrastructure/queues/queue-names';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { ALLOWED_MIME } from '../../infrastructure/storage/file-signature';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { UploadVerifier } from '../../infrastructure/storage/upload-verifier';
import { isFinalKey, QUARANTINE_PREFIX } from '../medical-documents/document-processing.service';

/** Up to 16 MB each (a single signed upload), up to 5 per message. */
export const ATTACHMENT_MAX_BYTES = 16 * 1024 * 1024;
export const ATTACHMENTS_PER_MESSAGE = 5;
const PENDING_PER_USER = 20;
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };

/** Who is acting: the conversation's owner, or staff of the conversation's clinic. */
export type Side = { kind: 'owner'; user: AuthUser } | { kind: 'clinic'; user: AuthUser; ctx: ClinicContext };

export const attachmentView = (a: Pick<MessageAttachment, 'id' | 'fileName' | 'mimeType' | 'sizeBytes' | 'status' | 'scanStatus' | 'rejectReason'>) =>
  ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, status: a.status, scanStatus: a.scanStatus, rejectReason: a.rejectReason });

/**
 * Photos and documents in owner ↔ clinic messages. Same integrity pipeline as medical documents: signed upload to a
 * quarantine key, snapshot to a final key, size / type / SHA-256 checks, malware scan when enabled. Attachments are
 * linked to a message only by their uploader, inside the message's own transaction. Downloads are short-lived signed
 * URLs after a conversation access check, and are audited.
 */
@Injectable()
export class MessageAttachmentsService {
  private readonly logger = new Logger(MessageAttachmentsService.name);
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly verifier: UploadVerifier, private readonly queues: QueueService, private readonly audit: AuditService) {}

  private async conversation(side: Side, conversationId: string) {
    const c = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    const allowed = c && (side.kind === 'owner' ? c.ownerId === side.user.id : c.clinicId === side.ctx.clinicId);
    if (!c || !allowed) throw Errors.notFound('Conversation');
    return c;
  }

  async init(side: Side, conversationId: string, d: { fileName: string; mimeType: string; sizeBytes: number; checksumSha256: string }) {
    const c = await this.conversation(side, conversationId);
    if (side.kind === 'owner' && c.status === 'CLOSED') throw Errors.conflict('CONVERSATION_CLOSED', 'This conversation was closed by the clinic. Start a new one if you need help.');
    if (!(d.mimeType in ALLOWED_MIME)) throw Errors.invalid('INVALID_FILE_TYPE', 'Allowed: PDF, PNG, JPEG, WebP, GIF or HEIC');
    if (d.sizeBytes > ATTACHMENT_MAX_BYTES) throw new AppError('FILE_TOO_LARGE', 'Attachments can be up to 16 MB', 413);
    const pending = await this.prisma.messageAttachment.count({ where: { uploadedById: side.user.id, messageId: null, status: { in: ['PENDING_UPLOAD', 'PROCESSING', 'AVAILABLE'] }, createdAt: { gt: new Date(Date.now() - 24 * 3_600_000) } } });
    if (pending >= PENDING_PER_USER) throw new AppError('TOO_MANY_PENDING_ATTACHMENTS', 'Send or remove your pending attachments first.', 429);
    const id = randomUUID();
    const key = `${QUARANTINE_PREFIX}/attachments/${c.id}/${id}-${randomUUID()}.${EXT[d.mimeType]}`;
    const row = await this.prisma.messageAttachment.create({
      data: { id, conversationId: c.id, clinicId: c.clinicId, uploadedById: side.user.id, fileName: d.fileName.replace(/[\\/\r\n]/g, '_').slice(0, 200), mimeType: d.mimeType, sizeBytes: d.sizeBytes, checksumSha256: d.checksumSha256.toLowerCase(), storageKey: key },
    });
    return { attachment: attachmentView(row), upload: await this.storage.createUpload(key, d.mimeType, d.sizeBytes) };
  }

  private async own(side: Side, conversationId: string, attachmentId: string) {
    await this.conversation(side, conversationId);
    const a = await this.prisma.messageAttachment.findFirst({ where: { id: attachmentId, conversationId, uploadedById: side.user.id } });
    if (!a) throw Errors.notFound('Attachment');
    return a;
  }

  /** Idempotent: completing again returns the current state. */
  async complete(side: Side, conversationId: string, attachmentId: string) {
    const a = await this.own(side, conversationId, attachmentId);
    if (a.status === 'PENDING_UPLOAD') {
      await this.prisma.messageAttachment.update({ where: { id: a.id }, data: { status: 'PROCESSING' } });
      if (process.env.QUEUE_INLINE === 'true' || this.storage.isLocal) await this.process(a.id);
      else await this.queues.add(QUEUES.documents, 'attachment', { attachmentId: a.id }, { jobId: `att-${a.id}` });
    }
    return attachmentView(await this.prisma.messageAttachment.findUniqueOrThrow({ where: { id: a.id } }));
  }

  async process(attachmentId: string) {
    const a = await this.prisma.messageAttachment.findUnique({ where: { id: attachmentId } });
    if (!a || a.status === 'AVAILABLE' || a.status === 'REJECTED') return a?.status ?? 'REJECTED';
    const result = await this.verifier.verify({
      key: a.storageKey, isFinal: isFinalKey(a.storageKey), finalKey: `attachments/${a.conversationId}/final-${randomUUID()}.${EXT[a.mimeType] ?? 'bin'}`,
      sizeBytes: a.sizeBytes, mimeType: a.mimeType, checksumSha256: a.checksumSha256,
      onSnapshot: (finalKey) => this.prisma.messageAttachment.update({ where: { id: a.id }, data: { storageKey: finalKey } }),
    });
    if (!result.ok) {
      await this.prisma.messageAttachment.update({ where: { id: a.id }, data: { status: 'REJECTED', rejectReason: result.reason, scanStatus: result.infected ? 'INFECTED' : a.scanStatus } });
      this.logger.warn(`Attachment ${a.id} rejected: ${result.reason}`);
      return 'REJECTED';
    }
    await this.prisma.messageAttachment.update({ where: { id: a.id }, data: { status: 'AVAILABLE', scanStatus: result.scan, storageKey: result.key } });
    return 'AVAILABLE';
  }

  /**
   * Links verified attachments to a new message, inside the message's transaction. Only the sender's own, available,
   * not-yet-sent uploads in this conversation qualify; anything else fails the whole send.
   */
  async linkToMessage(tx: Tx, o: { conversationId: string; senderId: string; messageId: string; ids?: string[] }) {
    const ids = [...new Set(o.ids ?? [])];
    if (!ids.length) return;
    if (ids.length > ATTACHMENTS_PER_MESSAGE) throw Errors.invalid('TOO_MANY_ATTACHMENTS', `Up to ${ATTACHMENTS_PER_MESSAGE} attachments per message`);
    const linked = await tx.messageAttachment.updateMany({ where: { id: { in: ids }, conversationId: o.conversationId, uploadedById: o.senderId, status: 'AVAILABLE', messageId: null }, data: { messageId: o.messageId } });
    if (linked.count !== ids.length) throw Errors.invalid('INVALID_ATTACHMENTS', 'An attachment is not ready, was already sent, or is not yours');
  }

  async download(side: Side, conversationId: string, attachmentId: string, meta?: RequestMeta) {
    await this.conversation(side, conversationId);
    const a = await this.prisma.messageAttachment.findFirst({ where: { id: attachmentId, conversationId, status: 'AVAILABLE', OR: [{ messageId: { not: null } }, { uploadedById: side.user.id }] } });
    if (!a) throw Errors.notFound('Attachment');
    await this.audit.log({ actorId: side.user.id, action: 'message.attachment_download', entityType: 'message_attachment', entityId: a.id, clinicId: a.clinicId, metadata: { conversationId, side: side.kind }, meta });
    return this.storage.getDownloadUrl(a.storageKey, a.fileName, a.mimeType, a.mimeType.startsWith('image/') || a.mimeType === 'application/pdf');
  }

  /** Uploads never sent within 24 h are removed (object deleted, row kept as REJECTED for the record). */
  async expireUnsent(olderThanMs = 24 * 3_600_000) {
    const stale = await this.prisma.messageAttachment.findMany({ where: { messageId: null, status: { in: ['PENDING_UPLOAD', 'PROCESSING', 'AVAILABLE'] }, createdAt: { lt: new Date(Date.now() - olderThanMs) } }, take: 500 });
    for (const a of stale) await this.storage.deleteObject(a.storageKey).catch(() => undefined);
    if (stale.length) await this.prisma.messageAttachment.updateMany({ where: { id: { in: stale.map((a) => a.id) }, messageId: null }, data: { status: 'REJECTED', rejectReason: 'Not sent within 24 hours' } });
    return stale.length;
  }

  forMessages(where: Prisma.MessageAttachmentWhereInput) {
    return this.prisma.messageAttachment.findMany({ where, orderBy: { createdAt: 'asc' } });
  }
}

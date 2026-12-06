import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { QUEUES, workerConcurrency } from '../infrastructure/queues/queue-names';
import { DocumentProcessingService } from '../modules/medical-documents/document-processing.service';
import { MessageAttachmentsService } from '../modules/messaging/message-attachments.service';
import { RecordImportService } from '../modules/record-import/record-import.service';

@Processor(QUEUES.documents, { concurrency: workerConcurrency(QUEUES.documents) })
export class DocumentWorker extends WorkerHost {
  private readonly logger = new Logger(DocumentWorker.name);
  constructor(private readonly processing: DocumentProcessingService, private readonly prisma: PrismaService, private readonly attachments: MessageAttachmentsService, private readonly imports: RecordImportService) { super(); }
  process(job: Job<{ versionId?: string; attachmentId?: string; importId?: string }>) {
    if (job.name === 'record-import' && job.data.importId) return this.imports.extract(job.data.importId);
    if (job.name === 'attachment' && job.data.attachmentId) return this.attachments.process(job.data.attachmentId);
    return this.processing.process(job.data.versionId!);
  }
  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ versionId?: string; attachmentId?: string; importId?: string }>, err: Error) {
    if (job.attemptsMade >= (job.opts.attempts ?? 1) && job.data.importId) {
      await this.prisma.recordImport.updateMany({ where: { id: job.data.importId, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'FAILED', error: 'The document could not be processed. Please try again later.', completedAt: new Date() } });
      return;
    }
    if (job.attemptsMade >= (job.opts.attempts ?? 1) && job.data.attachmentId) {
      await this.prisma.messageAttachment.updateMany({ where: { id: job.data.attachmentId, status: 'PROCESSING' }, data: { status: 'REJECTED', scanStatus: 'FAILED', rejectReason: 'Processing failed' } });
      return;
    }
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await this.prisma.documentVersion.updateMany({ where: { id: job.data.versionId, uploadStatus: 'PROCESSING' }, data: { uploadStatus: 'REJECTED', scanStatus: 'FAILED', rejectReason: 'Processing failed. Please upload again.' } });
      this.logger.error(`Document processing permanently failed for ${job.data.versionId}: ${err.message}`);
    }
  }
}

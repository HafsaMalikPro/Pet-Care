import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { QUEUES, workerConcurrency } from '../infrastructure/queues/queue-names';
import { DocumentProcessingService } from '../modules/medical-documents/document-processing.service';

@Processor(QUEUES.documents, { concurrency: workerConcurrency(QUEUES.documents) })
export class DocumentWorker extends WorkerHost {
  private readonly logger = new Logger(DocumentWorker.name);
  constructor(private readonly processing: DocumentProcessingService, private readonly prisma: PrismaService) { super(); }
  process(job: Job<{ versionId: string }>) {
    return this.processing.process(job.data.versionId);
  }
  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ versionId: string }>, err: Error) {
    if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await this.prisma.documentVersion.updateMany({ where: { id: job.data.versionId, uploadStatus: 'PROCESSING' }, data: { uploadStatus: 'REJECTED', scanStatus: 'FAILED', rejectReason: 'Processing failed. Please upload again.' } });
      this.logger.error(`Document processing permanently failed for ${job.data.versionId}: ${err.message}`);
    }
  }
}

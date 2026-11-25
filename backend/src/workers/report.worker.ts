import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { QUEUES, workerConcurrency } from '../infrastructure/queues/queue-names';
import { ExportsService } from '../modules/exports/exports.service';

/** Medical passport and account exports (PDF/JSON generation). */
@Processor(QUEUES.exports, { concurrency: workerConcurrency(QUEUES.exports) })
export class ReportWorker extends WorkerHost {
  constructor(private readonly exports: ExportsService) { super(); }
  process(job: Job<{ exportId: string }>) {
    return this.exports.generate(job.data.exportId);
  }
}

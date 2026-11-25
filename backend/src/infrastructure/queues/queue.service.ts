import { getQueueToken } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { JobsOptions, Queue } from 'bullmq';
import { QueueName } from './queue-names';

@Injectable()
export class QueueService {
  constructor(private readonly moduleRef: ModuleRef) {}

  queue(name: QueueName): Queue {
    return this.moduleRef.get<Queue>(getQueueToken(name), { strict: false });
  }

  /** Adds a job. A deterministic jobId gives duplicate prevention: BullMQ ignores re-adds. */
  async add(name: QueueName, jobName: string, data: unknown, opts: JobsOptions = {}) {
    return this.queue(name).add(jobName, data, opts);
  }

  async remove(name: QueueName, jobId: string) {
    const job = await this.queue(name).getJob(jobId);
    if (job) await job.remove().catch(() => undefined);
  }
}

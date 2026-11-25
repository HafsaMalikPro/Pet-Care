import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Tx } from '../database/prisma.service';

export interface DomainEvent {
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/**
 * Transactional outbox (Part 28): events are inserted in the same DB transaction as the
 * business change; the worker's relay publishes them to the domain-events queue.
 */
@Injectable()
export class OutboxService {
  async add(tx: Tx, event: DomainEvent) {
    await tx.outboxEvent.create({
      data: { ...event, payload: event.payload as Prisma.InputJsonValue },
    });
  }
}

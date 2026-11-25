import { Injectable, Logger } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { NotificationService } from '../modules/notifications/notification.service';
import { petRecipients } from '../modules/pets/pet-utils';

type Handler = (e: OutboxEvent, p: Record<string, unknown>) => Promise<void>;

/**
 * Domain event handlers (consumers of the transactional outbox). Every handler is idempotent:
 * notifications are deduplicated by event id.
 */
@Injectable()
export class DomainEventHandlers {
  private readonly logger = new Logger('DomainEvents');
  private readonly handlers: Record<string, Handler>;

  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationService) {
    this.handlers = {
      'prescription.created': (e, p) => this.prescription(e, p, 'New prescription'),
      'prescription.updated': (e, p) => this.prescription(e, p, 'Prescription updated'),
      'prescription.discontinued': (e, p) => this.prescription(e, p, 'Prescription discontinued'),
    };
  }

  register(type: string, handler: Handler) {
    this.handlers[type] = handler;
  }

  async handle(event: OutboxEvent) {
    const h = this.handlers[event.type];
    if (!h) {
      this.logger.debug(`No handler for ${event.type}`);
      return;
    }
    await h(event, event.payload as Record<string, unknown>);
  }

  private async prescription(e: OutboxEvent, p: Record<string, unknown>, title: string) {
    const rx = await this.prisma.prescription.findUnique({ where: { id: e.aggregateId }, include: { pet: { select: { id: true, name: true } }, clinic: { select: { name: true } }, items: { select: { medicationName: true } } } });
    if (!rx) return;
    await this.notifications.notify({
      userIds: await petRecipients(this.prisma, rx.petId, 'MEDICATION'),
      category: 'PRESCRIPTION',
      title: `${title} for ${rx.pet.name}`,
      body: `${rx.clinic?.name ?? 'Your clinic'}: ${rx.items.map((i) => i.medicationName).join(', ')}. Open PetCare to see dosage instructions and the dose schedule.`,
      link: `/medications?pet=${rx.petId}`,
      dedupeKey: `event:${e.id}`,
    });
    void p;
  }
}

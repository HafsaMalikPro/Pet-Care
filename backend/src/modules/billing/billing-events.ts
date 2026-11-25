import { Injectable, OnModuleInit } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { DomainEventHandlers } from '../../workers/domain-events';
import { NotificationService } from '../notifications/notification.service';

const money = (n: number, c: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: c }).format(n);

@Injectable()
export class BillingEventHandlers implements OnModuleInit {
  constructor(private readonly handlers: DomainEventHandlers, private readonly prisma: PrismaService, private readonly notifications: NotificationService) {}

  onModuleInit() {
    this.handlers.register('invoice.issued', async (e: OutboxEvent) => {
      const inv = await this.prisma.invoice.findUnique({ where: { id: e.aggregateId }, include: { clinic: { select: { name: true } }, pet: { select: { name: true } } } });
      if (!inv?.ownerId) return;
      await this.notifications.notify({ userIds: [inv.ownerId], category: 'ACCOUNT', title: `Invoice ${inv.number} from ${inv.clinic.name}`, body: `${money(inv.total.toNumber(), inv.currency)} for ${inv.pet?.name ?? 'your pet'}${inv.dueAt ? `, due ${inv.dueAt.toISOString().slice(0, 10)}` : ''}.`, link: `/billing/invoices/${inv.id}`, dedupeKey: `event:${e.id}` });
    });
  }
}

import { Injectable, OnModuleInit } from '@nestjs/common';
import { OutboxEvent } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { DomainEventHandlers } from '../../workers/domain-events';
import { NotificationService } from '../notifications/notification.service';
import { petRecipients } from '../pets/pet-utils';

/** Lab notifications: the ordering vet when results arrive; the owner when results are released (Part 12.3). */
@Injectable()
export class LabEventHandlers implements OnModuleInit {
  constructor(private readonly handlers: DomainEventHandlers, private readonly prisma: PrismaService, private readonly notifications: NotificationService) {}

  onModuleInit() {
    this.handlers.register('lab.result_ready', (e) => this.ready(e));
    this.handlers.register('lab.result_released', (e) => this.released(e));
  }

  private async ready(e: OutboxEvent) {
    const r = await this.prisma.labResult.findUnique({ where: { id: e.aggregateId }, include: { pet: { select: { name: true } }, order: { select: { id: true, doctor: { select: { member: { select: { userId: true } } } } } }, values: { select: { flag: true } } } });
    const vet = r?.order?.doctor.member?.userId;
    if (!r || !vet) return;
    const abnormal = r.values.filter((v) => v.flag !== 'NORMAL').length;
    await this.notifications.notify({ userIds: [vet], category: 'LABORATORY', title: `Lab results ready for ${r.pet.name}`, body: `${abnormal ? `${abnormal} value(s) outside the reference range. ` : ''}Review to release them to the owner.`, link: `/clinic/laboratory?open=${r.order!.id}`, dedupeKey: `event:${e.id}` });
  }

  private async released(e: OutboxEvent) {
    const r = await this.prisma.labResult.findUnique({ where: { id: e.aggregateId }, include: { pet: { select: { id: true, name: true } }, order: { select: { clinic: { select: { name: true } } } } } });
    if (!r) return;
    await this.notifications.notify({ userIds: await petRecipients(this.prisma, r.petId), category: 'LABORATORY', title: `${r.pet.name}'s lab results are available`, body: `${r.order?.clinic.name ?? 'Your clinic'} has reviewed and shared the results. Values outside a reference range are not a diagnosis; your veterinarian’s comments explain what they mean.`, link: `/laboratory?pet=${r.petId}`, dedupeKey: `event:${e.id}` });
  }
}

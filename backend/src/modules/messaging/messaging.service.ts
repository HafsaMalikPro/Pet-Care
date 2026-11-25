import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { AppError, Errors } from '../../common/errors';
import { paginate, skipTake } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { TenantContext } from '../../infrastructure/database/tenant-context';
import { REDIS } from '../../infrastructure/redis/redis.module';
import { NotificationService } from '../notifications/notification.service';
import { REALTIME_CHANNEL } from '../notifications/realtime.gateway';
import { AccessService } from '../permissions/access.service';

const SENDER = { id: true, profile: { select: { firstName: true, lastName: true } } } as const;

/**
 * Owner ↔ clinic messaging (GAP: conversations/messages tables existed without a module).
 * Owners may only open conversations with verified clinics they already have a care relationship with,
 * which keeps the channel free of spam. Messages are plain text, rendered as text (no HTML).
 */
@Injectable()
export class MessagingService {
  constructor(private readonly tenant: TenantContext, private readonly prisma: PrismaService, private readonly access: AccessService, private readonly notifications: NotificationService, @Inject(REDIS) private readonly redis: Redis) {}

  private async relationship(ownerId: string, clinicId: string) {
    const pets = await this.access.accessiblePetIds(ownerId);
    const [appt, grant] = await Promise.all([
      this.prisma.appointment.findFirst({ where: { clinicId, status: { not: 'DRAFT' }, OR: [{ bookedById: ownerId }, { petId: { in: pets } }] }, select: { id: true } }),
      this.prisma.medicalRecordAccess.findFirst({ where: { clinicId, petId: { in: pets }, revokedAt: null }, select: { id: true } }),
    ]);
    return Boolean(appt || grant);
  }

  /** Clinics the owner can message. */
  async contactableClinics(user: AuthUser) {
    const pets = await this.access.accessiblePetIds(user.id);
    const [appts, grants] = await Promise.all([
      this.prisma.appointment.findMany({ where: { status: { not: 'DRAFT' }, OR: [{ bookedById: user.id }, { petId: { in: pets } }] }, select: { clinicId: true }, distinct: ['clinicId'] }),
      this.prisma.medicalRecordAccess.findMany({ where: { petId: { in: pets }, revokedAt: null }, select: { clinicId: true }, distinct: ['clinicId'] }),
    ]);
    const ids = [...new Set([...appts, ...grants].map((x) => x.clinicId))];
    return this.prisma.clinic.findMany({ where: { id: { in: ids }, verificationStatus: 'VERIFIED', closedAt: null }, select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' } });
  }

  private shape(c: Prisma.ConversationGetPayload<{ include: { clinic: { select: { id: true; name: true } }; pet: { select: { id: true; name: true } }; messages: { take: 1; orderBy: { createdAt: 'desc' }; select: { body: true; senderId: true; createdAt: true } }; members: { select: { userId: true; lastReadAt: true } } } }>, viewerId: string, ownerSide: boolean) {
    const last = c.messages[0];
    const myRead = c.members.find((m) => m.userId === viewerId)?.lastReadAt;
    const unread = ownerSide ? Boolean(last && last.senderId !== c.ownerId && (!myRead || myRead < last.createdAt)) : Boolean(last && last.senderId === c.ownerId);
    return { id: c.id, subject: c.subject, status: c.status, lastMessageAt: c.lastMessageAt, clinic: c.clinic, pet: c.pet, ownerId: c.ownerId, lastMessage: last ? { body: last.body.slice(0, 160), fromClinic: last.senderId !== c.ownerId, at: last.createdAt } : null, unread };
  }

  private include = { clinic: { select: { id: true, name: true } }, pet: { select: { id: true, name: true } }, messages: { take: 1, orderBy: { createdAt: 'desc' as const }, select: { body: true, senderId: true, createdAt: true } }, members: { select: { userId: true, lastReadAt: true } } };

  async ownerList(user: AuthUser) {
    const rows = await this.prisma.conversation.findMany({ where: { ownerId: user.id }, orderBy: { lastMessageAt: 'desc' }, take: 100, include: this.include });
    return rows.map((r) => this.shape(r, user.id, true));
  }

  async clinicList(ctx: ClinicContext, user: AuthUser, q: { status?: 'OPEN' | 'CLOSED'; page: number; pageSize: number }) {
    const where: Prisma.ConversationWhereInput = { clinicId: ctx.clinicId, status: q.status };
    const [rows, total] = await this.tenant.run(ctx.clinicId, async (db) => [await db.conversation.findMany({ where, orderBy: { lastMessageAt: 'desc' }, ...skipTake(q), include: { ...this.include, members: { select: { userId: true, lastReadAt: true } } } }), await db.conversation.count({ where })] as const);
    const owners = await this.prisma.userProfile.findMany({ where: { userId: { in: rows.map((r) => r.ownerId) } }, select: { userId: true, firstName: true, lastName: true } });
    return paginate(rows.map((r) => ({ ...this.shape(r, user.id, false), owner: owners.find((o) => o.userId === r.ownerId) ?? null })), total, q);
  }

  async start(user: AuthUser, dto: { clinicId: string; petId?: string; subject: string; body: string }) {
    const clinic = await this.prisma.clinic.findUnique({ where: { id: dto.clinicId }, select: { id: true, name: true, verificationStatus: true, closedAt: true } });
    if (!clinic || clinic.verificationStatus !== 'VERIFIED' || clinic.closedAt) throw Errors.notFound('Clinic');
    if (dto.petId) await this.access.assertPet(user, dto.petId, 'VIEW_PET_PROFILE');
    if (!(await this.relationship(user.id, dto.clinicId))) throw Errors.forbidden('You can message clinics after booking an appointment or sharing a pet’s records with them');
    const today = await this.prisma.conversation.count({ where: { ownerId: user.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    if (today >= 10) throw new AppError('RATE_LIMITED', 'You’ve started many conversations today. Please continue an existing one.', 429);
    const conv = await this.prisma.$transaction(async (tx) => {
      const c = await tx.conversation.create({ data: { clinicId: dto.clinicId, ownerId: user.id, petId: dto.petId, subject: dto.subject.trim(), members: { create: { userId: user.id, lastReadAt: new Date() } } } });
      await tx.message.create({ data: { conversationId: c.id, senderId: user.id, body: dto.body.trim() } });
      return c;
    });
    await this.publish(conv.id, dto.clinicId, user.id);
    return this.thread(conv.id);
  }

  private async thread(id: string) {
    const c = await this.prisma.conversation.findUniqueOrThrow({ where: { id }, include: { clinic: { select: { id: true, name: true } }, pet: { select: { id: true, name: true, species: { select: { name: true } } } }, messages: { orderBy: { createdAt: 'asc' }, take: 500, include: { sender: { select: SENDER } } } } });
    return { ...c, messages: c.messages.map((m) => ({ id: m.id, body: m.body, createdAt: m.createdAt, fromClinic: m.senderId !== c.ownerId, senderName: m.sender.profile ? `${m.sender.profile.firstName} ${m.sender.profile.lastName}` : null })) };
  }

  private async ownerConv(user: AuthUser, id: string) {
    const c = await this.prisma.conversation.findUnique({ where: { id } });
    if (!c || c.ownerId !== user.id) throw Errors.notFound('Conversation');
    return c;
  }

  private async clinicConv(ctx: ClinicContext, id: string) {
    const c = await this.prisma.conversation.findUnique({ where: { id } });
    if (!c || c.clinicId !== ctx.clinicId) throw Errors.notFound('Conversation');
    return c;
  }

  private markRead(conversationId: string, userId: string) {
    return this.prisma.conversationMember.upsert({ where: { conversationId_userId: { conversationId, userId } }, update: { lastReadAt: new Date() }, create: { conversationId, userId, lastReadAt: new Date() } });
  }

  async ownerThread(user: AuthUser, id: string) {
    await this.ownerConv(user, id);
    await this.markRead(id, user.id);
    return this.thread(id);
  }

  async clinicThread(ctx: ClinicContext, user: AuthUser, id: string) {
    await this.clinicConv(ctx, id);
    await this.markRead(id, user.id);
    return this.thread(id);
  }

  async ownerSend(user: AuthUser, id: string, body: string) {
    const c = await this.ownerConv(user, id);
    if (c.status === 'CLOSED') throw Errors.conflict('CONVERSATION_CLOSED', 'This conversation was closed by the clinic. Start a new one if you need help.');
    await this.write(c.id, user.id, body);
    await this.publish(c.id, c.clinicId, user.id);
    return this.thread(c.id);
  }

  async clinicSend(ctx: ClinicContext, user: AuthUser, id: string, body: string) {
    const c = await this.clinicConv(ctx, id);
    const msg = await this.write(c.id, user.id, body, c.status === 'CLOSED');
    await this.markRead(c.id, user.id);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: c.clinicId }, select: { name: true } });
    await this.notifications.notify({ userIds: [c.ownerId], category: 'SYSTEM', title: `New message from ${clinic.name}`, body: body.slice(0, 140), link: `/messages?c=${c.id}`, dedupeKey: `message:${msg.id}` });
    await this.publish(c.id, c.clinicId, c.ownerId);
    return this.thread(c.id);
  }

  private async write(conversationId: string, senderId: string, body: string, reopen = false) {
    const text = body.trim();
    if (!text) throw Errors.invalid('EMPTY_MESSAGE', 'Message cannot be empty');
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({ data: { conversationId, senderId, body: text } });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt, ...(reopen ? { status: 'OPEN' } : {}) } });
      return m;
    });
  }

  async setStatus(ctx: ClinicContext, id: string, status: 'OPEN' | 'CLOSED') {
    const c = await this.clinicConv(ctx, id);
    await this.prisma.conversation.update({ where: { id }, data: { status } });
    await this.publish(id, c.clinicId, c.ownerId);
    return { id, status };
  }

  async unreadCount(user: AuthUser) {
    return { unread: (await this.ownerList(user)).filter((c) => c.unread).length };
  }

  private async publish(conversationId: string, clinicId: string, userId: string) {
    const msg = { event: 'message', clinicId, userId, data: { conversationId } };
    await this.redis.publish(REALTIME_CHANNEL, JSON.stringify(msg)).catch(() => undefined);
  }
}

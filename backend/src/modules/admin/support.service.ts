import { Injectable } from '@nestjs/common';
import { Prisma, TicketPriority, TicketStatus } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate, skipTake } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { NotificationService } from '../notifications/notification.service';

export const SUPPORT_CATEGORIES = ['ACCOUNT', 'BILLING', 'APPOINTMENTS', 'MEDICAL_RECORDS', 'CLINIC', 'PRIVACY', 'BUG', 'OTHER'] as const;
const PROFILE = { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } as const;

/** Support tickets (GAP: workflow unspecified). Users open tickets; platform staff reply, assign and resolve. */
@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationService, private readonly audit: AuditService) {}

  async create(user: AuthUser, d: { subject: string; category: string; body: string }) {
    const recent = await this.prisma.supportTicket.count({ where: { requesterId: user.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    if (recent >= 10) throw new AppError('RATE_LIMITED', 'You’ve opened many tickets today. Please reply on an existing one.', 429);
    const t = await this.prisma.supportTicket.create({ data: { requesterId: user.id, subject: d.subject.trim(), category: d.category, messages: { create: { authorId: user.id, body: d.body.trim() } } } });
    return this.thread(t.id);
  }

  mine(user: AuthUser) {
    return this.prisma.supportTicket.findMany({ where: { requesterId: user.id }, orderBy: { updatedAt: 'desc' }, select: { id: true, subject: true, category: true, status: true, priority: true, createdAt: true, updatedAt: true } });
  }

  private async thread(id: string, staffView = false) {
    const t = await this.prisma.supportTicket.findUniqueOrThrow({ where: { id }, include: { requester: PROFILE, messages: { orderBy: { createdAt: 'asc' } } } });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(t.messages.map((m) => m.authorId))] } }, select: { id: true, profile: { select: { firstName: true } } } });
    return {
      ...t,
      requester: staffView ? t.requester : undefined,
      messages: t.messages.map((m) => ({ id: m.id, body: m.body, isStaff: m.isStaff, createdAt: m.createdAt, author: m.isStaff ? (staffView ? authors.find((a) => a.id === m.authorId)?.profile?.firstName ?? 'Staff' : 'PetCare support') : authors.find((a) => a.id === m.authorId)?.profile?.firstName ?? 'You' })),
    };
  }

  async get(user: AuthUser, id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t || t.requesterId !== user.id) throw Errors.notFound('Ticket');
    return this.thread(id);
  }

  async reply(user: AuthUser, id: string, body: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t || t.requesterId !== user.id) throw Errors.notFound('Ticket');
    if (t.status === 'CLOSED') throw Errors.conflict('TICKET_CLOSED', 'This ticket is closed. Please open a new one.');
    await this.prisma.$transaction([
      this.prisma.supportTicketMessage.create({ data: { ticketId: id, authorId: user.id, body: body.trim() } }),
      this.prisma.supportTicket.update({ where: { id }, data: { status: t.status === 'RESOLVED' ? 'OPEN' : t.status } }),
    ]);
    return this.thread(id);
  }

  async adminList(q: { status?: TicketStatus; priority?: TicketPriority; mine?: boolean; page: number; pageSize: number }, actor: AuthUser) {
    const where: Prisma.SupportTicketWhereInput = { status: q.status, priority: q.priority, assignedToId: q.mine ? actor.id : undefined };
    const [rows, total] = await Promise.all([this.prisma.supportTicket.findMany({ where, orderBy: [{ updatedAt: 'desc' }], ...skipTake(q), include: { requester: PROFILE, _count: { select: { messages: true } } } }), this.prisma.supportTicket.count({ where })]);
    return paginate(rows, total, q);
  }

  async adminGet(id: string) {
    if (!(await this.prisma.supportTicket.findUnique({ where: { id } }))) throw Errors.notFound('Ticket');
    return this.thread(id, true);
  }

  async adminReply(actor: AuthUser, id: string, body: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw Errors.notFound('Ticket');
    const m = await this.prisma.$transaction(async (tx) => {
      const msg = await tx.supportTicketMessage.create({ data: { ticketId: id, authorId: actor.id, body: body.trim(), isStaff: true } });
      await tx.supportTicket.update({ where: { id }, data: { status: t.status === 'OPEN' ? 'IN_PROGRESS' : t.status, assignedToId: t.assignedToId ?? actor.id } });
      return msg;
    });
    await this.notifications.notify({ userIds: [t.requesterId], category: 'ACCOUNT', title: `Support replied: ${t.subject}`, body: body.slice(0, 140), link: `/support?t=${id}`, dedupeKey: `support:${m.id}` });
    return this.thread(id, true);
  }

  async adminUpdate(actor: AuthUser, id: string, d: { status?: TicketStatus; priority?: TicketPriority; assignedToId?: string | null }, meta: RequestMeta) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw Errors.notFound('Ticket');
    await this.prisma.supportTicket.update({ where: { id }, data: d });
    await this.audit.log({ actorId: actor.id, action: 'support.ticket_update', entityType: 'support_ticket', entityId: id, before: { status: t.status, priority: t.priority, assignedToId: t.assignedToId }, after: d, meta });
    if (d.status === 'RESOLVED' && t.status !== 'RESOLVED') await this.notifications.notify({ userIds: [t.requesterId], category: 'ACCOUNT', title: `Ticket resolved: ${t.subject}`, body: 'Reply on the ticket if you still need help.', link: `/support?t=${id}`, dedupeKey: `support-resolved:${id}:${Date.now()}` });
    return this.thread(id, true);
  }
}

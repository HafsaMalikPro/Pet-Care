import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { NotificationCategory, NotificationChannel, Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { toMinutes, zonedDateParts, zonedWallTimeToUtc, addDaysIso } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { QUEUES } from '../../infrastructure/queues/queue-names';
import { REDIS } from '../../infrastructure/redis/redis.module';

export const NOTIFY_CHANNEL = 'pc:notify';

export interface NotifyInput {
  userIds: string[];
  category: NotificationCategory;
  title: string;
  body: string;
  link?: string;
  /** Base dedupe key; one notification per (key, user) ever (Part 16 deduplication). */
  dedupeKey: string;
  data?: Record<string, unknown>;
  /** Urgent messages (e.g. cancellations) bypass quiet hours. */
  urgent?: boolean;
}

/** Defaults when a user has not set a preference for a category. */
const DEFAULT_EMAIL: NotificationCategory[] = ['APPOINTMENT', 'VACCINATION', 'LABORATORY', 'PRESCRIPTION', 'FOLLOW_UP', 'CAREGIVER', 'ACCOUNT'];

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);
  constructor(private readonly prisma: PrismaService, private readonly queues: QueueService, @Inject(REDIS) private readonly redis: Redis) {}

  async notify(input: NotifyInput) {
    const userIds = [...new Set(input.userIds)].filter(Boolean);
    if (!userIds.length) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, status: 'ACTIVE' },
      select: { id: true, profile: { select: { timezone: true, quietHoursStart: true, quietHoursEnd: true, phone: true } }, notificationPrefs: { where: { category: input.category } }, pushSubscriptions: { select: { id: true } } },
    });
    const created = [];
    for (const u of users) {
      const dedupeKey = `${input.dedupeKey}:${u.id}`;
      const exists = await this.prisma.notification.findUnique({ where: { dedupeKey }, select: { id: true } });
      if (exists) continue;
      const pref = u.notificationPrefs[0];
      const channels: NotificationChannel[] = [];
      if (pref ? pref.inApp : true) channels.push('IN_APP');
      if (pref ? pref.email : DEFAULT_EMAIL.includes(input.category)) channels.push('EMAIL');
      if ((pref?.push ?? false) && u.pushSubscriptions.length) channels.push('PUSH');
      if ((pref?.sms ?? false) && u.profile?.phone) channels.push('SMS');
      // Every channel switched off for this category: nothing is created or sent (the user's choice is final).
      if (!channels.length) continue;
      const inAppVisible = channels.includes('IN_APP');
      const sendAt = input.urgent ? new Date() : this.afterQuietHours(new Date(), u.profile?.timezone ?? 'UTC', u.profile?.quietHoursStart, u.profile?.quietHoursEnd);
      try {
        const n = await this.prisma.notification.create({
          data: {
            userId: u.id, category: input.category, title: input.title, body: input.body, link: input.link, dedupeKey, inAppVisible,
            data: (input.data ?? {}) as Prisma.InputJsonValue,
            deliveries: {
              create: channels.map((channel) => ({
                channel,
                status: channel === 'IN_APP' ? 'SENT' : 'QUEUED',
                sentAt: channel === 'IN_APP' ? new Date() : null,
                scheduledFor: channel === 'IN_APP' ? new Date() : sendAt,
              })),
            },
          },
          include: { deliveries: true },
        });
        created.push(n);
        if (inAppVisible) await this.redis.publish(NOTIFY_CHANNEL, JSON.stringify({ userId: u.id, notification: { id: n.id, title: n.title, body: n.body, link: n.link, category: n.category, createdAt: n.createdAt } })).catch(() => undefined);
        for (const d of n.deliveries.filter((x) => x.channel !== 'IN_APP')) {
          const queue = d.channel === 'SMS' ? QUEUES.sms : QUEUES.email;
          if (process.env.QUEUE_INLINE === 'true') continue;
          await this.queues.add(queue, d.channel.toLowerCase(), { deliveryId: d.id }, { jobId: d.id, delay: Math.max(0, d.scheduledFor.getTime() - Date.now()) });
        }
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue; // concurrent duplicate
        throw e;
      }
    }
    return created;
  }

  /** If `at` falls inside the user's quiet hours, return the end of quiet hours; otherwise `at`. */
  afterQuietHours(at: Date, tz: string, start?: string | null, end?: string | null): Date {
    if (!start || !end) return at;
    const { dateIso, hhmm } = zonedDateParts(at, tz);
    const now = toMinutes(hhmm), s = toMinutes(start), e = toMinutes(end);
    const inQuiet = s < e ? now >= s && now < e : now >= s || now < e;
    if (!inQuiet) return at;
    const endDay = s < e || now < e ? dateIso : addDaysIso(dateIso, 1);
    return zonedWallTimeToUtc(endDay, end, tz);
  }
}

@Global()
@Module({ providers: [NotificationService], exports: [NotificationService] })
export class NotificationsCoreModule {}

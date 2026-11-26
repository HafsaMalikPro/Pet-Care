import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { NotificationCategory } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, Public } from '../../common/decorators';
import { verifyPushAck } from '../../common/utils/push-ack';
import { Errors } from '../../common/errors';
import { afterCursor, cursorPage, decodeCursor, nextCursorAfter, paginate, PaginationQueryDto, skipTake } from '../../common/pagination/pagination';
import { HHMM } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PushService } from '../../infrastructure/email/push.service';
import { SmsService } from '../../infrastructure/email/sms.service';
import { isAllowedPushEndpoint } from '../../common/utils/push-endpoint';

class PreferenceDto {
  @ApiProperty({ enum: NotificationCategory }) @IsEnum(NotificationCategory) category: NotificationCategory;
  @ApiProperty() @IsBoolean() inApp: boolean;
  @ApiProperty() @IsBoolean() email: boolean;
  @ApiProperty() @IsBoolean() push: boolean;
  @ApiProperty() @IsBoolean() sms: boolean;
  @ApiPropertyOptional({ description: 'Appointment reminder lead time in minutes' }) @IsOptional() @IsInt() @Min(15) @Max(10_080) leadTimeMinutes?: number | null;
}
class PreferencesDto {
  @ApiProperty({ type: [PreferenceDto] }) @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PreferenceDto) preferences: PreferenceDto[];
  @ApiPropertyOptional({ example: '22:00' }) @IsOptional() @Matches(HHMM) quietHoursStart?: string | null;
  @ApiPropertyOptional({ example: '07:00' }) @IsOptional() @Matches(HHMM) quietHoursEnd?: string | null;
}
class PushSubscriptionDto {
  @ApiProperty() @IsString() @MaxLength(1000) endpoint: string;
  @ApiProperty() @IsString() @MaxLength(200) p256dh: string;
  @ApiProperty() @IsString() @MaxLength(200) auth: string;
}
class PushAckDto {
  @ApiProperty() @IsUUID() deliveryId: string;
  @ApiProperty() @IsString() @MaxLength(100) token: string;
}
class ListQuery extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() unread?: string;
  @ApiPropertyOptional({ description: 'Keyset cursor from meta.nextCursor; when set, `page` is ignored and meta.total is -1' }) @IsOptional() @IsString() @MaxLength(200) cursor?: string;
}

@ApiTags('Notifications')
@Controller()
export class NotificationsController {
  constructor(private readonly prisma: PrismaService, private readonly push: PushService, private readonly sms: SmsService) {}

  @Get('notifications')
  async list(@CurrentUser() user: AuthUser, @Query() q: ListQuery) {
    const where = { userId: user.id, inAppVisible: true, ...(q.unread === 'true' ? { readAt: null } : {}) };
    const select = { id: true, category: true, title: true, body: true, link: true, readAt: true, createdAt: true, deliveries: { where: { channel: { not: 'IN_APP' as const } }, select: { channel: true, status: true, sentAt: true, deliveredAt: true } } };
    if (q.cursor) {
      const rows = await this.prisma.notification.findMany({ where: { AND: [where, afterCursor(decodeCursor(q.cursor))] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.pageSize + 1, select });
      return cursorPage(rows, q.pageSize);
    }
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...skipTake(q), select }),
      this.prisma.notification.count({ where }),
    ]);
    return paginate(rows, total, q, { nextCursor: nextCursorAfter(rows, total, q) });
  }

  @Get('notifications/unread-count')
  async unread(@CurrentUser() user: AuthUser) {
    return { unread: await this.prisma.notification.count({ where: { userId: user.id, readAt: null, inAppVisible: true } }) };
  }

  @Post('notifications/:id/read') @HttpCode(200)
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    if (!r.count && !(await this.prisma.notification.count({ where: { id, userId: user.id } }))) throw Errors.notFound('Notification');
    return { read: true };
  }

  @Post('notifications/read-all') @HttpCode(200)
  async readAll(@CurrentUser() user: AuthUser) {
    const r = await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null, inAppVisible: true }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  @Get('notification-preferences')
  async prefs(@CurrentUser() user: AuthUser) {
    const [rows, profile] = await Promise.all([
      this.prisma.notificationPreference.findMany({ where: { userId: user.id } }),
      this.prisma.userProfile.findUnique({ where: { userId: user.id }, select: { quietHoursStart: true, quietHoursEnd: true, phone: true, timezone: true } }),
    ]);
    const DEFAULT_EMAIL = ['APPOINTMENT', 'VACCINATION', 'LABORATORY', 'PRESCRIPTION', 'FOLLOW_UP', 'CAREGIVER', 'ACCOUNT'];
    const categories = Object.values(NotificationCategory).filter((c) => c !== 'SYSTEM');
    return {
      quietHoursStart: profile?.quietHoursStart ?? null,
      quietHoursEnd: profile?.quietHoursEnd ?? null,
      timezone: profile?.timezone,
      channels: { push: this.push.enabled, sms: this.sms.enabled && Boolean(profile?.phone) },
      preferences: categories.map((category) => {
        const p = rows.find((r) => r.category === category);
        return { category, inApp: p?.inApp ?? true, email: p?.email ?? DEFAULT_EMAIL.includes(category), push: p?.push ?? false, sms: p?.sms ?? false, leadTimeMinutes: p?.leadTimeMinutes ?? null };
      }),
    };
  }

  @Put('notification-preferences')
  async updatePrefs(@CurrentUser() user: AuthUser, @Body() dto: PreferencesDto) {
    if ((dto.quietHoursStart && !dto.quietHoursEnd) || (!dto.quietHoursStart && dto.quietHoursEnd)) throw Errors.invalid('QUIET_HOURS_INCOMPLETE', 'Set both a start and an end for quiet hours');
    await this.prisma.$transaction([
      ...dto.preferences.map((p) =>
        this.prisma.notificationPreference.upsert({
          where: { userId_category: { userId: user.id, category: p.category } },
          update: { inApp: p.inApp, email: p.email, push: p.push, sms: p.sms, leadTimeMinutes: p.leadTimeMinutes ?? null },
          create: { userId: user.id, category: p.category, inApp: p.inApp, email: p.email, push: p.push, sms: p.sms, leadTimeMinutes: p.leadTimeMinutes ?? null },
        }),
      ),
      this.prisma.userProfile.update({ where: { userId: user.id }, data: { quietHoursStart: dto.quietHoursStart ?? null, quietHoursEnd: dto.quietHoursEnd ?? null } }),
    ]);
    return this.prefs(user);
  }

  /**
   * Public: a service worker confirms it displayed a push notification. The token binds the delivery id and only the
   * server can mint it. Moves ACCEPTED → DELIVERED (push only), and counts as "Delivered" for a message notification.
   * Always 202, so the endpoint reveals nothing about ids or tokens.
   */
  @Public() @Throttle({ default: { limit: 120, ttl: 60_000 } }) @Post('push/ack') @HttpCode(202)
  async pushAck(@Body() d: PushAckDto) {
    if (!verifyPushAck(d.deliveryId, d.token)) return { accepted: true };
    const delivery = await this.prisma.notificationDelivery.findUnique({ where: { id: d.deliveryId }, include: { notification: { select: { userId: true, data: true } } } });
    if (!delivery || delivery.channel !== 'PUSH' || !['ACCEPTED', 'DELIVERED'].includes(delivery.status)) return { accepted: true };
    if (delivery.status === 'ACCEPTED') await this.prisma.notificationDelivery.updateMany({ where: { id: delivery.id, status: 'ACCEPTED' }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
    // A message notification reached the recipient's device: that message is now "Delivered" for its sender.
    const data = (delivery.notification.data ?? {}) as { conversationId?: string; messageId?: string };
    if (data.conversationId && data.messageId) {
      const msg = await this.prisma.message.findFirst({ where: { id: data.messageId, conversationId: data.conversationId }, select: { createdAt: true } });
      if (msg) {
        const userId = delivery.notification.userId;
        await this.prisma.$executeRaw`
          INSERT INTO conversation_members (id, "conversationId", "userId", "lastDeliveredAt", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${data.conversationId}::uuid, ${userId}::uuid, ${msg.createdAt}, now(), now())
          ON CONFLICT ("conversationId", "userId") DO UPDATE SET "lastDeliveredAt" = GREATEST(conversation_members."lastDeliveredAt", EXCLUDED."lastDeliveredAt"), "updatedAt" = now()`;
      }
    }
    return { accepted: true };
  }

  @Get('push/public-key')
  publicKey() {
    return { enabled: this.push.enabled, publicKey: process.env.VAPID_PUBLIC_KEY ?? null };
  }

  @Post('push-subscriptions')
  async subscribe(@CurrentUser() user: AuthUser, @Body() dto: PushSubscriptionDto) {
    if (!isAllowedPushEndpoint(dto.endpoint)) throw Errors.invalid('INVALID_PUSH_ENDPOINT', 'This push endpoint is not from a supported browser push service');
    // Re-registering a known endpoint moves it to the signed-in user (one browser shared by two accounts). The endpoint
    // URL is an unguessable capability held only by that browser, which is the proof of possession.
    await this.prisma.pushSubscription.upsert({ where: { endpoint: dto.endpoint }, update: { userId: user.id, p256dh: dto.p256dh, auth: dto.auth }, create: { ...dto, userId: user.id } });
    return { subscribed: true };
  }

  @Delete('push-subscriptions')
  async unsubscribe(@CurrentUser() user: AuthUser, @Query('endpoint') endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId: user.id, endpoint } });
    return { unsubscribed: true };
  }
}

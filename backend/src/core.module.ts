import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { configLoaders } from './config';
import { validateEnv } from './config/env.validation';
import { DatabaseModule } from './infrastructure/database/database.module';
import { IdempotencyModule } from './infrastructure/database/idempotency.service';
import { MailerModule } from './infrastructure/email/mailer.service';
import { GeocodingModule } from './infrastructure/maps/geocoding.service';
import { MessagingModule } from './infrastructure/email/messaging.module';
import { AuditModule } from './infrastructure/monitoring/audit.service';
import { QueuesModule } from './infrastructure/queues/queues.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { StorageModule } from './infrastructure/storage/storage.module';
import { NotificationsCoreModule } from './modules/notifications/notification.service';
import { PermissionsModule } from './modules/permissions/permissions.module';
import { RemindersModule } from './modules/reminders/reminder.service';
import { EntitlementsModule } from './modules/subscriptions/entitlements.service';

/** Infrastructure shared by the API process and the worker process. */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: configLoaders, validate: validateEnv, envFilePath: process.env.NODE_ENV === 'test' ? ['.env.test', '.env'] : ['.env'] }),
    DatabaseModule,
    IdempotencyModule,
    RedisModule,
    QueuesModule,
    StorageModule,
    MessagingModule,
    GeocodingModule,
    MailerModule,
    AuditModule,
    PermissionsModule,
    RemindersModule,
    EntitlementsModule,
    NotificationsCoreModule,
  ],
  exports: [ConfigModule],
})
export class CoreModule {}

import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { NotificationsController } from './notifications.controller';
import { RealtimeGateway } from './realtime.gateway';

@Module({ imports: [JwtModule.register({})], controllers: [NotificationsController], providers: [RealtimeGateway] })
export class NotificationsModule {}

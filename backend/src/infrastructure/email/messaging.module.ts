import { Global, Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { PushService } from './push.service';
import { SmsService } from './sms.service';

@Global()
@Module({ providers: [EmailService, SmsService, PushService], exports: [EmailService, SmsService, PushService] })
export class MessagingModule {}

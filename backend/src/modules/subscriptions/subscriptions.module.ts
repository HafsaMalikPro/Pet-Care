import { Controller, Get, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser } from '../../common/decorators';
import { SubscriptionsService } from './subscriptions.service';

/** Read-only view of an account's limits and usage. No purchasing (payments are out of scope). */
@ApiTags('Access tiers')
@Controller()
class SubscriptionsController {
  constructor(private readonly svc: SubscriptionsService) {}
  @Get('subscriptions/me') mine(@CurrentUser() u: AuthUser) { return this.svc.mine(u); }
  @Get('clinic/subscription') @ClinicPermissions('clinic:settings.manage') clinic(@Clinic() c: ClinicContext) { return this.svc.clinic(c); }
}

@Module({ controllers: [SubscriptionsController], providers: [SubscriptionsService], exports: [SubscriptionsService] })
export class SubscriptionsModule {}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PreventiveDoseDto, PreventivePlanDto, UpdatePreventivePlanDto } from './preventive.dto';
import { PreventiveService } from './preventive.service';

const UUID = new ParseUUIDPipe();

@ApiTags('Preventive care')
@Controller()
export class PreventiveController {
  constructor(private readonly svc: PreventiveService) {}

  @Get('pets/:petId/preventive-care') @ApiOperation({ summary: 'Preventive care plans (deworming, flea & tick, heartworm) with status and recent doses' })
  list(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.list(u, p); }

  @Post('pets/:petId/preventive-care') @ApiOperation({ summary: 'Add a preventive care plan; optionally record the last dose given' })
  create(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: PreventivePlanDto, @ReqMeta() m: RequestMeta) { return this.svc.create(u, p, d, m); }

  @Patch('preventive-care/:planId') @ApiOperation({ summary: 'Change product, interval, due date or end date, or stop/restart the plan (history is kept)' })
  update(@CurrentUser() u: AuthUser, @Param('planId', UUID) id: string, @Body() d: UpdatePreventivePlanDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, id, d, m); }

  @Post('preventive-care/:planId/doses') @ApiOperation({ summary: 'Record a dose given; refuses a likely duplicate unless confirmDuplicate is set' })
  dose(@CurrentUser() u: AuthUser, @Param('planId', UUID) id: string, @Body() d: PreventiveDoseDto, @ReqMeta() m: RequestMeta) { return this.svc.recordDose(u, id, d, m); }

  @Delete('preventive-doses/:doseId') @ApiOperation({ summary: 'Remove a dose recorded by mistake (audited); the due date is recalculated' })
  removeDose(@CurrentUser() u: AuthUser, @Param('doseId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.removeDose(u, id, m); }
}

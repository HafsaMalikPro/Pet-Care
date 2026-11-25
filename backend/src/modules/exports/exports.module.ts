import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { ExportsService } from './exports.service';

class FormatDto { @ApiProperty({ enum: ['PDF', 'JSON'] }) @IsIn(['PDF', 'JSON']) format: 'PDF' | 'JSON'; }
const UUID = new ParseUUIDPipe();

@ApiTags('Medical passport & exports')
@Controller()
class ExportsController {
  constructor(private readonly svc: ExportsService) {}
  @Get('pets/:petId/medical-passport') @ApiOperation({ summary: 'Complete portable medical history of a pet' }) passport(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.passportFor(u, p); }
  @Post('pets/:petId/medical-passport/export') @ApiOperation({ summary: 'Generate a downloadable passport (PDF or JSON). Always available, on every plan.' }) exportPassport(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: FormatDto, @ReqMeta() m: RequestMeta) { return this.svc.requestPassport(u, p, d.format, m); }
  @Post('account/export') @ApiOperation({ summary: 'Export all personal data (JSON)' }) account(@CurrentUser() u: AuthUser, @ReqMeta() m: RequestMeta) { return this.svc.requestAccountExport(u, m); }
  @Get('exports') list(@CurrentUser() u: AuthUser) { return this.svc.list(u); }
  @Get('exports/:id/download') download(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.download(u, id); }
}

@Module({ controllers: [ExportsController], providers: [ExportsService], exports: [ExportsService] })
export class ExportsModule {}

import { Body, Controller, Get, Headers, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, Public, ReqMeta, RequestMeta } from '../../common/decorators';
import { ExportsService } from './exports.service';
import { ShareLinksService } from './share-links.service';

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

class ShareLinkDto {
  @ApiPropertyOptional({ description: 'Who it is for, shown in your list (e.g. "Dr Smith, Riverside Vets")' }) @IsOptional() @IsString() @MaxLength(120) label?: string;
  @ApiPropertyOptional({ minimum: 1, maximum: 30, default: 7 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) expiresInDays?: number;
  @ApiPropertyOptional({ description: 'Also show your name, email, phone and emergency contacts', default: false }) @IsOptional() @IsBoolean() includeOwnerContact?: boolean;
  @ApiPropertyOptional({ description: 'Medical summary only: let the vet open the pet’s documents and images through short-lived links', default: false }) @IsOptional() @IsBoolean() includeDocuments?: boolean;
  @ApiPropertyOptional({ enum: ['SUMMARY', 'VACCINATIONS'], default: 'SUMMARY', description: 'SUMMARY: medical summary for a vet; VACCINATIONS: vaccination proof only (boarding, groomers, daycare)' }) @IsOptional() @IsIn(['SUMMARY', 'VACCINATIONS']) scope?: 'SUMMARY' | 'VACCINATIONS';
}

@ApiTags('Medical passport & exports')
@Controller()
class ShareLinksController {
  constructor(private readonly svc: ShareLinksService) {}
  @Post('pets/:petId/share-links') @ApiOperation({ summary: 'Create an expiring read-only link to the pet’s medical summary for a vet outside PetCare. The token is returned once.' })
  create(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: ShareLinkDto, @ReqMeta() m: RequestMeta) { return this.svc.create(u, p, d, m); }
  @Get('pets/:petId/share-links') @ApiOperation({ summary: 'Share links for a pet with status and recent views (owners only)' })
  list(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.list(u, p); }
  @Post('share-links/:linkId/revoke') @ApiOperation({ summary: 'Revoke a share link immediately' })
  revoke(@CurrentUser() u: AuthUser, @Param('linkId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.revoke(u, id, m); }
  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Get('shared/:token') @ApiOperation({ summary: 'Public: the medical summary behind a share link (404 when unknown, expired or revoked)' })
  view(@Param('token') token: string, @Headers('user-agent') ua?: string) { return this.svc.view(token, ua); }
  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Get('shared/:token/documents/:documentId') @ApiOperation({ summary: 'Public: a short-lived signed URL for one document of a share link that allows documents (404 otherwise)' })
  document(@Param('token') token: string, @Param('documentId', UUID) id: string, @Headers('user-agent') ua?: string) { return this.svc.documentUrl(token, id, ua); }
}

@Module({ controllers: [ExportsController, ShareLinksController], providers: [ExportsService, ShareLinksService], exports: [ExportsService] })
export class ExportsModule {}

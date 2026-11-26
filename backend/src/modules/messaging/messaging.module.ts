import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { ATTACHMENT_MAX_BYTES, ATTACHMENTS_PER_MESSAGE, MessageAttachmentsService } from './message-attachments.service';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { MessagingService } from './messaging.service';

class StartConversationDto {
  @ApiProperty() @IsUUID() clinicId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiProperty() @IsString() @Length(2, 140) subject: string;
  @ApiProperty() @IsString() @Length(1, 5000) body: string;
}
class AttachmentInitDto {
  @ApiProperty() @IsString() @Length(1, 200) fileName: string;
  @ApiProperty({ enum: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic'] }) @IsString() mimeType: string;
  @ApiProperty({ maximum: ATTACHMENT_MAX_BYTES }) @Type(() => Number) @IsInt() @Min(1) @Max(ATTACHMENT_MAX_BYTES) sizeBytes: number;
  @ApiProperty({ description: 'SHA-256 of the file, hex' }) @IsString() @Matches(/^[a-fA-F0-9]{64}$/) checksumSha256: string;
}
class BodyDto {
  @ApiProperty({ description: 'May be empty when attachments are sent' }) @IsString() @Length(0, 5000) body: string;
  @ApiPropertyOptional({ type: [String], description: `Verified attachments (up to ${ATTACHMENTS_PER_MESSAGE}) uploaded by the sender to this conversation` }) @IsOptional() @IsArray() @ArrayMaxSize(ATTACHMENTS_PER_MESSAGE) @IsUUID('4', { each: true }) attachmentIds?: string[];
  @ApiPropertyOptional({ description: 'Client-generated UUID for this send. Retrying with the same id returns the stored message instead of creating a duplicate.' }) @IsOptional() @IsUUID() clientMessageId?: string;
}
class ConversationStatusDto { @ApiProperty({ enum: ['OPEN', 'CLOSED'] }) @IsIn(['OPEN', 'CLOSED']) status: 'OPEN' | 'CLOSED'; }
class ClinicQuery extends PaginationQueryDto { @ApiPropertyOptional({ enum: ['OPEN', 'CLOSED'] }) @IsOptional() @IsIn(['OPEN', 'CLOSED']) status?: 'OPEN' | 'CLOSED'; }
const UUID = new ParseUUIDPipe();

@ApiTags('Messaging')
@Controller()
class MessagingController {
  constructor(private readonly svc: MessagingService) {}
  @Get('conversations') list(@CurrentUser() u: AuthUser) { return this.svc.ownerList(u); }
  @Get('conversations/unread') unread(@CurrentUser() u: AuthUser) { return this.svc.unreadCount(u); }
  @Get('conversations/clinics') clinics(@CurrentUser() u: AuthUser) { return this.svc.contactableClinics(u); }
  @Post('conversations') start(@CurrentUser() u: AuthUser, @Body() d: StartConversationDto) { return this.svc.start(u, d); }
  @Get('conversations/:id') thread(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.ownerThread(u, id); }
  @Post('conversations/:id/messages') send(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: BodyDto) { return this.svc.ownerSend(u, id, d.body, d.clientMessageId, d.attachmentIds); }

  @Get('clinic/conversations') @ClinicPermissions('clinic:messages.manage') clinicList(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Query() q: ClinicQuery) { return this.svc.clinicList(c, u, q); }
  @Get('clinic/conversations/:id') @ClinicPermissions('clinic:messages.manage') clinicThread(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string) { return this.svc.clinicThread(c, u, id); }
  @Post('clinic/conversations/:id/messages') @ClinicPermissions('clinic:messages.manage') clinicSend(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: BodyDto) { return this.svc.clinicSend(c, u, id, d.body, d.clientMessageId, d.attachmentIds); }
  @Post('clinic/conversations/:id/status') @HttpCode(200) @ClinicPermissions('clinic:messages.manage') status(@Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: ConversationStatusDto) { return this.svc.setStatus(c, id, d.status); }
}

@ApiTags('Messaging')
@Controller()
class MessageAttachmentsController {
  constructor(private readonly svc: MessageAttachmentsService) {}
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('conversations/:id/attachments') ownerInit(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: AttachmentInitDto) { return this.svc.init({ kind: 'owner', user: u }, id, d); }
  @Post('conversations/:id/attachments/:attachmentId/complete') @HttpCode(200) ownerComplete(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Param('attachmentId', UUID) a: string) { return this.svc.complete({ kind: 'owner', user: u }, id, a); }
  @Get('conversations/:id/attachments/:attachmentId/download') ownerDownload(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Param('attachmentId', UUID) a: string, @ReqMeta() m: RequestMeta) { return this.svc.download({ kind: 'owner', user: u }, id, a, m); }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('clinic/conversations/:id/attachments') @ClinicPermissions('clinic:messages.manage') clinicInit(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: AttachmentInitDto) { return this.svc.init({ kind: 'clinic', user: u, ctx: c }, id, d); }
  @Post('clinic/conversations/:id/attachments/:attachmentId/complete') @HttpCode(200) @ClinicPermissions('clinic:messages.manage') clinicComplete(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Param('attachmentId', UUID) a: string) { return this.svc.complete({ kind: 'clinic', user: u, ctx: c }, id, a); }
  @Get('clinic/conversations/:id/attachments/:attachmentId/download') @ClinicPermissions('clinic:messages.manage') clinicDownload(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Param('attachmentId', UUID) a: string, @ReqMeta() m: RequestMeta) { return this.svc.download({ kind: 'clinic', user: u, ctx: c }, id, a, m); }
}

@Module({ controllers: [MessagingController, MessageAttachmentsController], providers: [MessagingService, MessageAttachmentsService], exports: [MessageAttachmentsService] })
export class MessagingModule {}

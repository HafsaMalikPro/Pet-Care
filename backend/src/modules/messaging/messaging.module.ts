import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { MessagingService } from './messaging.service';

class StartConversationDto {
  @ApiProperty() @IsUUID() clinicId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiProperty() @IsString() @Length(2, 140) subject: string;
  @ApiProperty() @IsString() @Length(1, 5000) body: string;
}
class BodyDto {
  @ApiProperty() @IsString() @Length(1, 5000) body: string;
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
  @Post('conversations/:id/messages') send(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: BodyDto) { return this.svc.ownerSend(u, id, d.body, d.clientMessageId); }

  @Get('clinic/conversations') @ClinicPermissions('clinic:messages.manage') clinicList(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Query() q: ClinicQuery) { return this.svc.clinicList(c, u, q); }
  @Get('clinic/conversations/:id') @ClinicPermissions('clinic:messages.manage') clinicThread(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string) { return this.svc.clinicThread(c, u, id); }
  @Post('clinic/conversations/:id/messages') @ClinicPermissions('clinic:messages.manage') clinicSend(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: BodyDto) { return this.svc.clinicSend(c, u, id, d.body, d.clientMessageId); }
  @Post('clinic/conversations/:id/status') @HttpCode(200) @ClinicPermissions('clinic:messages.manage') status(@Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: ConversationStatusDto) { return this.svc.setStatus(c, id, d.status); }
}

@Module({ controllers: [MessagingController], providers: [MessagingService] })
export class MessagingModule {}

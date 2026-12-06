import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CareTaskType, RoleCode } from '@prisma/client';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, Public, ReqMeta, RequestMeta, SensitiveThrottle } from '../../common/decorators';
import { PET_PERMISSIONS } from '../../common/authz/permissions';
import { HouseholdsService } from './households.service';
import { PetTransfersService } from './pet-transfers.service';

class HouseholdNameDto { @ApiProperty() @IsString() @Length(1, 80) name: string; }
class InviteDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() email: string;
  @ApiProperty({ enum: ['PET_OWNER', 'HOUSEHOLD_MEMBER', 'CAREGIVER', 'GROOMER', 'PET_SITTER'] }) @IsIn(['PET_OWNER', 'HOUSEHOLD_MEMBER', 'CAREGIVER', 'GROOMER', 'PET_SITTER']) role: RoleCode;
  @ApiProperty() @IsArray() @ArrayMaxSize(50) @IsUUID('4', { each: true }) petIds: string[];
  @ApiPropertyOptional({ enum: PET_PERMISSIONS, isArray: true }) @IsOptional() @IsArray() @IsIn([...PET_PERMISSIONS], { each: true }) permissions?: string[];
  @ApiPropertyOptional({ description: 'Time-limited access (e.g. a pet sitter for a holiday)' }) @IsOptional() @IsDateString() accessExpiresAt?: string;
}
class InvitationTokenDto { @ApiProperty() @IsString() @Length(10, 200) token: string; }
class GrantDto {
  @ApiProperty({ enum: PET_PERMISSIONS, isArray: true, description: 'Empty revokes access' }) @IsArray() @IsIn([...PET_PERMISSIONS], { each: true }) permissions: string[];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() expiresAt?: string | null;
}
class AssignDto {
  @ApiProperty() @IsUUID() userId: string;
  @ApiProperty({ enum: CareTaskType }) @IsEnum(CareTaskType) taskType: CareTaskType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) schedule?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
class TransferDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() email: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) message?: string;
  @ApiPropertyOptional({ description: 'Keep the clinics that currently have consent able to see the history' }) @IsOptional() @IsBoolean() keepClinicAccess?: boolean;
}
class TransferRefDto { @ApiPropertyOptional() @IsOptional() @IsString() @Length(10, 200) token?: string; }
const UUID = new ParseUUIDPipe();

@ApiTags('Households & caregivers')
@Controller()
class HouseholdsController {
  constructor(private readonly svc: HouseholdsService) {}
  @Get('households') mine(@CurrentUser() u: AuthUser) { return this.svc.mine(u); }
  @Post('households') create(@CurrentUser() u: AuthUser, @Body() d: HouseholdNameDto) { return this.svc.create(u, d.name); }
  @Patch('households/:id') rename(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: HouseholdNameDto) { return this.svc.rename(u, id, d.name); }
  @SensitiveThrottle() @Post('households/:id/invitations') invite(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: InviteDto, @ReqMeta() m: RequestMeta) { return this.svc.invite(u, id, d, m); }
  @Delete('household-invitations/:id') revokeInvite(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.declineOrRevoke(u, id); }
  @Public() @Get('invitations/preview') preview(@Query('token') token: string) { return this.svc.preview(token ?? ''); }
  @Post('invitations/accept') @HttpCode(200) accept(@CurrentUser() u: AuthUser, @Body() d: InvitationTokenDto, @ReqMeta() m: RequestMeta) { return this.svc.accept(u, d.token, m); }
  @Delete('households/:id/members/:userId') remove(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Param('userId', UUID) userId: string, @ReqMeta() m: RequestMeta) { return this.svc.removeMember(u, id, userId, m); }
  @Put('pets/:petId/access/:userId') grant(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Param('userId', UUID) userId: string, @Body() d: GrantDto, @ReqMeta() m: RequestMeta) { return this.svc.setGrant(u, p, userId, d, m); }
  @Get('pets/:petId/care-assignments') assignments(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.assignments(u, p); }
  @Post('pets/:petId/care-assignments') assign(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: AssignDto) { return this.svc.assign(u, p, d); }
  @Delete('care-assignments/:id') unassign(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.unassign(u, id); }
  @Get('households/:id/care-calendar') calendar(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Query('days') days?: string) { return this.svc.calendar(u, id, Math.min(31, Math.max(1, Number(days) || 7))); }
  @Get('households/:id/activity') activity(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string) { return this.svc.activity(u, id); }
}

@ApiTags('Pet ownership transfer')
@Controller()
class PetTransfersController {
  constructor(private readonly svc: PetTransfersService) {}
  @SensitiveThrottle() @Post('pets/:petId/transfers') start(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: TransferDto, @ReqMeta() m: RequestMeta) { return this.svc.start(u, p, d, m); }
  @Get('pets/:petId/transfers') forPet(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.forPet(u, p); }
  @Get('pet-transfers/incoming') incoming(@CurrentUser() u: AuthUser) { return this.svc.incoming(u); }
  @Public() @Get('pet-transfers/preview') preview(@Query('token') token: string) { return this.svc.preview(token ?? ''); }
  @Post('pet-transfers/accept') @HttpCode(200) acceptByToken(@CurrentUser() u: AuthUser, @Body() d: TransferRefDto, @ReqMeta() m: RequestMeta) { return this.svc.accept(u, { token: d.token ?? '' }, m); }
  @Post('pet-transfers/decline') @HttpCode(200) declineByToken(@CurrentUser() u: AuthUser, @Body() d: TransferRefDto, @ReqMeta() m: RequestMeta) { return this.svc.decline(u, { token: d.token ?? '' }, m); }
  @Post('pet-transfers/:id/accept') @HttpCode(200) accept(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.accept(u, { id }, m); }
  @Post('pet-transfers/:id/decline') @HttpCode(200) decline(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.decline(u, { id }, m); }
  @Delete('pet-transfers/:id') cancel(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.cancel(u, id, m); }
}

@Module({ controllers: [HouseholdsController, PetTransfersController], providers: [HouseholdsService, PetTransfersService] })
export class HouseholdsModule {}

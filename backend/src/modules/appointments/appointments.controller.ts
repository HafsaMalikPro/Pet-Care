import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { AppointmentStatus } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateIf } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta, RequireVerifiedEmail } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { AppointmentsService, TRANSITIONS } from './appointments.service';

class BookDto {
  @ApiProperty() @IsUUID() petId: string;
  @ApiProperty() @IsUUID() clinicId: string;
  @ApiProperty() @IsUUID() branchId: string;
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiPropertyOptional({ description: 'Omit for “any available doctor”' }) @IsOptional() @IsUUID() doctorId?: string;
  @ApiProperty() @IsDateString() startAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) ownerNotes?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('4', { each: true }) documentIds?: string[];
  @ApiPropertyOptional({ description: 'Share the full medical history with this clinic' }) @IsOptional() @IsBoolean() shareFullHistory?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() holdId?: string;
}
class ClinicBookDto {
  @ApiProperty() @IsUUID() petId: string;
  @ApiProperty() @IsUUID() branchId: string;
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiProperty() @IsUUID() doctorId: string;
  @ApiProperty() @IsDateString() startAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}
class RescheduleDto {
  @ApiProperty() @IsDateString() startAt: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class RequestRescheduleDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() proposedStartAt?: string;
}
class OwnerUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) ownerNotes?: string;
}
class NoteDto {
  @ApiProperty() @IsString() @Length(1, 4000) content: string;
}
class VideoDto {
  @ApiProperty({ nullable: true }) @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(500) videoUrl: string | null;
}
class OwnerListDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['upcoming', 'past'] }) @IsOptional() @IsIn(['upcoming', 'past']) scope?: 'upcoming' | 'past';
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiPropertyOptional({ enum: AppointmentStatus }) @IsOptional() @IsEnum(AppointmentStatus) status?: AppointmentStatus;
}
class ClinicListDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ enum: AppointmentStatus }) @IsOptional() @IsEnum(AppointmentStatus) status?: AppointmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
}

const UUID = new ParseUUIDPipe();
const CLINIC_ACTIONS = { confirm: 'confirm', 'check-in': 'checkIn', start: 'start', complete: 'complete', 'no-show': 'noShow', cancel: 'cancelByClinic', 'request-reschedule': 'requestReschedule' } as const;

@ApiTags('Appointments')
@Controller()
export class AppointmentsController {
  constructor(private readonly svc: AppointmentsService) {}

  // ── Owner ──
  @Post('appointments/hold') @RequireVerifiedEmail()
  @ApiOperation({ summary: 'Temporarily reserve a slot while completing the booking (auto-expires)' })
  hold(@CurrentUser() u: AuthUser, @Body() d: BookDto) { return this.svc.hold(u, d); }

  @Post('appointments') @RequireVerifiedEmail()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Book an appointment (transactional, idempotent, conflict-safe)' })
  book(@CurrentUser() u: AuthUser, @Body() d: BookDto, @Headers('idempotency-key') key: string | undefined, @ReqMeta() m: RequestMeta) { return this.svc.book(u, d, key, m); }

  @Get('appointments') list(@CurrentUser() u: AuthUser, @Query() q: OwnerListDto) { return this.svc.listForOwner(u, q); }
  @Get('appointments/:appointmentId') get(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string) { return this.svc.detailForOwner(u, id); }
  @Patch('appointments/:appointmentId') update(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string, @Body() d: OwnerUpdateDto) { return this.svc.updateOwnerNotes(u, id, d); }
  @Post('appointments/:appointmentId/cancel') @HttpCode(200) cancel(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string, @Body() d: ReasonDto, @ReqMeta() m: RequestMeta) { return this.svc.cancelByOwner(u, id, d.reason, m); }
  @Post('appointments/:appointmentId/reschedule') @HttpCode(200) reschedule(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string, @Body() d: RescheduleDto, @ReqMeta() m: RequestMeta) { return this.svc.rescheduleByOwner(u, id, d, m); }
  @Post('appointments/:appointmentId/accept-proposal') @HttpCode(200) accept(@CurrentUser() u: AuthUser, @Param('appointmentId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.acceptProposal(u, id, m); }

  // Spec-listed staff endpoints (Part 25) operate in clinic context.
  @Post('appointments/:appointmentId/check-in') @HttpCode(200) @ClinicPermissions('clinic:appointments.manage')
  checkIn(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.transitionByClinic(u, c, id, 'checkIn', {}, m); }
  @Post('appointments/:appointmentId/complete') @HttpCode(200) @ClinicPermissions('clinic:appointments.manage')
  complete(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.transitionByClinic(u, c, id, 'complete', {}, m); }

  // ── Clinic ──
  @Get('clinic/appointments') @ClinicPermissions('clinic:appointments.view')
  clinicList(@Clinic() c: ClinicContext, @Query() q: ClinicListDto) { return this.svc.listForClinic(c, q); }
  @Get('clinic/calendar') @ClinicPermissions('clinic:appointments.view')
  calendar(@Clinic() c: ClinicContext, @Query('from') from: string, @Query('to') to: string) {
    if (!from || !to || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw Errors.invalid('INVALID_RANGE', 'from and to are required ISO dates');
    return this.svc.calendar(c, new Date(from), new Date(to));
  }
  @Post('clinic/appointments') @ClinicPermissions('clinic:appointments.manage')
  clinicCreate(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: ClinicBookDto, @ReqMeta() m: RequestMeta) { return this.svc.createForClinic(u, c, d, m); }
  @Get('clinic/appointments/:appointmentId') @ClinicPermissions('clinic:appointments.view')
  clinicGet(@Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string) { return this.svc.detailForClinic(c, id); }
  @Post('clinic/appointments/:appointmentId/reschedule') @HttpCode(200) @ClinicPermissions('clinic:appointments.manage')
  clinicReschedule(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @Body() d: RescheduleDto, @ReqMeta() m: RequestMeta) { return this.svc.rescheduleByClinic(u, c, id, d, m); }
  @Post('clinic/appointments/:appointmentId/notes') @ClinicPermissions('clinic:appointments.manage', 'clinic:clinical.write')
  note(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @Body() d: NoteDto) { return this.svc.addNote(u, c, id, d.content); }
  @Patch('clinic/appointments/:appointmentId/video') @ClinicPermissions('clinic:appointments.manage')
  video(@Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @Body() d: VideoDto) { return this.svc.setVideoUrl(c, id, d.videoUrl); }
  @Post('clinic/appointments/:appointmentId/:action') @HttpCode(200) @ClinicPermissions('clinic:appointments.manage')
  clinicAction(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string, @Param('action') action: string, @Body() d: RequestRescheduleDto, @ReqMeta() m: RequestMeta) {
    const t = CLINIC_ACTIONS[action as keyof typeof CLINIC_ACTIONS] as keyof typeof TRANSITIONS | undefined;
    if (!t) throw Errors.notFound('Action');
    return this.svc.transitionByClinic(u, c, id, t, d, m);
  }
}

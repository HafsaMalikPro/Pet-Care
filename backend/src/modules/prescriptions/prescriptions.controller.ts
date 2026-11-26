import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { DoseStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { HHMM, isValidTimeZone } from '../../common/utils/time';
import { PrescriptionsService } from './prescriptions.service';

class PrescriptionItemDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() medicationId?: string;
  @ApiProperty() @IsString() @Length(1, 160) medicationName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) activeIngredient?: string;
  @ApiPropertyOptional({ example: '250 mg' }) @IsOptional() @IsString() @MaxLength(60) strength?: string;
  @ApiProperty({ example: '1 tablet', description: 'As prescribed; PetCare never calculates dosages' }) @IsString() @Length(1, 120) dosage: string;
  @ApiProperty({ example: 'Oral' }) @IsString() @Length(1, 60) route: string;
  @ApiProperty({ example: 'Twice daily' }) @IsString() @Length(1, 120) frequency: string;
  @ApiProperty({ example: ['08:00', '20:00'] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @Matches(HHMM, { each: true }) timesOfDay: string[];
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(1) @Max(365) intervalDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(3650) durationDays?: number;
  @ApiProperty() @IsDateString() startDate: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() endDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) quantity?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) instructions?: string;
  @ApiPropertyOptional({ description: 'Where legally permitted' }) @IsOptional() @IsInt() @Min(0) @Max(12) refillsAllowed?: number;
}
class InteractionAckDto {
  @ApiProperty({ description: 'Why the prescription goes ahead despite the warnings' }) @IsString() @Length(10, 2000) reason: string;
  @ApiProperty({ type: [String], description: 'Every blocking warning shown' }) @IsArray() @ArrayMaxSize(100) @IsUUID('4', { each: true }) interactionIds: string[];
}
export class PrescriptionDto {
  @ApiProperty({ type: [PrescriptionItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PrescriptionItemDto) items: PrescriptionItemDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ description: 'Owner-reported: name of the prescribing vet' }) @IsOptional() @IsString() @MaxLength(160) prescriberName?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() consultationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiPropertyOptional({ type: InteractionAckDto, description: 'Clinic only: acknowledgement of contraindicated or major interaction warnings' }) @IsOptional() @ValidateNested() @Type(() => InteractionAckDto) interactionAcknowledgement?: InteractionAckDto;
}
class UpdatePrescriptionDto extends PrescriptionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class DiscontinueDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class DoseLogDto {
  @ApiProperty() @IsDateString() scheduledFor: string;
  @ApiProperty({ enum: DoseStatus }) @IsEnum(DoseStatus) status: DoseStatus;
  @ApiPropertyOptional() @IsOptional() @IsDateString() administeredAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiPropertyOptional({ description: 'Side effects observed, for discussion with a veterinarian' }) @IsOptional() @IsString() @MaxLength(1000) sideEffects?: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Prescriptions & medications')
@Controller()
export class PrescriptionsController {
  constructor(private readonly svc: PrescriptionsService) {}

  @Get('pets/:petId/prescriptions') list(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.listForPet(u, p); }
  @Post('pets/:petId/medications') ownerCreate(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: PrescriptionDto, @ReqMeta() m: RequestMeta) { return this.svc.createOwnerReported(u, p, d, m); }
  @Get('prescriptions/:prescriptionId') get(@CurrentUser() u: AuthUser, @Param('prescriptionId', UUID) id: string) { return this.svc.get(u, id); }
  @Patch('prescriptions/:prescriptionId') update(@CurrentUser() u: AuthUser, @Param('prescriptionId', UUID) id: string, @Body() d: UpdatePrescriptionDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, id, d, m); }
  @Post('prescriptions/:prescriptionId/discontinue') @HttpCode(200) discontinue(@CurrentUser() u: AuthUser, @Param('prescriptionId', UUID) id: string, @Body() d: DiscontinueDto, @ReqMeta() m: RequestMeta) { return this.svc.discontinue(u, id, d.reason, m); }

  @Get('medications/doses')
  @ApiQuery({ name: 'date', example: '2026-11-20' }) @ApiQuery({ name: 'timezone', example: 'Europe/London' })
  doses(@CurrentUser() u: AuthUser, @Query('date') date: string, @Query('timezone') tz: string, @Query('petId') petId?: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw Errors.invalid('INVALID_DATE', 'date must be YYYY-MM-DD');
    if (!tz || !isValidTimeZone(tz)) throw Errors.invalid('INVALID_TIMEZONE', 'timezone must be an IANA timezone');
    return this.svc.doses(u, date, tz, petId);
  }
  @Post('medication-schedules/:scheduleId/logs') logDose(@CurrentUser() u: AuthUser, @Param('scheduleId', UUID) id: string, @Body() d: DoseLogDto) { return this.svc.logDose(u, id, d); }
  @Get('pets/:petId/medication-logs') logs(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.logs(u, p); }

  // ── Clinic (prescribing veterinarians) ──
  @Post('prescriptions') @ClinicPermissions('clinic:prescriptions.write')
  clinicCreate(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: PrescriptionDto, @ReqMeta() m: RequestMeta) {
    if (!d.petId) throw Errors.invalid('PET_REQUIRED', 'petId is required');
    return this.svc.createForClinic(u, ctx, d.petId, d, m);
  }
  @Get('clinic/prescriptions/:prescriptionId') @ClinicPermissions('clinic:prescriptions.read')
  clinicGet(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('prescriptionId', UUID) id: string) { return this.svc.get(u, id, ctx); }
  @Patch('clinic/prescriptions/:prescriptionId') @ClinicPermissions('clinic:prescriptions.write')
  clinicUpdate(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('prescriptionId', UUID) id: string, @Body() d: UpdatePrescriptionDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, id, d, m, ctx); }
  @Post('clinic/prescriptions/:prescriptionId/discontinue') @HttpCode(200) @ClinicPermissions('clinic:prescriptions.write')
  clinicDiscontinue(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('prescriptionId', UUID) id: string, @Body() d: DiscontinueDto, @ReqMeta() m: RequestMeta) { return this.svc.discontinue(u, id, d.reason, m, ctx); }
}

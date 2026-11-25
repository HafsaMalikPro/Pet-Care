import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { TreatmentStatus, TreatmentType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { ConsultationsService, NOTE_FIELDS } from './consultations.service';

class StartDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() appointmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['IN_PERSON', 'VIRTUAL', 'HOME_VISIT']) type?: 'IN_PERSON' | 'VIRTUAL' | 'HOME_VISIT';
}
class NotesDto {
  @ApiProperty() @IsInt() version: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) chiefComplaint?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) historyOfPresentIllness?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) previousHistory?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) physicalExamination?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) clinicalObservations?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) subjective?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) objective?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) assessment?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) plan?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) treatmentPlan?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(5000) followUpInstructions?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() followUpDate?: string | null;
}
class ObservationDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 1 }) @Min(25) @Max(46) temperatureC?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(600) heartRateBpm?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(300) respiratoryRate?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(2000) weightKg?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
class DiagnosisDto {
  @ApiProperty() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDifferential?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
class TreatmentDto {
  @ApiProperty({ enum: TreatmentType }) @IsEnum(TreatmentType) type: TreatmentType;
  @ApiProperty() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @ApiPropertyOptional({ enum: TreatmentStatus }) @IsOptional() @IsEnum(TreatmentStatus) status?: TreatmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsDateString() startDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() endDate?: string;
}
class TreatmentStatusDto {
  @ApiProperty({ enum: TreatmentStatus }) @IsEnum(TreatmentStatus) status: TreatmentStatus;
}
class AmendDto {
  @ApiProperty({ enum: [...NOTE_FIELDS, 'followUpDate'] }) @IsIn([...NOTE_FIELDS, 'followUpDate']) field: (typeof NOTE_FIELDS)[number] | 'followUpDate';
  @ApiProperty({ nullable: true }) @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(10000) value: string | null;
  @ApiProperty() @IsString() @Length(3, 1000) reason: string;
}
class ListDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['IN_PROGRESS', 'SIGNED'] }) @IsOptional() @IsIn(['IN_PROGRESS', 'SIGNED']) status?: 'IN_PROGRESS' | 'SIGNED';
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Consultations & EMR')
@Controller('clinic/consultations')
export class ConsultationsController {
  constructor(private readonly svc: ConsultationsService) {}

  @Get() @ClinicPermissions('clinic:clinical.read') list(@Clinic() c: ClinicContext, @Query() q: ListDto) { return this.svc.list(c, q); }
  @Post() @ClinicPermissions('clinic:clinical.write') start(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: StartDto, @ReqMeta() m: RequestMeta) { return this.svc.start(u, c, d, m); }
  @Get(':id') @ClinicPermissions('clinic:clinical.read') get(@Clinic() c: ClinicContext, @Param('id', UUID) id: string) { return this.svc.get(c, id); }
  @Patch(':id') @ClinicPermissions('clinic:clinical.write') update(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: NotesDto) { return this.svc.update(u, c, id, d); }
  @Post(':id/observations') @ClinicPermissions('clinic:clinical.write') obs(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: ObservationDto) { return this.svc.addObservation(u, c, id, d); }
  @Post(':id/diagnoses') @ClinicPermissions('clinic:clinical.sign') dx(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: DiagnosisDto) { return this.svc.addDiagnosis(u, c, id, d); }
  @Delete(':id/diagnoses/:diagnosisId') @ClinicPermissions('clinic:clinical.sign') delDx(@Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Param('diagnosisId', UUID) dxId: string) { return this.svc.removeDiagnosis(c, id, dxId); }
  @Post(':id/treatments') @ClinicPermissions('clinic:clinical.write') tx(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: TreatmentDto) { return this.svc.addTreatment(u, c, id, d); }
  @Patch('treatments/:treatmentId') @ClinicPermissions('clinic:clinical.write') txStatus(@Clinic() c: ClinicContext, @Param('treatmentId', UUID) id: string, @Body() d: TreatmentStatusDto) { return this.svc.updateTreatment(c, id, d); }
  @Post(':id/sign') @HttpCode(200) @ClinicPermissions('clinic:clinical.sign') sign(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.sign(u, c, id, m); }
  @Post(':id/amendments') @ClinicPermissions('clinic:clinical.sign') amend(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: AmendDto, @ReqMeta() m: RequestMeta) { return this.svc.amend(u, c, id, d, m); }
}

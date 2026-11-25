import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ConsultationType, RoleCode } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUrl, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { HHMM } from '../../common/utils/time';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

export class BranchDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) name: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 200) addressLine1: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) addressLine2?: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) city: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) region?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  @ApiProperty({ example: 'GB' }) @Transform(upper) @Matches(/^[A-Z]{2}$/) country: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsLatitude() latitude?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsLongitude() longitude?: number;
  @ApiProperty({ example: 'Europe/London' }) @IsString() @MaxLength(64) timezone: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() emergencyAvailable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateBranchDto extends PartialType(BranchDto) {}

export class RegisterClinicDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) name: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 200) legalName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) registrationNumber?: string;
  @ApiProperty() @Transform(upper) @Matches(/^[A-Z]{2}$/) country: string;
  @ApiProperty() @IsEmail() email: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 32) phone: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl() website?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) licenseInfo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) responsibleVetName?: string;
  @ApiProperty({ example: 'GBP' }) @Transform(upper) @Matches(/^[A-Z]{3}$/) currency: string;
  @ApiProperty({ description: 'I am a veterinarian at this clinic (creates my doctor profile)' }) @IsBoolean() iAmVeterinarian: boolean;
  @ApiProperty({ type: BranchDto }) @ValidateNested() @Type(() => BranchDto) mainBranch: BranchDto;
}

export class UpdateClinicDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @Length(2, 120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(5, 32) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl() website?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) facilities?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() emergencyServices?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(5000) policies?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) registrationNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) licenseInfo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) responsibleVetName?: string;
}

export class ClinicSettingsDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(2) @Max(60) reservationHoldMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(168) cancellationWindowHours?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(10080) minLeadTimeMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(365) maxAdvanceDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireConfirmation?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowOwnerReschedule?: boolean;
}

class DayHoursDto {
  @ApiProperty() @IsInt() @Min(0) @Max(6) dayOfWeek: number;
  @ApiProperty() @IsBoolean() isClosed: boolean;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) opensAt?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) closesAt?: string;
}
export class OpeningHoursDto {
  @ApiProperty({ type: [DayHoursDto] }) @IsArray() @ArrayMinSize(7) @ArrayMaxSize(7) @ValidateNested({ each: true }) @Type(() => DayHoursDto) days: DayHoursDto[];
}
export class HolidayDto {
  @ApiProperty() @IsDateString() date: string;
  @ApiProperty() @IsString() @Length(1, 120) name: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
}
export class NameDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) name: string;
}

export class ServiceDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 160) name: string;
  @ApiProperty() @IsString() @Length(1, 60) category: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(5) @Max(480) durationMinutes: number;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000) price: number;
  @ApiProperty({ example: ['DOG', 'CAT'] }) @IsArray() @ArrayMinSize(1) @IsString({ each: true }) supportedSpecies: string[];
  @ApiPropertyOptional({ enum: ConsultationType }) @IsOptional() @IsEnum(ConsultationType) consultationType?: ConsultationType;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() onlineBookable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateServiceDto extends PartialType(ServiceDto) {}

const CLINIC_ROLE_CODES = ['CLINIC_ADMIN', 'VETERINARIAN', 'RECEPTIONIST', 'VETERINARY_NURSE', 'LAB_TECHNICIAN', 'PHARMACIST'];
export class StaffDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() email: string;
  @ApiProperty({ enum: CLINIC_ROLE_CODES, isArray: true }) @IsArray() @ArrayMinSize(1) @IsIn(CLINIC_ROLE_CODES, { each: true }) roles: RoleCode[];
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) title?: string;
}
export class UpdateStaffDto {
  @ApiPropertyOptional({ enum: CLINIC_ROLE_CODES, isArray: true }) @IsOptional() @IsArray() @ArrayMinSize(1) @IsIn(CLINIC_ROLE_CODES, { each: true }) roles?: RoleCode[];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() branchId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) title?: string;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'DISABLED'] }) @IsOptional() @IsIn(['ACTIVE', 'DISABLED']) status?: 'ACTIVE' | 'DISABLED';
}

export class DoctorDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) displayName: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() memberId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(3000) bio?: string;
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) qualifications?: string[];
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(70) experienceYears?: number;
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) languages?: string[];
  @ApiPropertyOptional({ enum: ConsultationType, isArray: true }) @IsOptional() @IsArray() @IsEnum(ConsultationType, { each: true }) consultationTypes?: ConsultationType[];
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) speciesTreated?: string[];
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsString({ each: true }) specializations?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() acceptsOnlineBooking?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateDoctorDto extends PartialType(DoctorDto) {}

class ScheduleRowDto {
  @ApiProperty() @IsUUID() branchId: string;
  @ApiProperty() @IsInt() @Min(0) @Max(6) dayOfWeek: number;
  @ApiProperty() @Matches(HHMM) startTime: string;
  @ApiProperty() @Matches(HHMM) endTime: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) breakStart?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) breakEnd?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @IsIn([5, 10, 15, 20, 30, 60]) slotMinutes?: number;
}
export class ScheduleDto {
  @ApiProperty({ type: [ScheduleRowDto] }) @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ScheduleRowDto) rows: ScheduleRowDto[];
}
export class LeaveDto {
  @ApiProperty() @IsDateString() startAt: string;
  @ApiProperty() @IsDateString() endAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) reason?: string;
}
export class CredentialDto {
  @ApiProperty({ enum: ['LICENSE', 'DEGREE', 'CERTIFICATION'] }) @IsIn(['LICENSE', 'DEGREE', 'CERTIFICATION']) type: string;
  @ApiProperty() @IsString() @Length(2, 200) title: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) issuingAuthority?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) licenseNumber?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(upper) @Matches(/^[A-Z]{2}$/) country?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validUntil?: string;
}

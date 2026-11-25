import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ConditionStatus, NeuterStatus, PetGender, Severity } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreatePetDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 60) name: string;
  @ApiProperty({ description: 'Species code, e.g. DOG' }) @IsString() @MaxLength(32) speciesCode: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() breedId?: string;
  @ApiPropertyOptional({ description: 'Free-text breed when not in the catalog' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(80) breedText?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() householdId?: string;
  @ApiPropertyOptional({ enum: PetGender }) @IsOptional() @IsEnum(PetGender) gender?: PetGender;
  @ApiPropertyOptional({ example: '2021-04-12' }) @IsOptional() @IsDateString() dateOfBirth?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(600) estimatedAgeMonths?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @IsPositive() @Max(2000) weightKg?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(500) heightCm?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(60) color?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() adoptionDate?: string;
  @ApiPropertyOptional({ enum: NeuterStatus }) @IsOptional() @IsEnum(NeuterStatus) neuterStatus?: NeuterStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) previousVeterinarian?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) specialCareInstructions?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) foodPreferences?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) dietaryRestrictions?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @IsPositive() @Max(2000) targetWeightKg?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1440) dailyActivityGoalMin?: number;
  @ApiPropertyOptional({ description: 'Microchip number' }) @IsOptional() @Transform(trim) @IsString() @MaxLength(40) microchipNumber?: string;
}

export class UpdatePetDto extends PartialType(CreatePetDto) {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'DECEASED'] }) @IsOptional() @IsIn(['ACTIVE', 'DECEASED']) status?: 'ACTIVE' | 'DECEASED';
}

export class AllergyDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) allergen: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reaction?: string;
  @ApiPropertyOptional({ enum: Severity }) @IsOptional() @IsEnum(Severity) severity?: Severity;
}
export class ConditionDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 160) name: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() diagnosedAt?: string;
  @ApiPropertyOptional({ enum: ConditionStatus }) @IsOptional() @IsEnum(ConditionStatus) status?: ConditionStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
export class IdentifierDto {
  @ApiProperty({ enum: ['MICROCHIP', 'TATTOO', 'REGISTRATION', 'PASSPORT', 'OTHER'] }) @IsIn(['MICROCHIP', 'TATTOO', 'REGISTRATION', 'PASSPORT', 'OTHER']) type: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 60) value: string;
}
export class InsuranceDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) provider: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 80) policyNumber: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) coverage?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) contactPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}
export class EmergencyContactDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 120) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) relationship?: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(3, 32) phone: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
}
export class PhotoUploadDto {
  @ApiProperty({ enum: ['image/png', 'image/jpeg', 'image/webp'] }) @IsIn(['image/png', 'image/jpeg', 'image/webp']) mimeType: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(8 * 1024 * 1024) sizeBytes: number;
}
export class PhotoCompleteDto {
  @ApiProperty() @IsString() @MaxLength(300) key: string;
}
export class ClinicShareDto {
  @ApiProperty() @IsUUID() clinicId: string;
  @ApiProperty({ enum: ['FULL', 'BASIC'] }) @IsIn(['FULL', 'BASIC']) scope: 'FULL' | 'BASIC';
  @ApiPropertyOptional({ description: 'Optional expiry for time-limited sharing' }) @IsOptional() @IsDateString() expiresAt?: string;
}

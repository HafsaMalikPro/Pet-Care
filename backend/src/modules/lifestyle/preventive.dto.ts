import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PreventiveKind } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';

export class PreventivePlanDto {
  @ApiProperty({ enum: PreventiveKind }) @IsEnum(PreventiveKind) kind: PreventiveKind;
  @ApiProperty({ example: 'Milbemax' }) @IsString() @Length(1, 120) productName: string;
  @ApiProperty({ description: 'Days between doses (e.g. 30 monthly, 90 quarterly)', minimum: 1, maximum: 366 }) @Type(() => Number) @IsInt() @Min(1) @Max(366) intervalDays: number;
  @ApiPropertyOptional({ description: 'When the last dose was given. Recorded as the first dose; the next due date follows from it.' }) @IsOptional() @IsDateString() lastGivenAt?: string;
  @ApiPropertyOptional({ description: 'First due date, when no dose has been given yet (defaults to today)' }) @IsOptional() @IsDateString() nextDueAt?: string;
  @ApiPropertyOptional({ description: 'Last day of the course; no reminders after it' }) @IsOptional() @IsDateString() endsOn?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class UpdatePreventivePlanDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 120) productName?: string;
  @ApiPropertyOptional({ minimum: 1, maximum: 366 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(366) intervalDays?: number;
  @ApiPropertyOptional({ description: 'Move the next due date by hand (e.g. the vet advised a different day)' }) @IsOptional() @IsDateString() nextDueAt?: string;
  @ApiPropertyOptional({ description: 'Last day of the course; send null to remove', nullable: true }) @IsOptional() @IsDateString() endsOn?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @ApiPropertyOptional({ description: 'false stops the plan and its reminders; history is kept' }) @IsOptional() @IsBoolean() active?: boolean;
}

export class PreventiveDoseDto {
  @ApiProperty({ description: 'When the dose was actually given (may be in the past)' }) @IsDateString() givenAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @ApiPropertyOptional({ description: 'Record it even though a dose was given recently (prevents accidental double doses)' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ActivityType, ConsumptionLevel, DentalType, FoodType, GroomingType } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { HHMM } from '../../common/utils/time';

export class WeightLogDto {
  @ApiProperty({ description: 'Kilograms (convert imperial on the client)' }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @IsPositive() @Max(2000) weightKg: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(500) heightCm?: number;
  @ApiProperty() @IsDateString() measuredAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
export class ActivityLogDto {
  @ApiProperty({ enum: ActivityType }) @IsEnum(ActivityType) type: ActivityType;
  @ApiProperty() @IsDateString() startedAt: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(1440) durationMinutes: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(200) distanceKm?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
export class GroomingLogDto {
  @ApiProperty({ enum: GroomingType }) @IsEnum(GroomingType) type: GroomingType;
  @ApiProperty() @IsDateString() performedAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) performedBy?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @ApiPropertyOptional({ description: 'Schedule the next session (creates a reminder)' }) @IsOptional() @IsDateString() nextDueAt?: string;
}
export class DentalLogDto {
  @ApiProperty({ enum: DentalType }) @IsEnum(DentalType) type: DentalType;
  @ApiProperty() @IsDateString() performedAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() nextDueAt?: string;
}
export class FeedingPlanDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() foodId?: string;
  @ApiProperty() @IsString() @Length(1, 160) foodName: string;
  @ApiProperty({ enum: FoodType }) @IsEnum(FoodType) foodType: FoodType;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(100000) portionAmount: number;
  @ApiProperty({ example: 'g' }) @IsString() @Length(1, 16) portionUnit: string;
  @ApiProperty({ example: ['07:30', '18:00'] }) @IsArray() @ArrayMaxSize(10) @Matches(HHMM, { each: true }) timesOfDay: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() remindersEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}
export class UpdateFeedingPlanDto extends PartialType(FeedingPlanDto) {}
export class FeedingLogDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() planId?: string;
  @ApiProperty() @IsDateString() fedAt: string;
  @ApiProperty() @IsString() @Length(1, 160) foodName: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(16) unit?: string;
  @ApiPropertyOptional({ enum: ConsumptionLevel }) @IsOptional() @IsEnum(ConsumptionLevel) consumed?: ConsumptionLevel;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
export class NutritionLogDto {
  @ApiProperty() @IsDateString() date: string;
  @ApiProperty({ enum: ['DIET_CHANGE', 'RESTRICTION', 'PREFERENCE', 'APPETITE', 'NOTE'] }) @IsString() @Length(1, 32) kind: string;
  @ApiProperty() @IsString() @Length(1, 2000) description: string;
}

import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InteractionReview, InteractionSeverity } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta, RequirePermissions, RequireStepUp } from '../../common/decorators';
import { DrugInteractionsService } from './drug-interactions.service';
import { PrescriptionsService } from './prescriptions.service';

const UUID = new ParseUUIDPipe({ version: '4' });
class SourceDto {
  @ApiProperty() @IsString() @Length(2, 160) name: string;
  @ApiProperty() @IsString() @Length(1, 40) version: string;
  @ApiProperty({ description: 'Licence or contract reference for this dataset' }) @IsString() @Length(3, 200) licenceReference: string;
  @ApiProperty() @IsString() @Length(2, 160) licensee: string;
  @ApiProperty() @IsDateString() effectiveDate: string;
}
class InteractionRowDto {
  @ApiProperty() @IsString() @Length(2, 160) substanceA: string;
  @ApiProperty() @IsString() @Length(2, 160) substanceB: string;
  @ApiProperty({ enum: InteractionSeverity }) @IsEnum(InteractionSeverity) severity: InteractionSeverity;
  @ApiPropertyOptional({ type: [String], description: 'Species codes the source states this for; empty = all' }) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) species?: string[];
  @ApiProperty({ description: "The source's own summary" }) @IsString() @Length(5, 4000) summary: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) management?: string;
  @ApiProperty() @IsString() @Length(3, 1000) citation: string;
}
class ImportDto {
  @ApiProperty({ type: SourceDto }) @ValidateNested() @Type(() => SourceDto) source: SourceDto;
  @ApiProperty({ type: [InteractionRowDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => InteractionRowDto) interactions: InteractionRowDto[];
}
class InteractionReviewDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] }) @IsIn(['APPROVED', 'REJECTED']) decision: 'APPROVED' | 'REJECTED';
  @ApiProperty() @IsString() @Length(2, 160) reviewerName: string;
  @ApiProperty({ example: 'DVM, MRCVS' }) @IsString() @Length(2, 160) reviewerCredentials: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
class ActiveDto { @ApiProperty() @IsBoolean() isActive: boolean }
class InteractionQuery {
  @ApiPropertyOptional({ enum: InteractionReview }) @IsOptional() @IsEnum(InteractionReview) reviewStatus?: InteractionReview;
  @ApiPropertyOptional() @IsOptional() @IsUUID() sourceId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) pageSize?: number;
}
class CheckItemDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() medicationId?: string;
  @ApiProperty() @IsString() @Length(1, 160) medicationName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) activeIngredient?: string;
}
class CheckDto { @ApiProperty({ type: [CheckItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => CheckItemDto) items: CheckItemDto[] }

@ApiTags('Drug interactions')
@Controller()
export class DrugInteractionsController {
  constructor(private readonly svc: DrugInteractionsService, private readonly rx: PrescriptionsService) {}

  // ── Clinic: preview before prescribing ──
  @Post('clinic/pets/:petId/interaction-check') @HttpCode(200) @ClinicPermissions('clinic:prescriptions.write')
  check(@Clinic() c: ClinicContext, @Param('petId', UUID) petId: string, @Body() d: CheckDto) { return this.rx.checkInteractions(c, petId, d.items); }

  // ── Platform: licensed data import (catalog rights + step-up) and veterinary review ──
  @Post('admin/drug-interactions/sources') @RequirePermissions('platform:catalog.manage') @RequireStepUp()
  import(@CurrentUser() u: AuthUser, @Body() d: ImportDto, @ReqMeta() m: RequestMeta) { return this.svc.importSource(u, d, m); }
  @Get('admin/drug-interactions/sources') @RequirePermissions('platform:catalog.manage') sources() { return this.svc.sources(); }
  @Post('admin/drug-interactions/sources/:id/active') @HttpCode(200) @RequirePermissions('platform:catalog.manage') @RequireStepUp()
  active(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: ActiveDto, @ReqMeta() m: RequestMeta) { return this.svc.setSourceActive(u, id, d.isActive, m); }
  @Get('admin/drug-interactions') @RequirePermissions('platform:clinical.review') list(@Query() q: InteractionQuery) { return this.svc.interactions(q); }
  @Post('admin/drug-interactions/:id/review') @HttpCode(200) @RequirePermissions('platform:clinical.review') @RequireStepUp()
  review(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: InteractionReviewDto, @ReqMeta() m: RequestMeta) { return this.svc.review(u, id, d, m); }
}

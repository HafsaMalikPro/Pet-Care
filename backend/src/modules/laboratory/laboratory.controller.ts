import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { LabFlag, LabOrderStatus, LabPriority, LabTestType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateNested } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { LaboratoryService } from './laboratory.service';

class OrderItemDto {
  @ApiProperty({ enum: LabTestType }) @IsEnum(LabTestType) testType: LabTestType;
  @ApiProperty() @IsString() @Length(1, 160) testName: string;
}
class OrderDto {
  @ApiProperty() @IsUUID() petId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() consultationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional({ enum: LabPriority }) @IsOptional() @IsEnum(LabPriority) priority?: LabPriority;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) laboratory?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() scheduledAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() assignedToId?: string;
  @ApiProperty({ type: [OrderItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
}
class LabStatusDto {
  @ApiProperty({ enum: LabOrderStatus }) @IsEnum(LabOrderStatus) status: LabOrderStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class ValueDto {
  @ApiProperty() @IsString() @Length(1, 120) analyte: string;
  @ApiProperty() @IsString() @Length(1, 60) value: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) unit?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() referenceLow?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() referenceHigh?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) referenceText?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) referenceSource?: string;
  @ApiPropertyOptional({ enum: LabFlag }) @IsOptional() @IsEnum(LabFlag) flag?: LabFlag;
}
export class ResultDto {
  @ApiProperty() @IsDateString() resultDate: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) laboratory?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) summary?: string;
  @ApiProperty({ type: [ValueDto] }) @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ValueDto) values: ValueDto[];
  @ApiPropertyOptional() @IsOptional() @IsArray() @IsUUID('4', { each: true }) documentIds?: string[];
}
class LabReviewDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) vetComments?: string;
}
class ListDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: LabOrderStatus }) @IsOptional() @IsEnum(LabOrderStatus) status?: LabOrderStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() mine?: boolean;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Laboratory')
@Controller()
export class LaboratoryController {
  constructor(private readonly svc: LaboratoryService) {}

  @Post('lab-orders') @ClinicPermissions('clinic:lab.order')
  create(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: OrderDto, @ReqMeta() m: RequestMeta) { return this.svc.createOrder(u, c, d, m); }
  @Post('lab-orders/:orderId/results') @ClinicPermissions('clinic:lab.process', 'clinic:lab.review')
  results(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('orderId', UUID) id: string, @Body() d: ResultDto, @ReqMeta() m: RequestMeta) { return this.svc.addResults(u, c, id, d, m); }
  @Get('clinic/lab-orders') @ClinicPermissions('clinic:lab.order', 'clinic:lab.process', 'clinic:lab.review')
  list(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Query() q: ListDto) { return this.svc.listOrders(u, c, q); }
  @Get('clinic/lab-orders/:orderId') @ClinicPermissions('clinic:lab.order', 'clinic:lab.process', 'clinic:lab.review')
  get(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('orderId', UUID) id: string) { return this.svc.getOrder(c, id, u.id); }
  @Post('clinic/lab-orders/:orderId/status') @HttpCode(200) @ClinicPermissions('clinic:lab.process', 'clinic:lab.order')
  status(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('orderId', UUID) id: string, @Body() d: LabStatusDto, @ReqMeta() m: RequestMeta) { return this.svc.transition(u, c, id, d.status, d.note, m); }
  @Post('clinic/lab-results/:resultId/review') @HttpCode(200) @ClinicPermissions('clinic:lab.review')
  review(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('resultId', UUID) id: string, @Body() d: LabReviewDto, @ReqMeta() m: RequestMeta) { return this.svc.review(u, c, id, d, m); }

  @Get('pets/:petId/lab-results') ownerList(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.ownerList(u, p); }
  @Post('pets/:petId/lab-results') ownerCreate(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: ResultDto, @ReqMeta() m: RequestMeta) { return this.svc.ownerCreate(u, p, d, m); }
  @Get('lab-results/:resultId') ownerGet(@CurrentUser() u: AuthUser, @Param('resultId', UUID) id: string) { return this.svc.ownerGet(u, id); }
}

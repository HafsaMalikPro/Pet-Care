import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InvoiceItemType, InvoiceStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import type { Response } from 'express';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { BillingService } from './billing.service';

class LineDto {
  @ApiProperty({ enum: InvoiceItemType }) @IsEnum(InvoiceItemType) type: InvoiceItemType;
  @ApiProperty() @IsString() @Length(1, 300) description: string;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(100_000) quantity: number;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000) unitPrice: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) discountAmount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) taxRatePercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() inventoryItemId?: string;
}
class InvoiceDto {
  @ApiProperty() @IsUUID() petId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() appointmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() consultationId?: string;
  @ApiProperty({ type: [LineDto] }) @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LineDto) items: LineDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dueAt?: string;
}
class UpdateInvoiceDto {
  @ApiPropertyOptional({ type: [LineDto] }) @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LineDto) items?: LineDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() dueAt?: string | null;
}
class VoidReasonDto {
  @ApiProperty() @IsString() @Length(3, 300) reason: string;
}
class ListDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: InvoiceStatus }) @IsOptional() @IsEnum(InvoiceStatus) status?: InvoiceStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() petId?: string;
}

const UUID = new ParseUUIDPipe();
const pdfResponse = (res: Response, r: { pdf: Buffer; fileName: string }) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${r.fileName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(r.pdf);
};

@ApiTags('Invoices')
@Controller()
export class BillingController {
  constructor(private readonly svc: BillingService) {}

  @Get('clinic/invoices') @ClinicPermissions('clinic:billing.view') list(@Clinic() c: ClinicContext, @Query() q: ListDto) { return this.svc.list(c, q); }
  @Post('clinic/invoices') @ClinicPermissions('clinic:billing.manage') create(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: InvoiceDto, @ReqMeta() m: RequestMeta) { return this.svc.create(u, c, d, m); }
  @Get('clinic/invoices/draft-from-appointment/:appointmentId') @ClinicPermissions('clinic:billing.manage') draft(@Clinic() c: ClinicContext, @Param('appointmentId', UUID) id: string) { return this.svc.draftFromAppointment(c, id); }
  @Get('clinic/invoices/:invoiceId') @ClinicPermissions('clinic:billing.view') get(@Clinic() c: ClinicContext, @Param('invoiceId', UUID) id: string) { return this.svc.get(c, id); }
  @Patch('clinic/invoices/:invoiceId') @ClinicPermissions('clinic:billing.manage') update(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('invoiceId', UUID) id: string, @Body() d: UpdateInvoiceDto) { return this.svc.update(u, c, id, d); }
  @Post('clinic/invoices/:invoiceId/issue') @HttpCode(200) @ClinicPermissions('clinic:billing.manage') issue(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('invoiceId', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.issue(u, c, id, m); }
  @Post('clinic/invoices/:invoiceId/void') @HttpCode(200) @ClinicPermissions('clinic:billing.manage') void(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('invoiceId', UUID) id: string, @Body() d: VoidReasonDto, @ReqMeta() m: RequestMeta) { return this.svc.void(u, c, id, d.reason, m); }
  @Get('clinic/invoices/:invoiceId/pdf') @ClinicPermissions('clinic:billing.view')
  async clinicPdf(@Clinic() c: ClinicContext, @Param('invoiceId', UUID) id: string, @Res({ passthrough: true }) res: Response) { return pdfResponse(res, await this.svc.pdf(null, id, c)); }

  @Get('invoices') ownerList(@CurrentUser() u: AuthUser) { return this.svc.ownerList(u); }
  @Get('invoices/:invoiceId') ownerGet(@CurrentUser() u: AuthUser, @Param('invoiceId', UUID) id: string) { return this.svc.ownerGet(u, id); }
  @Get('invoices/:invoiceId/pdf') async ownerPdf(@CurrentUser() u: AuthUser, @Param('invoiceId', UUID) id: string, @Res({ passthrough: true }) res: Response) { return pdfResponse(res, await this.svc.pdf(u, id)); }
}

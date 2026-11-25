import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { InventoryCategory, PharmacyOrderStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { InventoryService } from './inventory.service';
import { PharmacyService } from './pharmacy.service';

class InventoryItemDto {
  @ApiProperty() @IsString() @Length(1, 60) sku: string;
  @ApiProperty() @IsString() @Length(1, 160) name: string;
  @ApiProperty({ enum: InventoryCategory }) @IsEnum(InventoryCategory) category: InventoryCategory;
  @ApiProperty() @IsString() @Length(1, 30) unit: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(1_000_000) reorderLevel?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) unitCost?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) unitPrice?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() medicationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
class UpdateInventoryItemDto extends PartialType(InventoryItemDto) {}
class ReceiveDto {
  @ApiProperty() @IsString() @Length(1, 60) lotNumber: string;
  @ApiProperty() @IsInt() @Min(1) @Max(1_000_000) quantity: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() expiryDate?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) unitCost?: number;
}
class AdjustDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
  @ApiProperty({ description: 'Signed quantity (negative removes stock)' }) @IsInt() @Min(-1_000_000) @Max(1_000_000) quantity: number;
  @ApiProperty({ enum: ['ADJUST', 'EXPIRE', 'RETURN'] }) @IsIn(['ADJUST', 'EXPIRE', 'RETURN']) type: 'ADJUST' | 'EXPIRE' | 'RETURN';
  @ApiProperty() @IsString() @Length(3, 300) reason: string;
}
class ItemsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: InventoryCategory }) @IsOptional() @IsEnum(InventoryCategory) category?: InventoryCategory;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() lowStock?: boolean;
}
class DispenseOrderDto {
  @ApiProperty() @IsUUID() prescriptionId: string;
  @ApiProperty() @IsUUID() prescriptionItemId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() inventoryItemId?: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100_000) quantity: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}
class QueueQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PharmacyOrderStatus }) @IsOptional() @IsEnum(PharmacyOrderStatus) status?: PharmacyOrderStatus;
}
class RxQuery extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Inventory & pharmacy')
@Controller('clinic')
export class InventoryController {
  constructor(private readonly inv: InventoryService, private readonly pharmacy: PharmacyService) {}

  @Get('inventory') @ClinicPermissions('clinic:inventory.manage') list(@Clinic() c: ClinicContext, @Query() q: ItemsQuery) { return this.inv.list(c, q); }
  @Post('inventory') @ClinicPermissions('clinic:inventory.manage') create(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: InventoryItemDto) { return this.inv.create(u, c, d); }
  @Patch('inventory/:id') @ClinicPermissions('clinic:inventory.manage') update(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateInventoryItemDto) { return this.inv.update(u, c, id, d); }
  @Post('inventory/:id/receive') @ClinicPermissions('clinic:inventory.manage') receive(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: ReceiveDto, @ReqMeta() m: RequestMeta) { return this.inv.receive(u, c, id, d, m); }
  @Post('inventory/:id/adjust') @ClinicPermissions('clinic:inventory.manage') adjust(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @Body() d: AdjustDto, @ReqMeta() m: RequestMeta) { return this.inv.adjust(u, c, id, d, m); }
  @Get('inventory/:id/movements') @ClinicPermissions('clinic:inventory.manage') movements(@Clinic() c: ClinicContext, @Param('id', UUID) id: string) { return this.inv.movements(c, id); }

  @Get('prescriptions') @ClinicPermissions('clinic:prescriptions.read') prescriptions(@Clinic() c: ClinicContext, @Query() q: RxQuery) { return this.pharmacy.prescriptions(c, q); }
  @Get('pharmacy/orders') @ClinicPermissions('clinic:pharmacy.manage') queue(@Clinic() c: ClinicContext, @Query() q: QueueQuery) { return this.pharmacy.queue(c, q); }
  @Post('pharmacy/orders') @ClinicPermissions('clinic:pharmacy.manage') order(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Body() d: DispenseOrderDto) { return this.pharmacy.create(u, c, d); }
  @Post('pharmacy/orders/:id/dispense') @HttpCode(200) @ClinicPermissions('clinic:pharmacy.manage') dispense(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.pharmacy.dispense(u, c, id, m); }
  @Post('pharmacy/orders/:id/cancel') @HttpCode(200) @ClinicPermissions('clinic:pharmacy.manage') cancel(@CurrentUser() u: AuthUser, @Clinic() c: ClinicContext, @Param('id', UUID) id: string) { return this.pharmacy.cancel(u, c, id); }
}

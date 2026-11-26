import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { MedicalRecordType } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { MedicalRecordsService } from './medical-records.service';

export class CreateRecordDto {
  @ApiProperty({ enum: MedicalRecordType }) @IsEnum(MedicalRecordType) recordType: MedicalRecordType;
  @ApiProperty() @IsString() @Length(1, 200) title: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) details?: string;
  @ApiProperty() @IsDateString() occurredAt: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) clinicName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) veterinarianName?: string;
}
class UpdateRecordDto extends PartialType(CreateRecordDto) {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) changeReason?: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Medical records')
@Controller()
export class MedicalRecordsController {
  constructor(private readonly records: MedicalRecordsService) {}

  @Get('pets/:petId/medical-records')
  list(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string, @Query('type') type?: MedicalRecordType, @Query('source') source?: 'OWNER' | 'CLINIC') {
    return this.records.list(u, petId, { type, source });
  }
  @Post('pets/:petId/medical-records')
  create(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string, @Body() dto: CreateRecordDto, @ReqMeta() m: RequestMeta) {
    return this.records.create(u, petId, dto, m);
  }
  @Get('medical-records/:recordId')
  get(@CurrentUser() u: AuthUser, @Param('recordId', UUID) id: string) {
    return this.records.get(u, id);
  }
  @Patch('medical-records/:recordId')
  update(@CurrentUser() u: AuthUser, @Param('recordId', UUID) id: string, @Body() dto: UpdateRecordDto, @ReqMeta() m: RequestMeta) {
    return this.records.update(u, id, dto, m);
  }
  @Delete('medical-records/:recordId')
  remove(@CurrentUser() u: AuthUser, @Param('recordId', UUID) id: string, @ReqMeta() m: RequestMeta) {
    return this.records.remove(u, id, m);
  }
}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Res, StreamableFile } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags, PartialType } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import type { Response } from 'express';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta } from '../../common/decorators';
import { VaccinationsService } from './vaccinations.service';

export class VaccinationDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() vaccineId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) vaccineName?: string;
  @ApiProperty() @IsDateString() administeredAt: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateString() nextDueAt?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) manufacturer?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) batchNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) administeredByName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) clinicName?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() documentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ description: 'Clinic only: administering doctor' }) @IsOptional() @IsUUID() doctorId?: string;
}
class UpdateVaccinationDto extends PartialType(VaccinationDto) {}
const UUID = new ParseUUIDPipe();

@ApiTags('Vaccinations')
@Controller()
export class VaccinationsController {
  constructor(private readonly svc: VaccinationsService) {}

  @Get('vaccinations/upcoming') upcoming(@CurrentUser() u: AuthUser) { return this.svc.upcoming(u); }
  @Get('pets/:petId/vaccinations') list(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string) { return this.svc.list(u, p); }
  @Post('pets/:petId/vaccinations') create(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Body() d: VaccinationDto, @ReqMeta() m: RequestMeta) { return this.svc.create(u, p, d, m); }
  @Patch('vaccinations/:id') update(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @Body() d: UpdateVaccinationDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, id, d, m); }
  @Delete('vaccinations/:id') remove(@CurrentUser() u: AuthUser, @Param('id', UUID) id: string, @ReqMeta() m: RequestMeta) { return this.svc.remove(u, id, m); }

  @Get('pets/:petId/vaccinations/certificate')
  async certificate(@CurrentUser() u: AuthUser, @Param('petId', UUID) p: string, @Res({ passthrough: true }) res: Response) {
    const { pdf, fileName } = await this.svc.certificate(u, p);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(pdf);
  }

  @Post('clinic/patients/:petId/vaccinations') @ClinicPermissions('clinic:clinical.write')
  clinicCreate(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('petId', UUID) p: string, @Body() d: VaccinationDto, @ReqMeta() m: RequestMeta) { return this.svc.createForClinic(u, ctx, p, d, m); }
  @Patch('clinic/vaccinations/:id') @ClinicPermissions('clinic:clinical.write')
  clinicUpdate(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateVaccinationDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, id, d, m, ctx); }
}

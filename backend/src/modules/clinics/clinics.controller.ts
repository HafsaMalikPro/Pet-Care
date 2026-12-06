import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, Public, ReqMeta, RequestMeta, SensitiveThrottle } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PaginationQueryDto } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { GeocodingService } from '../../infrastructure/maps/geocoding.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { DocumentProcessingService, QUARANTINE_PREFIX } from '../medical-documents/document-processing.service';
import { CompleteUploadDto, FileMetaDto } from '../medical-documents/documents.controller';
import { AvailabilityService } from '../scheduling/availability.service';
import { ClinicAdminService } from './clinic-admin.service';
import { ClinicDirectoryService } from './clinic-directory.service';
import { BranchDto, ClinicSettingsDto, CredentialDto, DoctorDto, HolidayDto, LeaveDto, NameDto, OpeningHoursDto, RegisterClinicDto, ScheduleDto, ServiceDto, StaffDto, UpdateBranchDto, UpdateClinicDto, UpdateDoctorDto, UpdateServiceDto, UpdateStaffDto } from './clinic.dto';

const bool = ({ value }: { value: unknown }) => value === true || value === 'true';
class GeocodeQueryDto {
  @ApiPropertyOptional({ maxLength: 120 }) @IsOptional() @IsString() @MaxLength(120) q?: string;
}

class DirectoryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() country?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() lat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() lng?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(500) radiusKm?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() specialty?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() service?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() species?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() emergency?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() openNow?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() onlineBooking?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(bool) @IsBoolean() includeUnverified?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) minRating?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxPrice?: number;
}
class DoctorQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() specialty?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() language?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() species?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() consultationType?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() country?: string;
}
class AvailabilityQueryDto {
  @ApiProperty() @IsUUID() branchId: string;
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional({ example: '2026-11-21' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(31) days?: number;
}
class ClinicDocDto extends FileMetaDto {
  @ApiProperty() @IsString() title: string;
}

const UUID = new ParseUUIDPipe();

@ApiTags('Clinics (public discovery)')
@Controller()
export class ClinicsPublicController {
  constructor(private readonly directory: ClinicDirectoryService, private readonly availability: AvailabilityService, private readonly geocoding: GeocodingService) {}

  @Public() @Get('clinics')
  @ApiOperation({ summary: 'Search clinics worldwide (no login required)' })
  search(@Query() q: DirectoryQueryDto) {
    return this.directory.search(q);
  }

  @Public() @Get('clinics/:clinicId')
  profile(@Param('clinicId') idOrSlug: string) {
    return this.directory.profile(idOrSlug);
  }

  @Public() @Get('clinics/:clinicId/doctors')
  async doctors(@Param('clinicId') id: string) {
    return (await this.directory.profile(id)).doctors;
  }

  @Public() @Get('clinics/:clinicId/services')
  async services(@Param('clinicId') id: string) {
    return (await this.directory.profile(id)).services;
  }

  @Public() @Get('clinics/:clinicId/availability')
  @ApiOperation({ summary: 'Bookable slots for a branch + service (optionally one doctor)' })
  slots(@Param('clinicId', UUID) clinicId: string, @Query() q: AvailabilityQueryDto) {
    return this.availability.compute({ clinicId, ...q });
  }

  @Public() @Get('doctors')
  searchDoctors(@Query() q: DoctorQueryDto) {
    return this.directory.doctors(q);
  }

  @Public() @Get('doctors/:doctorId')
  doctor(@Param('doctorId', UUID) id: string) {
    return this.directory.doctor(id);
  }

  // Anonymous, and backed by an external provider: tight per-IP limit plus provider pacing and caching (SEC-07).
  @Public() @Throttle({ default: { limit: process.env.NODE_ENV === 'test' ? 10_000 : 20, ttl: 60_000 } }) @Get('geocode')
  geocode(@Query() dto: GeocodeQueryDto) {
    if (!dto.q || dto.q.trim().length < 2) return [];
    return this.geocoding.search(dto.q, 5);
  }
}

@ApiTags('Clinic management')
@Controller()
export class ClinicManagementController {
  constructor(private readonly svc: ClinicAdminService, private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly processing: DocumentProcessingService) {}

  @Post('clinics')
  @ApiOperation({ summary: 'Register a clinic (starts PENDING verification); the caller becomes clinic administrator' })
  register(@CurrentUser() u: AuthUser, @Body() dto: RegisterClinicDto, @ReqMeta() m: RequestMeta) {
    return this.svc.register(u, dto, m);
  }

  @Patch('clinics/:clinicId') @ClinicPermissions('clinic:settings.manage')
  update(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() dto: UpdateClinicDto, @ReqMeta() m: RequestMeta) {
    return this.svc.update(u, ctx, dto, m);
  }

  @Get('clinic/profile') @ClinicPermissions()
  overview(@Clinic() ctx: ClinicContext) { return this.svc.overview(ctx); }
  @Patch('clinic/profile') @ClinicPermissions('clinic:settings.manage')
  updateProfile(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() dto: UpdateClinicDto, @ReqMeta() m: RequestMeta) { return this.svc.update(u, ctx, dto, m); }
  @Put('clinic/settings') @ClinicPermissions('clinic:settings.manage')
  settings(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() dto: ClinicSettingsDto) { return this.svc.updateSettings(u, ctx, dto); }

  // Verification documents (private storage, integrity-checked like medical documents)
  @Post('clinic/verification/documents') @ClinicPermissions('clinic:settings.manage')
  async verificationDoc(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() dto: ClinicDocDto) {
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(dto.mimeType)) throw Errors.invalid('INVALID_FILE_TYPE', 'Upload a PDF, PNG or JPEG');
    const id = randomUUID();
    const key = `${QUARANTINE_PREFIX}/clinics/${ctx.clinicId}/verification/${id}`; // snapshotted on completion (SEC-01)
    await this.prisma.medicalDocument.create({ data: { id, clinicId: ctx.clinicId, uploadedById: u.id, category: 'CLINIC_DOCUMENT', title: dto.title, source: 'CLINIC', verificationStatus: 'DRAFT', versions: { create: { version: 1, storageKey: key, fileName: dto.fileName, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes, checksumSha256: dto.checksumSha256.toLowerCase(), uploadedById: u.id } } } });
    return { document: { id }, version: 1, upload: await this.storage.createUpload(key, dto.mimeType, dto.sizeBytes) };
  }
  @Post('clinic/verification/documents/:documentId/versions/:version/complete') @HttpCode(200) @ClinicPermissions('clinic:settings.manage')
  async verificationDocComplete(@Clinic() ctx: ClinicContext, @Param('documentId', UUID) id: string, @Param('version', ParseIntPipe) version: number, @Body() _dto: CompleteUploadDto) {
    const v = await this.prisma.documentVersion.findFirst({ where: { documentId: id, version, document: { clinicId: ctx.clinicId, petId: null } } });
    if (!v) throw Errors.notFound('Document');
    await this.prisma.documentVersion.update({ where: { id: v.id }, data: { uploadStatus: 'PROCESSING' } });
    const status = await this.processing.process(v.id);
    return { uploadStatus: status, rejectReason: status === 'REJECTED' ? (await this.prisma.documentVersion.findUnique({ where: { id: v.id } }))?.rejectReason : null };
  }
  @Get('clinic/verification/documents/:documentId/download') @ClinicPermissions('clinic:settings.manage')
  async verificationDocDownload(@Clinic() ctx: ClinicContext, @Param('documentId', UUID) id: string) {
    const v = await this.prisma.documentVersion.findFirst({ where: { documentId: id, uploadStatus: 'AVAILABLE', document: { clinicId: ctx.clinicId, petId: null } }, orderBy: { version: 'desc' } });
    if (!v) throw Errors.notFound('Document');
    return this.storage.getDownloadUrl(v.storageKey, v.fileName, v.mimeType);
  }
  @Post('clinic/verification/submit') @HttpCode(200) @ClinicPermissions('clinic:settings.manage')
  submit(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext) { return this.svc.submitVerification(u, ctx); }

  @Post('clinic/branches') @ClinicPermissions('clinic:settings.manage') createBranch(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: BranchDto) { return this.svc.createBranch(u, ctx, d); }
  @Patch('clinic/branches/:id') @ClinicPermissions('clinic:settings.manage') updateBranch(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateBranchDto) { return this.svc.updateBranch(u, ctx, id, d); }
  @Put('clinic/branches/:id/opening-hours') @ClinicPermissions('clinic:settings.manage') hours(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: OpeningHoursDto) { return this.svc.setHours(ctx, id, d); }
  @Post('clinic/holidays') @ClinicPermissions('clinic:settings.manage') addHoliday(@Clinic() ctx: ClinicContext, @Body() d: HolidayDto) { return this.svc.addHoliday(ctx, d); }
  @Delete('clinic/holidays/:id') @ClinicPermissions('clinic:settings.manage') delHoliday(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string) { return this.svc.removeHoliday(ctx, id); }
  @Post('clinic/departments') @ClinicPermissions('clinic:settings.manage') addDept(@Clinic() ctx: ClinicContext, @Body() d: NameDto) { return this.svc.addDepartment(ctx, d.name); }
  @Delete('clinic/departments/:id') @ClinicPermissions('clinic:settings.manage') delDept(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string) { return this.svc.removeDepartment(ctx, id); }

  @Get('clinic/services') @ClinicPermissions() services(@Clinic() ctx: ClinicContext) { return this.svc.services(ctx); }
  @Post('clinic/services') @ClinicPermissions('clinic:services.manage', 'clinic:settings.manage') addService(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: ServiceDto) { return this.svc.createService(u, ctx, d); }
  @Patch('clinic/services/:id') @ClinicPermissions('clinic:services.manage', 'clinic:settings.manage') updService(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateServiceDto) { return this.svc.updateService(u, ctx, id, d); }

  @Get('clinic/staff') @ClinicPermissions('clinic:staff.manage', 'clinic:appointments.manage') staff(@Clinic() ctx: ClinicContext) { return this.svc.staff(ctx); }
  @SensitiveThrottle() @Post('clinic/staff') @ClinicPermissions('clinic:staff.manage') addStaff(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: StaffDto, @ReqMeta() m: RequestMeta) { return this.svc.addStaff(u, ctx, d, m); }
  @Patch('clinic/staff/:id') @ClinicPermissions('clinic:staff.manage') updStaff(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateStaffDto, @ReqMeta() m: RequestMeta) { return this.svc.updateStaff(u, ctx, id, d, m); }

  @Get('clinic/doctors') @ClinicPermissions() doctors(@Clinic() ctx: ClinicContext) { return this.svc.doctors(ctx); }
  @Post('clinic/doctors') @ClinicPermissions('clinic:doctors.manage') addDoctor(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Body() d: DoctorDto) { return this.svc.createDoctor(u, ctx, d); }
  @Patch('clinic/doctors/:id') @ClinicPermissions('clinic:doctors.manage') updDoctor(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: UpdateDoctorDto) { return this.svc.updateDoctor(u, ctx, id, d); }
  @Put('clinic/doctors/:id/schedule') @ClinicPermissions('clinic:doctors.manage') schedule(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: ScheduleDto) { return this.svc.setSchedule(u, ctx, id, d); }
  @Post('clinic/doctors/:id/leave') @ClinicPermissions('clinic:doctors.manage') leave(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: LeaveDto) { return this.svc.addLeave(ctx, id, d); }
  @Delete('clinic/doctors/:id/leave/:leaveId') @ClinicPermissions('clinic:doctors.manage') delLeave(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Param('leaveId', UUID) leaveId: string) { return this.svc.removeLeave(ctx, id, leaveId); }
  @Post('clinic/doctors/:id/credentials') @ClinicPermissions('clinic:doctors.manage') credential(@Clinic() ctx: ClinicContext, @Param('id', UUID) id: string, @Body() d: CredentialDto) { return this.svc.addCredential(ctx, id, d); }
}

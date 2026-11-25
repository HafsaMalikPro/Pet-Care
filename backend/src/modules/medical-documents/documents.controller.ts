import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { DocumentCategory } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import { Clinic, ClinicPermissions, CurrentUser, ReqMeta, RequestMeta, SensitiveThrottle } from '../../common/decorators';
import { DocumentsService } from './documents.service';

export class FileMetaDto {
  @ApiProperty() @IsString() @Length(1, 200) fileName: string;
  @ApiProperty({ enum: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic'] }) @IsString() mimeType: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(5 * 1024 * 1024 * 1024) sizeBytes: number;
  @ApiProperty({ description: 'SHA-256 hex digest computed by the client' }) @Matches(/^[a-fA-F0-9]{64}$/) checksumSha256: string;
}
export class InitDocumentDto extends FileMetaDto {
  @ApiProperty() @IsString() @Length(1, 160) title: string;
  @ApiProperty({ enum: DocumentCategory }) @IsEnum(DocumentCategory) category: DocumentCategory;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() medicalRecordId?: string;
}
class PartDto {
  @ApiProperty() @IsInt() @Min(1) partNumber: number;
  @ApiProperty() @IsString() etag: string;
}
export class CompleteUploadDto {
  @ApiPropertyOptional() @IsOptional() @IsString() uploadId?: string;
  @ApiPropertyOptional({ type: [PartDto] }) @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PartDto) parts?: PartDto[];
}

const UUID = new ParseUUIDPipe();

@ApiTags('Medical documents')
@Controller()
export class DocumentsController {
  constructor(private readonly docs: DocumentsService) {}

  @Get('pets/:petId/documents')
  list(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string, @Query('category') category?: DocumentCategory) {
    return this.docs.listForPet(u, petId, category);
  }

  @SensitiveThrottle() @Post('pets/:petId/documents')
  init(@CurrentUser() u: AuthUser, @Param('petId', UUID) petId: string, @Body() dto: InitDocumentDto, @ReqMeta() m: RequestMeta) {
    return this.docs.initForPet(u, petId, dto, m);
  }

  @Post('documents/:documentId/versions')
  version(@CurrentUser() u: AuthUser, @Param('documentId', UUID) id: string, @Body() dto: FileMetaDto) {
    return this.docs.newVersion(u, id, dto);
  }

  @Post('documents/:documentId/versions/:version/complete') @HttpCode(200)
  complete(@CurrentUser() u: AuthUser, @Param('documentId', UUID) id: string, @Param('version', ParseIntPipe) v: number, @Body() dto: CompleteUploadDto) {
    return this.docs.complete(u, id, v, dto.parts, dto.uploadId);
  }

  @Get('documents/:documentId')
  get(@CurrentUser() u: AuthUser, @Param('documentId', UUID) id: string) {
    return this.docs.get(u, id);
  }

  @Get('documents/:documentId/download')
  download(@CurrentUser() u: AuthUser, @Param('documentId', UUID) id: string, @Query('version') version?: string, @Query('disposition') disposition?: string) {
    return this.docs.download(u, id, version ? Number(version) : undefined, disposition !== 'attachment');
  }

  @Delete('documents/:documentId')
  remove(@CurrentUser() u: AuthUser, @Param('documentId', UUID) id: string, @ReqMeta() m: RequestMeta) {
    return this.docs.remove(u, id, m);
  }

  // ── Clinic-side (tenant-scoped) ──
  @Get('clinic/patients/:petId/documents') @ClinicPermissions('clinic:clinical.read')
  clinicList(@Clinic() ctx: ClinicContext, @Param('petId', UUID) petId: string) {
    return this.docs.listForClinic(ctx, petId);
  }

  @SensitiveThrottle() @Post('clinic/patients/:petId/documents') @ClinicPermissions('clinic:clinical.write', 'clinic:lab.process')
  clinicInit(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('petId', UUID) petId: string, @Body() dto: InitDocumentDto, @ReqMeta() m: RequestMeta) {
    return this.docs.initForClinic(u, ctx, petId, dto, m);
  }

  @Post('clinic/documents/:documentId/versions/:version/complete') @HttpCode(200) @ClinicPermissions('clinic:clinical.write', 'clinic:lab.process')
  clinicComplete(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('documentId', UUID) id: string, @Param('version', ParseIntPipe) v: number, @Body() dto: CompleteUploadDto) {
    return this.docs.complete(u, id, v, dto.parts, dto.uploadId, ctx);
  }

  @Get('clinic/documents/:documentId/download') @ClinicPermissions('clinic:clinical.read', 'clinic:lab.process')
  clinicDownload(@CurrentUser() u: AuthUser, @Clinic() ctx: ClinicContext, @Param('documentId', UUID) id: string, @Query('version') version?: string) {
    return this.docs.download(u, id, version ? Number(version) : undefined, true, ctx);
  }
}

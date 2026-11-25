import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ClinicVerificationStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthUser } from '../../common/authz/auth-user';
import { CurrentUser, ReqMeta, RequestMeta, RequirePermissions, RequireStepUp } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paginate, PaginationQueryDto, skipTake } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { NotificationService } from '../notifications/notification.service';

const TRANSITIONS: Record<string, { from: ClinicVerificationStatus[]; to: ClinicVerificationStatus }> = {
  START_REVIEW: { from: ['PENDING'], to: 'UNDER_REVIEW' },
  APPROVE: { from: ['UNDER_REVIEW'], to: 'VERIFIED' },
  REJECT: { from: ['UNDER_REVIEW', 'PENDING'], to: 'REJECTED' },
  SUSPEND: { from: ['VERIFIED'], to: 'SUSPENDED' },
  REINSTATE_REVIEW: { from: ['SUSPENDED', 'REJECTED'], to: 'UNDER_REVIEW' },
};

class VerificationActionDto {
  @ApiProperty({ enum: Object.keys(TRANSITIONS) }) @IsIn(Object.keys(TRANSITIONS)) action: keyof typeof TRANSITIONS;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
class CredentialActionDto {
  @ApiProperty({ enum: ['VERIFIED', 'REJECTED', 'EXPIRED'] }) @IsIn(['VERIFIED', 'REJECTED', 'EXPIRED']) status: 'VERIFIED' | 'REJECTED' | 'EXPIRED';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}
class ListDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() status?: ClinicVerificationStatus;
}

/** Clinic verification workflow (Part 6.2). Only authorized administrators can approve. */
@ApiTags('Admin · verification')
@Controller('admin')
export class ClinicVerificationController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly notifications: NotificationService, private readonly storage: StorageService) {}

  @Get('clinics') @RequirePermissions('platform:clinics.manage')
  async list(@Query() q: ListDto) {
    const where = { ...(q.status ? { verificationStatus: q.status } : {}), ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.clinic.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q), include: { branches: { where: { isMain: true }, select: { city: true } }, _count: { select: { doctors: true, appointments: true } } } }),
      this.prisma.clinic.count({ where }),
    ]);
    return paginate(rows.map((c) => ({ id: c.id, name: c.name, slug: c.slug, country: c.country, city: c.branches[0]?.city, verificationStatus: c.verificationStatus, isDemo: c.isDemo, createdAt: c.createdAt, doctors: c._count.doctors, appointments: c._count.appointments })), total, q);
  }

  @Get('clinics/:id') @RequirePermissions('platform:clinics.manage')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.prisma.clinic.findUnique({ where: { id }, include: { branches: true, verificationReviews: { orderBy: { createdAt: 'desc' } }, members: { where: { roles: { has: 'CLINIC_ADMIN' } }, include: { user: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } } } }, doctors: { include: { credentials: true } } } });
    if (!c) throw Errors.notFound('Clinic');
    const docs = await this.prisma.medicalDocument.findMany({ where: { clinicId: id, petId: null, category: 'CLINIC_DOCUMENT', deletedAt: null }, include: { versions: { where: { uploadStatus: 'AVAILABLE' }, orderBy: { version: 'desc' }, take: 1 } } });
    return { ...c, documents: await Promise.all(docs.map(async (d) => ({ id: d.id, title: d.title, url: d.versions[0] ? (await this.storage.getDownloadUrl(d.versions[0].storageKey, d.versions[0].fileName, d.versions[0].mimeType)).url : null }))) };
  }

  @Post('clinics/:id/verification') @HttpCode(200) @RequirePermissions('platform:clinics.verify') @RequireStepUp()
  async act(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VerificationActionDto, @ReqMeta() meta: RequestMeta) {
    const c = await this.prisma.clinic.findUnique({ where: { id } });
    if (!c) throw Errors.notFound('Clinic');
    const t = TRANSITIONS[dto.action];
    if (!t.from.includes(c.verificationStatus)) throw Errors.conflict('INVALID_TRANSITION', `Cannot ${dto.action.toLowerCase().replace('_', ' ')} a clinic that is ${c.verificationStatus.toLowerCase()}`);
    if ((dto.action === 'REJECT' || dto.action === 'SUSPEND') && !dto.notes) throw Errors.invalid('REASON_REQUIRED', 'Provide a reason');
    await this.prisma.$transaction([
      this.prisma.clinic.update({ where: { id }, data: { verificationStatus: t.to, verifiedAt: t.to === 'VERIFIED' ? new Date() : c.verifiedAt } }),
      this.prisma.clinicVerificationReview.create({ data: { clinicId: id, fromStatus: c.verificationStatus, toStatus: t.to, actorId: u.id, notes: dto.notes } }),
    ]);
    await this.audit.log({ actorId: u.id, action: `admin.clinic_${dto.action.toLowerCase()}`, entityType: 'clinic', entityId: id, clinicId: id, before: { status: c.verificationStatus }, after: { status: t.to, notes: dto.notes }, meta });
    const admins = await this.prisma.clinicMember.findMany({ where: { clinicId: id, status: 'ACTIVE', roles: { has: 'CLINIC_ADMIN' } }, select: { userId: true } });
    await this.notifications.notify({ userIds: admins.map((a) => a.userId), category: 'ACCOUNT', title: `Clinic verification: ${t.to.toLowerCase().replace('_', ' ')}`, body: `${c.name} is now ${t.to.toLowerCase().replace('_', ' ')}.${dto.notes ? ` Note: ${dto.notes}` : ''}`, link: '/clinic/settings', dedupeKey: `clinic-verification:${id}:${t.to}:${Date.now()}`, urgent: true });
    return { verificationStatus: t.to };
  }

  @Get('doctor-credentials') @RequirePermissions('platform:doctors.verify')
  credentials(@Query('status') status = 'PENDING') {
    return this.prisma.doctorCredential.findMany({ where: { status: status as 'PENDING' }, orderBy: { createdAt: 'asc' }, include: { doctor: { select: { id: true, displayName: true, clinic: { select: { id: true, name: true, country: true } } } } } });
  }

  @Post('doctor-credentials/:id') @HttpCode(200) @RequirePermissions('platform:doctors.verify') @RequireStepUp()
  async credential(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CredentialActionDto, @ReqMeta() meta: RequestMeta) {
    const cred = await this.prisma.doctorCredential.findUnique({ where: { id } });
    if (!cred) throw Errors.notFound('Credential');
    const updated = await this.prisma.doctorCredential.update({ where: { id }, data: { status: dto.status, reviewNotes: dto.notes, reviewedById: u.id, reviewedAt: new Date() } });
    await this.audit.log({ actorId: u.id, action: 'admin.doctor_credential_review', entityType: 'doctor_credential', entityId: id, before: { status: cred.status }, after: dto, meta });
    return updated;
  }
}

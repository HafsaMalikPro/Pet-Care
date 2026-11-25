import { Injectable } from '@nestjs/common';
import { Prisma, RoleCode } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { isValidTimeZone, toMinutes } from '../../common/utils/time';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { emailLayout, escapeHtml } from '../../infrastructure/email/email.service';
import { MailerService } from '../../infrastructure/email/mailer.service';
import { GeocodingService } from '../../infrastructure/maps/geocoding.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AuthCacheService } from '../permissions/auth-cache.service';
import { NotificationService } from '../notifications/notification.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { clinicSettings } from '../scheduling/clinic-settings';
import { BranchDto, ClinicSettingsDto, CredentialDto, DoctorDto, HolidayDto, LeaveDto, OpeningHoursDto, RegisterClinicDto, ScheduleDto, ServiceDto, StaffDto, UpdateBranchDto, UpdateClinicDto, UpdateDoctorDto, UpdateServiceDto, UpdateStaffDto } from './clinic.dto';

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60) || 'clinic';

/** Tenant-scoped clinic administration. Every query is filtered by the caller's clinic id. */
@Injectable()
export class ClinicAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly geocoding: GeocodingService,
    private readonly entitlements: EntitlementsService,
    private readonly mailer: MailerService,
    private readonly notifications: NotificationService,
    private readonly authCache: AuthCacheService,
  ) {}

  private assertTz(tz: string) {
    if (!isValidTimeZone(tz)) throw Errors.invalid('INVALID_TIMEZONE', 'Unknown timezone');
  }

  private async geocodeBranch(b: BranchDto | UpdateBranchDto) {
    if (b.latitude != null && b.longitude != null) return { latitude: b.latitude, longitude: b.longitude };
    if (!b.addressLine1 || !b.city) return {};
    const [hit] = await this.geocoding.search([b.addressLine1, b.city, b.postalCode, b.country].filter(Boolean).join(', '), 1);
    return hit ? { latitude: hit.latitude, longitude: hit.longitude } : {};
  }

  async register(user: AuthUser, dto: RegisterClinicDto, meta: RequestMeta) {
    if (!user.emailVerified) throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address before registering a clinic', 403);
    this.assertTz(dto.mainBranch.timezone);
    let slug = slugify(dto.name);
    if (await this.prisma.clinic.findUnique({ where: { slug } })) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const geo = await this.geocodeBranch(dto.mainBranch);
    const profile = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    const clinic = await this.prisma.$transaction(async (tx) => {
      const c = await tx.clinic.create({
        data: {
          slug, name: dto.name, legalName: dto.legalName, registrationNumber: dto.registrationNumber, country: dto.country, email: dto.email, phone: dto.phone,
          website: dto.website, description: dto.description, licenseInfo: dto.licenseInfo, responsibleVetName: dto.responsibleVetName, currency: dto.currency,
          createdById: user.id, verificationStatus: 'PENDING', settings: {},
          branches: { create: { ...dto.mainBranch, ...geo, isMain: true } },
        },
        include: { branches: true },
      });
      const branch = c.branches[0];
      for (let d = 0; d < 7; d++) await tx.clinicOpeningHours.create({ data: { branchId: branch.id, dayOfWeek: d, isClosed: d === 0, opensAt: d === 0 ? null : '09:00', closesAt: d === 0 ? null : '17:00' } });
      const roles: RoleCode[] = dto.iAmVeterinarian ? ['CLINIC_ADMIN', 'VETERINARIAN'] : ['CLINIC_ADMIN'];
      const member = await tx.clinicMember.create({ data: { clinicId: c.id, userId: user.id, roles, title: 'Clinic administrator' } });
      if (dto.iAmVeterinarian) await tx.doctor.create({ data: { clinicId: c.id, memberId: member.id, displayName: `Dr ${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim(), consultationTypes: ['IN_PERSON'], acceptsOnlineBooking: false } });
      await tx.clinicVerificationReview.create({ data: { clinicId: c.id, fromStatus: 'PENDING', toStatus: 'PENDING', actorId: user.id, notes: 'Clinic registered' } });
      return c;
    });
    await this.authCache.invalidateUser(user.id);
    await this.audit.log({ actorId: user.id, action: 'clinic.register', entityType: 'clinic', entityId: clinic.id, clinicId: clinic.id, meta });
    return { id: clinic.id, slug: clinic.slug, verificationStatus: clinic.verificationStatus };
  }

  async overview(ctx: ClinicContext) {
    const c = await this.prisma.clinic.findUniqueOrThrow({
      where: { id: ctx.clinicId },
      include: { branches: { include: { openingHours: { orderBy: { dayOfWeek: 'asc' } } }, orderBy: [{ isMain: 'desc' }, { name: 'asc' }] }, departments: true, holidays: { where: { date: { gte: new Date(new Date().toISOString().slice(0, 10)) } }, orderBy: { date: 'asc' } }, verificationReviews: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    const docs = await this.prisma.medicalDocument.findMany({ where: { clinicId: ctx.clinicId, petId: null, category: 'CLINIC_DOCUMENT', deletedAt: null }, select: { id: true, title: true, status: true, createdAt: true } });
    return { ...c, settings: clinicSettings(c.settings), verificationDocuments: docs, entitlements: await this.entitlements.clinic(ctx.clinicId), branches: c.branches.map((b) => ({ ...b, latitude: b.latitude?.toNumber() ?? null, longitude: b.longitude?.toNumber() ?? null })) };
  }

  async update(user: AuthUser, ctx: ClinicContext, dto: UpdateClinicDto, meta: RequestMeta) {
    const before = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    // Changing legal identity details of a verified clinic sends it back for review.
    const identityChanged = before.verificationStatus === 'VERIFIED' && ((dto.legalName && dto.legalName !== before.legalName) || (dto.registrationNumber && dto.registrationNumber !== before.registrationNumber));
    const c = await this.prisma.clinic.update({ where: { id: ctx.clinicId }, data: { ...dto, ...(identityChanged ? { verificationStatus: 'UNDER_REVIEW' } : {}) } });
    if (identityChanged) await this.prisma.clinicVerificationReview.create({ data: { clinicId: c.id, fromStatus: 'VERIFIED', toStatus: 'UNDER_REVIEW', actorId: user.id, notes: 'Legal details changed; re-verification required' } });
    await this.audit.log({ actorId: user.id, action: 'clinic.update', entityType: 'clinic', entityId: c.id, clinicId: c.id, before, after: dto, meta });
    return c;
  }

  async updateSettings(user: AuthUser, ctx: ClinicContext, dto: ClinicSettingsDto) {
    const c = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    const settings = { ...clinicSettings(c.settings), ...dto };
    await this.prisma.clinic.update({ where: { id: ctx.clinicId }, data: { settings: settings as unknown as Prisma.InputJsonValue } });
    await this.audit.log({ actorId: user.id, action: 'clinic.settings_update', entityType: 'clinic', entityId: ctx.clinicId, clinicId: ctx.clinicId, after: settings });
    return settings;
  }

  /** Moves a PENDING/REJECTED clinic into the admin review queue once required details and documents exist. */
  async submitVerification(user: AuthUser, ctx: ClinicContext) {
    const c = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    if (!['PENDING', 'REJECTED'].includes(c.verificationStatus)) throw Errors.conflict('INVALID_STATE', `Verification is ${c.verificationStatus.toLowerCase().replace('_', ' ')}`);
    const missing = [!c.legalName && 'legal business name', !c.registrationNumber && 'registration details', !c.responsibleVetName && 'responsible veterinarian'].filter(Boolean);
    const docs = await this.prisma.medicalDocument.count({ where: { clinicId: c.id, petId: null, category: 'CLINIC_DOCUMENT', status: 'AVAILABLE', deletedAt: null } });
    if (!docs) missing.push('at least one supporting document');
    if (missing.length) throw Errors.invalid('VERIFICATION_INCOMPLETE', `Please add: ${missing.join(', ')}`);
    await this.prisma.$transaction([
      this.prisma.clinic.update({ where: { id: c.id }, data: { verificationStatus: 'UNDER_REVIEW' } }),
      this.prisma.clinicVerificationReview.create({ data: { clinicId: c.id, fromStatus: c.verificationStatus, toStatus: 'UNDER_REVIEW', actorId: user.id, notes: 'Submitted for review by clinic' } }),
    ]);
    return { verificationStatus: 'UNDER_REVIEW' };
  }

  // ── Branches, hours, holidays, departments ──
  async createBranch(user: AuthUser, ctx: ClinicContext, dto: BranchDto) {
    this.assertTz(dto.timezone);
    const [ent, count] = await Promise.all([this.entitlements.clinic(ctx.clinicId), this.prisma.clinicBranch.count({ where: { clinicId: ctx.clinicId, isActive: true } })]);
    if (count >= ent.maxBranches) throw new AppError('PLAN_LIMIT_BRANCHES', `Your plan includes ${ent.maxBranches} branch(es). Upgrade to add more.`, 402);
    const b = await this.prisma.clinicBranch.create({ data: { ...dto, ...(await this.geocodeBranch(dto)), clinicId: ctx.clinicId } });
    for (let d = 0; d < 7; d++) await this.prisma.clinicOpeningHours.create({ data: { branchId: b.id, dayOfWeek: d, isClosed: d === 0, opensAt: d === 0 ? null : '09:00', closesAt: d === 0 ? null : '17:00' } });
    await this.audit.log({ actorId: user.id, action: 'clinic.branch_create', entityType: 'clinic_branch', entityId: b.id, clinicId: ctx.clinicId });
    return b;
  }

  private async branch(ctx: ClinicContext, id: string) {
    const b = await this.prisma.clinicBranch.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!b) throw Errors.notFound('Branch');
    return b;
  }

  async updateBranch(user: AuthUser, ctx: ClinicContext, id: string, dto: UpdateBranchDto) {
    const b = await this.branch(ctx, id);
    if (dto.timezone) this.assertTz(dto.timezone);
    if (dto.isActive === false && b.isMain) throw Errors.conflict('MAIN_BRANCH', 'The main branch cannot be deactivated');
    const addressChanged = dto.addressLine1 || dto.city || dto.postalCode;
    const geo = addressChanged ? await this.geocodeBranch({ ...b, ...dto, latitude: dto.latitude, longitude: dto.longitude } as UpdateBranchDto) : {};
    const updated = await this.prisma.clinicBranch.update({ where: { id }, data: { ...dto, ...geo } });
    await this.audit.log({ actorId: user.id, action: 'clinic.branch_update', entityType: 'clinic_branch', entityId: id, clinicId: ctx.clinicId, after: dto });
    return updated;
  }

  async setHours(ctx: ClinicContext, branchId: string, dto: OpeningHoursDto) {
    await this.branch(ctx, branchId);
    const days = new Set(dto.days.map((d) => d.dayOfWeek));
    if (days.size !== 7) throw Errors.invalid('INVALID_HOURS', 'Provide each day of the week once');
    for (const d of dto.days) {
      if (!d.isClosed && (!d.opensAt || !d.closesAt || toMinutes(d.opensAt) >= toMinutes(d.closesAt))) throw Errors.invalid('INVALID_HOURS', 'Opening time must be before closing time');
    }
    await this.prisma.$transaction(dto.days.map((d) => this.prisma.clinicOpeningHours.upsert({
      where: { branchId_dayOfWeek: { branchId, dayOfWeek: d.dayOfWeek } },
      update: { isClosed: d.isClosed, opensAt: d.isClosed ? null : d.opensAt, closesAt: d.isClosed ? null : d.closesAt },
      create: { branchId, dayOfWeek: d.dayOfWeek, isClosed: d.isClosed, opensAt: d.isClosed ? null : d.opensAt, closesAt: d.isClosed ? null : d.closesAt },
    })));
    return this.prisma.clinicOpeningHours.findMany({ where: { branchId }, orderBy: { dayOfWeek: 'asc' } });
  }

  async addHoliday(ctx: ClinicContext, dto: HolidayDto) {
    if (dto.branchId) await this.branch(ctx, dto.branchId);
    return this.prisma.clinicHoliday.create({ data: { clinicId: ctx.clinicId, branchId: dto.branchId, date: new Date(dto.date.slice(0, 10)), name: dto.name } });
  }
  async removeHoliday(ctx: ClinicContext, id: string) {
    const r = await this.prisma.clinicHoliday.deleteMany({ where: { id, clinicId: ctx.clinicId } });
    if (!r.count) throw Errors.notFound('Holiday');
    return { deleted: true };
  }
  addDepartment(ctx: ClinicContext, name: string) {
    return this.prisma.clinicDepartment.create({ data: { clinicId: ctx.clinicId, name } });
  }
  async removeDepartment(ctx: ClinicContext, id: string) {
    const r = await this.prisma.clinicDepartment.deleteMany({ where: { id, clinicId: ctx.clinicId } });
    if (!r.count) throw Errors.notFound('Department');
    return { deleted: true };
  }

  // ── Services & prices ──
  services(ctx: ClinicContext) {
    return this.prisma.clinicService.findMany({ where: { clinicId: ctx.clinicId }, orderBy: [{ isActive: 'desc' }, { category: 'asc' }, { name: 'asc' }] });
  }
  async createService(user: AuthUser, ctx: ClinicContext, dto: ServiceDto) {
    const s = await this.prisma.clinicService.create({ data: { ...dto, clinicId: ctx.clinicId } });
    await this.audit.log({ actorId: user.id, action: 'clinic.service_create', entityType: 'clinic_service', entityId: s.id, clinicId: ctx.clinicId, after: dto });
    return s;
  }
  async updateService(user: AuthUser, ctx: ClinicContext, id: string, dto: UpdateServiceDto) {
    const before = await this.prisma.clinicService.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!before) throw Errors.notFound('Service');
    const s = await this.prisma.clinicService.update({ where: { id }, data: dto });
    await this.audit.log({ actorId: user.id, action: 'clinic.service_update', entityType: 'clinic_service', entityId: id, clinicId: ctx.clinicId, before, after: dto });
    return s;
  }

  // ── Staff ──
  async staff(ctx: ClinicContext) {
    const rows = await this.prisma.clinicMember.findMany({ where: { clinicId: ctx.clinicId }, include: { user: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } }, branch: { select: { id: true, name: true } }, doctor: { select: { id: true, displayName: true } } }, orderBy: [{ status: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((m) => ({ id: m.id, userId: m.userId, email: m.user.email, name: m.user.profile ? `${m.user.profile.firstName} ${m.user.profile.lastName}` : m.user.email, roles: m.roles, title: m.title, status: m.status, branch: m.branch, doctor: m.doctor, createdAt: m.createdAt }));
  }

  async addStaff(user: AuthUser, ctx: ClinicContext, dto: StaffDto, meta: RequestMeta) {
    if (dto.branchId) await this.branch(ctx, dto.branchId);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    const target = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!target || target.status !== 'ACTIVE') {
      const url = `${process.env.APP_URL ?? 'http://localhost:3000'}/register`;
      await this.mailer.send({ to: dto.email, subject: `${clinic.name} invited you to PetCare`, text: `${clinic.name} would like to add you to their team on PetCare. Create a free account with this email address (${dto.email}), then ask your clinic administrator to add you again.\n${url}`, html: emailLayout(`Join ${clinic.name} on PetCare`, `<p>${escapeHtml(clinic.name)} would like to add you to their clinic team. Create a free PetCare account using <strong>${escapeHtml(dto.email)}</strong>, then ask your administrator to add you.</p>`, { label: 'Create account', url }) });
      throw new AppError('USER_NOT_REGISTERED', 'No PetCare account uses this email yet. We emailed them an invitation to sign up. Add them again once they have registered.', 404);
    }
    if (dto.roles.includes('VETERINARIAN')) {
      const ent = await this.entitlements.clinic(ctx.clinicId);
      const vets = await this.prisma.doctor.count({ where: { clinicId: ctx.clinicId, isActive: true } });
      if (vets >= ent.maxDoctors) throw new AppError('PLAN_LIMIT_DOCTORS', `Your plan includes up to ${ent.maxDoctors} doctors. Upgrade to add more.`, 402);
    }
    const existing = await this.prisma.clinicMember.findUnique({ where: { clinicId_userId: { clinicId: ctx.clinicId, userId: target.id } } });
    if (existing?.status === 'ACTIVE') throw Errors.conflict('ALREADY_MEMBER', 'This person is already on your team');
    const profile = await this.prisma.userProfile.findUnique({ where: { userId: target.id } });
    const member = await this.prisma.$transaction(async (tx) => {
      const m = existing
        ? await tx.clinicMember.update({ where: { id: existing.id }, data: { roles: dto.roles, branchId: dto.branchId ?? null, title: dto.title, status: 'ACTIVE' } })
        : await tx.clinicMember.create({ data: { clinicId: ctx.clinicId, userId: target.id, roles: dto.roles, branchId: dto.branchId, title: dto.title } });
      if (dto.roles.includes('VETERINARIAN') && !(await tx.doctor.findUnique({ where: { memberId: m.id } }))) {
        await tx.doctor.create({ data: { clinicId: ctx.clinicId, memberId: m.id, displayName: `Dr ${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim(), consultationTypes: ['IN_PERSON'], acceptsOnlineBooking: false } });
      }
      return m;
    });
    await this.notifications.notify({ userIds: [target.id], category: 'ACCOUNT', title: `You were added to ${clinic.name}`, body: `Roles: ${dto.roles.map((r) => r.toLowerCase().replace(/_/g, ' ')).join(', ')}. Switch to the clinic workspace from the menu.`, link: `/clinic/dashboard?clinic=${ctx.clinicId}`, dedupeKey: `staff-added:${member.id}:${Date.now()}` });
    await this.authCache.invalidateUser(target.id);
    await this.audit.log({ actorId: user.id, action: 'clinic.staff_add', entityType: 'clinic_member', entityId: member.id, clinicId: ctx.clinicId, after: { email: dto.email, roles: dto.roles }, meta });
    return member;
  }

  async updateStaff(user: AuthUser, ctx: ClinicContext, memberId: string, dto: UpdateStaffDto, meta: RequestMeta) {
    const m = await this.prisma.clinicMember.findFirst({ where: { id: memberId, clinicId: ctx.clinicId } });
    if (!m) throw Errors.notFound('Staff member');
    if (dto.branchId) await this.branch(ctx, dto.branchId);
    const removingAdmin = (dto.roles && m.roles.includes('CLINIC_ADMIN') && !dto.roles.includes('CLINIC_ADMIN')) || (dto.status === 'DISABLED' && m.roles.includes('CLINIC_ADMIN'));
    if (removingAdmin) {
      const admins = await this.prisma.clinicMember.count({ where: { clinicId: ctx.clinicId, status: 'ACTIVE', roles: { has: 'CLINIC_ADMIN' }, id: { not: m.id } } });
      if (!admins) throw Errors.conflict('LAST_CLINIC_ADMIN', 'A clinic must keep at least one active administrator');
    }
    const updated = await this.prisma.clinicMember.update({ where: { id: m.id }, data: { roles: dto.roles, branchId: dto.branchId === undefined ? undefined : dto.branchId, title: dto.title, status: dto.status } });
    if (dto.status === 'DISABLED') await this.prisma.doctor.updateMany({ where: { memberId: m.id }, data: { isActive: false } });
    await this.authCache.invalidateUser(m.userId);
    await this.audit.log({ actorId: user.id, action: 'clinic.staff_update', entityType: 'clinic_member', entityId: m.id, clinicId: ctx.clinicId, before: { roles: m.roles, status: m.status }, after: dto, meta });
    return updated;
  }

  // ── Doctors, schedules, leave, credentials ──
  async doctors(ctx: ClinicContext) {
    return this.prisma.doctor.findMany({ where: { clinicId: ctx.clinicId }, include: { specializations: true, credentials: { orderBy: { createdAt: 'desc' } }, schedules: { include: { branch: { select: { id: true, name: true } } }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] }, leaves: { where: { endAt: { gt: new Date() } }, orderBy: { startAt: 'asc' } }, member: { select: { userId: true, user: { select: { email: true } } } } }, orderBy: [{ isActive: 'desc' }, { displayName: 'asc' }] });
  }

  private async doctor(ctx: ClinicContext, id: string) {
    const d = await this.prisma.doctor.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!d) throw Errors.notFound('Doctor');
    return d;
  }

  async createDoctor(user: AuthUser, ctx: ClinicContext, dto: DoctorDto) {
    const ent = await this.entitlements.clinic(ctx.clinicId);
    if ((await this.prisma.doctor.count({ where: { clinicId: ctx.clinicId, isActive: true } })) >= ent.maxDoctors) throw new AppError('PLAN_LIMIT_DOCTORS', `Your plan includes up to ${ent.maxDoctors} doctors.`, 402);
    if (dto.memberId && !(await this.prisma.clinicMember.count({ where: { id: dto.memberId, clinicId: ctx.clinicId } }))) throw Errors.notFound('Staff member');
    const { specializations, ...rest } = dto;
    const d = await this.prisma.doctor.create({ data: { ...rest, clinicId: ctx.clinicId, consultationTypes: dto.consultationTypes ?? ['IN_PERSON'], specializations: { create: [...new Set(specializations ?? [])].map((name) => ({ name })) } } });
    await this.audit.log({ actorId: user.id, action: 'clinic.doctor_create', entityType: 'doctor', entityId: d.id, clinicId: ctx.clinicId });
    return d;
  }

  async updateDoctor(user: AuthUser, ctx: ClinicContext, id: string, dto: UpdateDoctorDto) {
    await this.doctor(ctx, id);
    const { specializations, ...rest } = dto;
    const d = await this.prisma.$transaction(async (tx) => {
      if (specializations) {
        await tx.doctorSpecialization.deleteMany({ where: { doctorId: id } });
        await tx.doctorSpecialization.createMany({ data: [...new Set(specializations)].map((name) => ({ doctorId: id, name })) });
      }
      return tx.doctor.update({ where: { id }, data: rest });
    });
    await this.audit.log({ actorId: user.id, action: 'clinic.doctor_update', entityType: 'doctor', entityId: id, clinicId: ctx.clinicId, after: dto });
    return d;
  }

  async setSchedule(user: AuthUser, ctx: ClinicContext, doctorId: string, dto: ScheduleDto) {
    await this.doctor(ctx, doctorId);
    const branchIds = [...new Set(dto.rows.map((r) => r.branchId))];
    if (branchIds.length && (await this.prisma.clinicBranch.count({ where: { id: { in: branchIds }, clinicId: ctx.clinicId } })) !== branchIds.length) throw Errors.invalid('INVALID_BRANCH', 'Unknown branch');
    for (const r of dto.rows) {
      if (toMinutes(r.startTime) >= toMinutes(r.endTime)) throw Errors.invalid('INVALID_SCHEDULE', 'Start time must be before end time');
      if ((r.breakStart && !r.breakEnd) || (!r.breakStart && r.breakEnd)) throw Errors.invalid('INVALID_SCHEDULE', 'Breaks need a start and an end');
      if (r.breakStart && r.breakEnd && (toMinutes(r.breakStart) >= toMinutes(r.breakEnd) || toMinutes(r.breakStart) < toMinutes(r.startTime) || toMinutes(r.breakEnd) > toMinutes(r.endTime))) throw Errors.invalid('INVALID_SCHEDULE', 'Break must be inside working hours');
    }
    // A doctor cannot be scheduled in two places at once.
    for (const a of dto.rows) for (const b of dto.rows) if (a !== b && a.dayOfWeek === b.dayOfWeek && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime)) throw Errors.invalid('OVERLAPPING_SCHEDULE', 'Schedule blocks overlap on the same day');
    await this.prisma.$transaction([
      this.prisma.doctorSchedule.deleteMany({ where: { doctorId } }),
      this.prisma.doctorSchedule.createMany({ data: dto.rows.map((r) => ({ ...r, doctorId, slotMinutes: r.slotMinutes ?? 15 })) }),
    ]);
    await this.audit.log({ actorId: user.id, action: 'clinic.doctor_schedule_set', entityType: 'doctor', entityId: doctorId, clinicId: ctx.clinicId, after: dto.rows });
    return this.prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] });
  }

  async addLeave(ctx: ClinicContext, doctorId: string, dto: LeaveDto) {
    await this.doctor(ctx, doctorId);
    const startAt = new Date(dto.startAt), endAt = new Date(dto.endAt);
    if (endAt <= startAt) throw Errors.invalid('INVALID_LEAVE', 'Leave must end after it starts');
    const conflicts = await this.prisma.appointment.count({ where: { doctorId, status: { in: ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'] }, startAt: { lt: endAt }, endAt: { gt: startAt } } });
    const leave = await this.prisma.doctorLeave.create({ data: { doctorId, startAt, endAt, reason: dto.reason } });
    return { leave, conflictingAppointments: conflicts };
  }
  async removeLeave(ctx: ClinicContext, doctorId: string, id: string) {
    await this.doctor(ctx, doctorId);
    const r = await this.prisma.doctorLeave.deleteMany({ where: { id, doctorId } });
    if (!r.count) throw Errors.notFound('Leave');
    return { deleted: true };
  }
  async addCredential(ctx: ClinicContext, doctorId: string, dto: CredentialDto) {
    await this.doctor(ctx, doctorId);
    // Credentials are never shown as verified until a platform administrator verifies them (Part 6.3).
    return this.prisma.doctorCredential.create({ data: { ...dto, doctorId, validUntil: dto.validUntil ? new Date(dto.validUntil) : null, status: 'PENDING' } });
  }
}

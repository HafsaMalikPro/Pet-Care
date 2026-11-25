import { Injectable } from '@nestjs/common';
import { Prisma, ReviewStatus } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { AccessService } from '../permissions/access.service';

const AUTO_MODERATION_REPORTS = 3;

/** Verified, appointment-based reviews (Part 17). Clinics respond; only platform moderators can hide or remove. */
@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly audit: AuditService) {}

  private async recompute(tx: Tx, clinicId: string, doctorId?: string | null) {
    const c = await tx.review.aggregate({ where: { clinicId, status: 'PUBLISHED' }, _avg: { rating: true }, _count: true });
    await tx.clinic.update({ where: { id: clinicId }, data: { ratingAverage: c._avg.rating ?? 0, ratingCount: c._count } });
    if (doctorId) {
      const d = await tx.review.aggregate({ where: { doctorId, status: 'PUBLISHED' }, _avg: { rating: true }, _count: true });
      await tx.doctor.update({ where: { id: doctorId }, data: { ratingAverage: d._avg.rating ?? 0, ratingCount: d._count } });
    }
  }

  async create(user: AuthUser, appointmentId: string, dto: { rating: number; title?: string; body: string; rateDoctor?: boolean }, meta: RequestMeta) {
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, include: { review: true } });
    if (!a) throw Errors.notFound('Appointment');
    await this.access.assertPet(user, a.petId, 'BOOK_APPOINTMENTS');
    if (a.status !== 'COMPLETED') throw Errors.conflict('NOT_ELIGIBLE', 'You can review a clinic after a completed appointment');
    if (a.review) throw Errors.conflict('ALREADY_REVIEWED', 'You already reviewed this appointment');
    if (a.completedAt && a.completedAt < new Date(Date.now() - 180 * 86_400_000)) throw Errors.conflict('REVIEW_WINDOW_CLOSED', 'Reviews can be left within 6 months of the visit');
    const recent = await this.prisma.review.count({ where: { authorId: user.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    if (recent >= 5) throw new AppError('RATE_LIMITED', 'Too many reviews today', 429);
    if (!Number.isInteger(dto.rating) || dto.rating < 1 || dto.rating > 5) throw Errors.invalid('INVALID_RATING', 'Rating must be 1–5');
    const review = await this.prisma.$transaction(async (tx) => {
      const r = await tx.review.create({ data: { authorId: user.id, clinicId: a.clinicId, doctorId: dto.rateDoctor === false ? null : a.doctorId, serviceId: a.serviceId, appointmentId: a.id, rating: dto.rating, title: dto.title, body: dto.body, isVerifiedAppointment: true, status: 'PUBLISHED' } });
      await this.recompute(tx, a.clinicId, r.doctorId);
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'review.create', entityType: 'review', entityId: review.id, clinicId: a.clinicId, meta });
    return review;
  }

  async report(user: AuthUser, reviewId: string, reason: string) {
    const r = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!r || r.status === 'REMOVED') throw Errors.notFound('Review');
    try {
      await this.prisma.reviewReport.create({ data: { reviewId, reporterId: user.id, reason } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw Errors.conflict('ALREADY_REPORTED', 'You already reported this review');
      throw e;
    }
    const open = await this.prisma.reviewReport.count({ where: { reviewId, status: 'OPEN' } });
    if (open >= AUTO_MODERATION_REPORTS && r.status === 'PUBLISHED') {
      await this.prisma.$transaction(async (tx) => { await tx.review.update({ where: { id: reviewId }, data: { status: 'PENDING_MODERATION' } }); await this.recompute(tx, r.clinicId, r.doctorId); });
    }
    return { reported: true };
  }

  async clinicList(ctx: ClinicContext, q: { page: number; pageSize: number }) {
    const where = { clinicId: ctx.clinicId, status: { in: ['PUBLISHED', 'PENDING_MODERATION'] as ReviewStatus[] } };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { author: { select: { profile: { select: { firstName: true } } } }, doctor: { select: { displayName: true } }, service: { select: { name: true } }, _count: { select: { reports: true } } } }),
      this.prisma.review.count({ where }),
    ]);
    return paginate(rows.map((r) => ({ ...r, author: r.author.profile?.firstName ?? 'Pet owner' })), total, q);
  }

  async respond(user: AuthUser, ctx: ClinicContext, id: string, response: string, meta: RequestMeta) {
    const r = await this.prisma.review.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!r) throw Errors.notFound('Review');
    await this.audit.log({ actorId: user.id, action: 'review.respond', entityType: 'review', entityId: id, clinicId: ctx.clinicId, meta });
    return this.prisma.review.update({ where: { id }, data: { clinicResponse: response, clinicRespondedAt: new Date() } });
  }

  /** Clinics may flag reviews for moderation but can never delete them (Part 17). */
  async clinicFlag(user: AuthUser, ctx: ClinicContext, id: string, reason: string) {
    const r = await this.prisma.review.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!r) throw Errors.notFound('Review');
    return this.report(user, id, `[Clinic] ${reason}`);
  }

  async adminList(q: { status?: ReviewStatus; page: number; pageSize: number }) {
    const where: Prisma.ReviewWhereInput = q.status ? { status: q.status } : { OR: [{ status: 'PENDING_MODERATION' }, { reports: { some: { status: 'OPEN' } } }] };
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { clinic: { select: { name: true } }, author: { select: { email: true } }, reports: { orderBy: { createdAt: 'desc' } } } }),
      this.prisma.review.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  async moderate(user: AuthUser, id: string, dto: { action: 'PUBLISH' | 'HIDE' | 'REMOVE'; note?: string }, meta: RequestMeta) {
    const r = await this.prisma.review.findUnique({ where: { id } });
    if (!r) throw Errors.notFound('Review');
    const status: ReviewStatus = dto.action === 'PUBLISH' ? 'PUBLISHED' : dto.action === 'HIDE' ? 'HIDDEN' : 'REMOVED';
    await this.prisma.$transaction(async (tx) => {
      await tx.review.update({ where: { id }, data: { status, moderatedById: user.id, moderationNote: dto.note } });
      await tx.reviewReport.updateMany({ where: { reviewId: id, status: 'OPEN' }, data: { status: dto.action === 'PUBLISH' ? 'DISMISSED' : 'RESOLVED', resolvedById: user.id, resolution: dto.note } });
      await this.recompute(tx, r.clinicId, r.doctorId);
    });
    await this.audit.log({ actorId: user.id, action: `admin.review_${dto.action.toLowerCase()}`, entityType: 'review', entityId: id, clinicId: r.clinicId, before: { status: r.status }, after: { status, note: dto.note }, meta });
    return { status };
  }
}

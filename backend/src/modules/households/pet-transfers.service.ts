import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { emailLayout, escapeHtml } from '../../infrastructure/email/email.service';
import { MailerService } from '../../infrastructure/email/mailer.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';

const TRANSFER_DAYS = 14;
const ACTIVE_APPOINTMENT = ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'CHECKED_IN', 'IN_PROGRESS'] as const;

/**
 * Pet ownership transfer (breeders, rescues, rehoming — GAP-10).
 * - Only the primary owner can start a transfer; the recipient accepts with their own verified account.
 * - The pet's full medical history moves with it (records belong to the pet, not the owner).
 * - On acceptance every household grant and care assignment for the pet ends; clinic consents are revoked
 *   unless the sender chose to keep them; the sender loses access (they can export the passport beforehand).
 * - Blocked while the pet has upcoming appointments, so clinics never see an owner change mid-booking.
 */
@Injectable()
export class PetTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
    private readonly mailer: MailerService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private async expireStale() {
    await this.prisma.petTransfer.updateMany({ where: { status: 'PENDING', expiresAt: { lt: new Date() } }, data: { status: 'EXPIRED' } });
  }

  private safe<T extends { tokenHash: string }>(t: T) {
    const { tokenHash: _t, ...rest } = t;
    return rest;
  }

  async start(user: AuthUser, petId: string, dto: { email: string; message?: string; keepClinicAccess?: boolean }, meta: RequestMeta) {
    const pet = await this.prisma.pet.findUnique({ where: { id: petId }, include: { species: { select: { name: true } } } });
    if (!pet) throw Errors.notFound('Pet');
    if (pet.primaryOwnerId !== user.id) {
      const canSee = await this.prisma.householdMember.findFirst({ where: { householdId: pet.householdId, userId: user.id, status: 'ACTIVE' } });
      if (!canSee) throw Errors.notFound('Pet');
      throw Errors.forbidden('Only the primary owner can transfer this pet');
    }
    if (pet.status !== 'ACTIVE') throw Errors.conflict('PET_NOT_ACTIVE', 'Restore the pet before transferring it');
    if (pet.isDemo) throw Errors.conflict('DEMO_PET', 'Demo pets cannot be transferred');
    const email = dto.email.trim().toLowerCase();
    if (email === user.email.toLowerCase()) throw Errors.invalid('SELF_TRANSFER', 'You already own this pet');
    await this.expireStale();
    if (await this.prisma.petTransfer.findFirst({ where: { petId, status: 'PENDING' } })) throw Errors.conflict('TRANSFER_PENDING', 'A transfer for this pet is already pending. Cancel it first.');
    const upcoming = await this.prisma.appointment.count({ where: { petId, status: { in: [...ACTIVE_APPOINTMENT] }, endAt: { gt: new Date() } } });
    if (upcoming) throw Errors.conflict('UPCOMING_APPOINTMENTS', `Cancel or complete ${pet.name}’s ${upcoming} upcoming appointment${upcoming > 1 ? 's' : ''} before transferring ownership`);
    const recipient = await this.prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });
    const token = randomToken(32);
    const t = await this.prisma.petTransfer.create({ data: { petId, fromUserId: user.id, toEmail: email, toUserId: recipient?.status === 'ACTIVE' ? recipient.id : null, tokenHash: sha256(token), message: dto.message?.trim() || null, keepClinicAccess: Boolean(dto.keepClinicAccess), expiresAt: new Date(Date.now() + TRANSFER_DAYS * 86_400_000) } });
    const sender = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    const who = sender ? `${sender.firstName} ${sender.lastName}` : 'A PetCare user';
    const url = `${process.env.APP_URL ?? 'http://localhost:3000'}/transfers/accept?token=${encodeURIComponent(token)}`;
    await this.mailer.send({
      to: email,
      subject: `${who} wants to transfer ${pet.name} to you on PetCare`,
      text: `${who} would like to transfer ownership of ${pet.name} (${pet.species.name}) to you, including ${pet.name}’s medical history.${t.message ? `\n\nMessage: ${t.message}` : ''}\n\nReview and accept: ${url}\nThis link expires in ${TRANSFER_DAYS} days.`,
      html: emailLayout(`Accept ${pet.name}?`, `<p>${escapeHtml(who)} would like to transfer ownership of <strong>${escapeHtml(pet.name)}</strong> (${escapeHtml(pet.species.name)}) to you, including the medical history.</p>${t.message ? `<p><em>“${escapeHtml(t.message)}”</em></p>` : ''}<p>The link expires in ${TRANSFER_DAYS} days.</p>`, { label: 'Review transfer', url }),
    });
    if (t.toUserId) await this.notifications.notify({ userIds: [t.toUserId], category: 'ACCOUNT', title: `${who} wants to transfer ${pet.name} to you`, body: 'Review the transfer to accept or decline.', link: '/pets?transfers=1', dedupeKey: `pet-transfer:${t.id}` });
    await this.audit.log({ actorId: user.id, action: 'pet.transfer_start', entityType: 'pet', entityId: petId, metadata: { toEmail: email, keepClinicAccess: t.keepClinicAccess }, meta });
    return this.safe(t);
  }

  async forPet(user: AuthUser, petId: string) {
    const pet = await this.prisma.pet.findUnique({ where: { id: petId }, select: { primaryOwnerId: true } });
    if (!pet || pet.primaryOwnerId !== user.id) throw Errors.notFound('Pet');
    await this.expireStale();
    const rows = await this.prisma.petTransfer.findMany({ where: { petId }, orderBy: { createdAt: 'desc' }, take: 10 });
    return rows.map((r) => this.safe(r));
  }

  async cancel(user: AuthUser, id: string, meta: RequestMeta) {
    const t = await this.prisma.petTransfer.findUnique({ where: { id } });
    if (!t || t.fromUserId !== user.id) throw Errors.notFound('Transfer');
    if (t.status !== 'PENDING') throw Errors.conflict('TRANSFER_CLOSED', 'This transfer is no longer pending');
    await this.prisma.petTransfer.update({ where: { id }, data: { status: 'CANCELLED', respondedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'pet.transfer_cancel', entityType: 'pet', entityId: t.petId, meta });
    return { cancelled: true };
  }

  async incoming(user: AuthUser) {
    await this.expireStale();
    const rows = await this.prisma.petTransfer.findMany({ where: { toEmail: user.email.toLowerCase(), status: 'PENDING' }, orderBy: { createdAt: 'desc' }, include: { pet: { select: { id: true, name: true, dateOfBirth: true, species: { select: { name: true } }, breed: { select: { name: true } } } } } });
    const senders = await this.prisma.userProfile.findMany({ where: { userId: { in: rows.map((r) => r.fromUserId) } }, select: { userId: true, firstName: true, lastName: true } });
    return rows.map((r) => ({ ...this.safe(r), from: senders.find((s) => s.userId === r.fromUserId) ?? null }));
  }

  async preview(token: string) {
    await this.expireStale();
    const t = await this.prisma.petTransfer.findUnique({ where: { tokenHash: sha256(token) }, include: { pet: { select: { name: true, dateOfBirth: true, species: { select: { name: true } }, breed: { select: { name: true } } } } } });
    if (!t || t.status !== 'PENDING') throw Errors.badRequest('TRANSFER_INVALID', 'This transfer link is no longer valid');
    const from = await this.prisma.userProfile.findUnique({ where: { userId: t.fromUserId }, select: { firstName: true, lastName: true } });
    return { id: t.id, toEmail: t.toEmail, message: t.message, expiresAt: t.expiresAt, keepClinicAccess: t.keepClinicAccess, pet: { name: t.pet.name, species: t.pet.species.name, breed: t.pet.breed?.name ?? null, dateOfBirth: t.pet.dateOfBirth }, from: from ? `${from.firstName} ${from.lastName}` : null };
  }

  private async load(user: AuthUser, ref: { id?: string; token?: string }) {
    await this.expireStale();
    const t = ref.token ? await this.prisma.petTransfer.findUnique({ where: { tokenHash: sha256(ref.token) } }) : await this.prisma.petTransfer.findUnique({ where: { id: ref.id! } });
    if (!t || (ref.id && t.toEmail.toLowerCase() !== user.email.toLowerCase())) throw Errors.notFound('Transfer');
    if (t.status !== 'PENDING') throw Errors.badRequest('TRANSFER_INVALID', 'This transfer is no longer pending');
    if (t.toEmail.toLowerCase() !== user.email.toLowerCase()) throw Errors.forbidden(`This transfer was sent to ${t.toEmail}. Sign in with that account to respond.`);
    return t;
  }

  async accept(user: AuthUser, ref: { id?: string; token?: string }, meta: RequestMeta) {
    const t = await this.load(user, ref);
    if (!user.emailVerified) throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address before accepting a pet', 403);
    await this.entitlements.assertCanAddPet(user.id);
    const upcoming = await this.prisma.appointment.count({ where: { petId: t.petId, status: { in: [...ACTIVE_APPOINTMENT] }, endAt: { gt: new Date() } } });
    if (upcoming) throw Errors.conflict('UPCOMING_APPOINTMENTS', 'The pet has upcoming appointments booked by the current owner. Ask them to cancel those first.');
    const pet = await this.prisma.$transaction(async (tx) => {
      // Re-check inside the transaction so a cancel/second accept can't race us.
      const fresh = await tx.petTransfer.updateMany({ where: { id: t.id, status: 'PENDING' }, data: { status: 'ACCEPTED', toUserId: user.id, respondedAt: new Date() } });
      if (!fresh.count) throw Errors.conflict('TRANSFER_CLOSED', 'This transfer is no longer pending');
      const before = await tx.pet.findUniqueOrThrow({ where: { id: t.petId } });
      if (before.primaryOwnerId !== t.fromUserId) throw Errors.conflict('OWNER_CHANGED', 'The pet’s owner has changed since this transfer was created');
      let household = await tx.household.findFirst({ where: { createdById: user.id, members: { some: { userId: user.id, role: 'PET_OWNER', status: 'ACTIVE' } } }, orderBy: { createdAt: 'asc' } });
      if (!household) {
        const profile = await tx.userProfile.findUnique({ where: { userId: user.id } });
        household = await tx.household.create({ data: { name: `${profile?.firstName ?? 'My'}'s household`, createdById: user.id, members: { create: { userId: user.id, role: 'PET_OWNER' } } } });
      }
      const now = new Date();
      await tx.petAccessPermission.updateMany({ where: { petId: t.petId, revokedAt: null }, data: { revokedAt: now } });
      await tx.careAssignment.updateMany({ where: { petId: t.petId, active: true }, data: { active: false } });
      if (!t.keepClinicAccess) await tx.medicalRecordAccess.updateMany({ where: { petId: t.petId, revokedAt: null }, data: { revokedAt: now } });
      // Drop the pet from the old household's pending invitations.
      const invites = await tx.householdInvitation.findMany({ where: { householdId: before.householdId, status: 'PENDING', petIds: { has: t.petId } } });
      for (const i of invites) {
        const petIds = i.petIds.filter((p) => p !== t.petId);
        await tx.householdInvitation.update({ where: { id: i.id }, data: petIds.length || i.role === 'PET_OWNER' ? { petIds } : { petIds, status: 'REVOKED' } });
      }
      // Links the previous owner shared with outside vets end with their ownership.
      await tx.petShareLink.updateMany({ where: { petId: t.petId, revokedAt: null }, data: { revokedAt: new Date() } });
      return tx.pet.update({ where: { id: t.petId }, data: { primaryOwnerId: user.id, householdId: household.id } });
    });
    const recipient = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    await this.notifications.notify({ userIds: [t.fromUserId], category: 'ACCOUNT', title: `${pet.name} has a new owner`, body: `${recipient?.firstName ?? 'The recipient'} accepted the transfer. ${pet.name} no longer appears in your account.`, dedupeKey: `pet-transfer-accepted:${t.id}` });
    await this.audit.log({ actorId: user.id, action: 'pet.transfer_accept', entityType: 'pet', entityId: t.petId, before: { primaryOwnerId: t.fromUserId }, after: { primaryOwnerId: user.id, householdId: pet.householdId }, metadata: { transferId: t.id, keepClinicAccess: t.keepClinicAccess }, meta });
    return { petId: pet.id };
  }

  async decline(user: AuthUser, ref: { id?: string; token?: string }, meta: RequestMeta) {
    const t = await this.load(user, ref);
    await this.prisma.petTransfer.update({ where: { id: t.id }, data: { status: 'DECLINED', toUserId: user.id, respondedAt: new Date() } });
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: t.petId }, select: { name: true } });
    await this.notifications.notify({ userIds: [t.fromUserId], category: 'ACCOUNT', title: `Transfer of ${pet.name} was declined`, body: `${t.toEmail} declined the ownership transfer.`, link: `/pets/${t.petId}`, dedupeKey: `pet-transfer-declined:${t.id}` });
    await this.audit.log({ actorId: user.id, action: 'pet.transfer_decline', entityType: 'pet', entityId: t.petId, meta });
    return { declined: true };
  }
}

import { Injectable } from '@nestjs/common';
import { CareTaskType, RoleCode } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { PET_PERMISSIONS } from '../../common/authz/permissions';
import { AppError, Errors } from '../../common/errors';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { emailLayout, escapeHtml } from '../../infrastructure/email/email.service';
import { MailerService } from '../../infrastructure/email/mailer.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { AccessService } from '../permissions/access.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';

const MEMBER_ROLES: RoleCode[] = ['PET_OWNER', 'HOUSEHOLD_MEMBER', 'CAREGIVER', 'GROOMER', 'PET_SITTER'];
/** Sensible permission presets per caregiver role (the owner can adjust each grant). */
export const ROLE_PRESETS: Record<string, string[]> = {
  HOUSEHOLD_MEMBER: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS', 'BOOK_APPOINTMENTS'],
  CAREGIVER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS'],
  PET_SITTER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS', 'MANAGE_MEDICATION_LOGS'],
  GROOMER: ['VIEW_PET_PROFILE', 'EDIT_CARE_LOGS'],
};

/**
 * Household collaboration (Part 14): each person has their own account (no shared passwords),
 * access is granted per pet with explicit permissions, can be time-limited, and is revocable at any time.
 */
@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly entitlements: EntitlementsService,
    private readonly mailer: MailerService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private async assertOwnerOf(user: AuthUser, householdId: string) {
    const m = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: user.id } } });
    if (!m || m.status !== 'ACTIVE') throw Errors.notFound('Household');
    if (m.role !== 'PET_OWNER') throw Errors.forbidden('Only owners can manage the household');
    return m;
  }

  async mine(user: AuthUser) {
    const memberships = await this.prisma.householdMember.findMany({ where: { userId: user.id, status: 'ACTIVE' }, select: { householdId: true, role: true } });
    const households = await this.prisma.household.findMany({
      where: { id: { in: memberships.map((m) => m.householdId) } },
      include: {
        members: { where: { status: { not: 'DISABLED' } }, include: { user: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } } } },
        invitations: { where: { status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } },
        pets: { where: { status: 'ACTIVE' }, select: { id: true, name: true, species: { select: { name: true, code: true } }, accessGrants: { where: { revokedAt: null }, select: { id: true, userId: true, permissions: true, expiresAt: true } }, careAssignments: { where: { active: true }, select: { id: true, userId: true, taskType: true, schedule: true, notes: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return households.map((h) => ({
      id: h.id, name: h.name, myRole: memberships.find((m) => m.householdId === h.id)?.role,
      members: h.members.map((m) => ({ userId: m.userId, role: m.role, status: m.status, email: m.user.email, name: m.user.profile ? `${m.user.profile.firstName} ${m.user.profile.lastName}` : m.user.email, since: m.createdAt })),
      invitations: h.invitations.map(({ tokenHash: _t, ...i }) => i),
      pets: h.pets.map((p) => ({ ...p, accessGrants: p.accessGrants.map((g) => ({ ...g, expired: Boolean(g.expiresAt && g.expiresAt < new Date()) })) })),
    }));
  }

  async create(user: AuthUser, name: string) {
    return this.prisma.household.create({ data: { name, createdById: user.id, members: { create: { userId: user.id, role: 'PET_OWNER' } } } });
  }

  async rename(user: AuthUser, id: string, name: string) {
    await this.assertOwnerOf(user, id);
    return this.prisma.household.update({ where: { id }, data: { name } });
  }

  async invite(user: AuthUser, householdId: string, dto: { email: string; role: RoleCode; petIds: string[]; permissions?: string[]; accessExpiresAt?: string }, meta: RequestMeta) {
    await this.assertOwnerOf(user, householdId);
    if (!MEMBER_ROLES.includes(dto.role)) throw Errors.invalid('INVALID_ROLE', 'Choose a household role');
    const email = dto.email.trim().toLowerCase();
    if (email === user.email.toLowerCase()) throw Errors.invalid('SELF_INVITE', 'You are already in this household');
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId }, include: { pets: { select: { id: true } } } });
    const pets = dto.role === 'PET_OWNER' ? household.pets.map((p) => p.id) : dto.petIds;
    if (dto.role !== 'PET_OWNER' && !pets.length) throw Errors.invalid('PETS_REQUIRED', 'Choose at least one pet to share');
    if (pets.some((p) => !household.pets.some((h) => h.id === p))) throw Errors.invalid('INVALID_PET', 'Pets must belong to this household');
    const permissions = dto.role === 'PET_OWNER' ? [] : (dto.permissions?.length ? dto.permissions : ROLE_PRESETS[dto.role]);
    if (permissions.some((p) => !(PET_PERMISSIONS as readonly string[]).includes(p))) throw Errors.invalid('INVALID_PERMISSION', 'Unknown permission');
    const expires = dto.accessExpiresAt ? new Date(dto.accessExpiresAt) : null;
    if (expires && expires <= new Date()) throw Errors.invalid('INVALID_EXPIRY', 'Access end date must be in the future');
    const ent = await this.entitlements.owner(user.id);
    const used = await this.prisma.householdMember.count({ where: { householdId, status: 'ACTIVE', userId: { not: user.id } } }) + await this.prisma.householdInvitation.count({ where: { householdId, status: 'PENDING', expiresAt: { gt: new Date() } } });
    if (used >= ent.maxHouseholdMembers) throw new AppError('PLAN_LIMIT_MEMBERS', `Your account can share pets with up to ${ent.maxHouseholdMembers} ${ent.maxHouseholdMembers === 1 ? 'person' : 'people'}. Contact support if you need more.`, 402);
    if (await this.prisma.householdMember.findFirst({ where: { householdId, status: 'ACTIVE', user: { email } } })) throw Errors.conflict('ALREADY_MEMBER', 'This person is already in your household');
    await this.prisma.householdInvitation.updateMany({ where: { householdId, email, status: 'PENDING' }, data: { status: 'REVOKED' } });
    const token = randomToken(32);
    const inv = await this.prisma.householdInvitation.create({ data: { householdId, email, role: dto.role, tokenHash: sha256(token), petIds: pets, permissions, accessExpiresAt: expires, invitedById: user.id, expiresAt: new Date(Date.now() + 14 * 86_400_000) } });
    const inviter = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    const url = `${process.env.APP_URL ?? 'http://localhost:3000'}/invitations/accept?token=${encodeURIComponent(token)}`;
    const who = inviter ? `${inviter.firstName} ${inviter.lastName}` : 'A PetCare user';
    await this.mailer.send({ to: email, subject: `${who} shared pet care with you on PetCare`, text: `${who} invited you to help care for their pets in "${household.name}". Each person uses their own PetCare account; no passwords are shared.\n${url}\nThe invitation expires in 14 days.`, html: emailLayout(`Join ${household.name} on PetCare`, `<p>${escapeHtml(who)} invited you to help care for their pets. You’ll use your own PetCare account, and they can change or end your access at any time.</p>`, { label: 'View invitation', url }) });
    await this.audit.log({ actorId: user.id, action: 'household.invite', entityType: 'household', entityId: householdId, metadata: { email, role: dto.role, pets: pets.length }, meta });
    const { tokenHash: _h, ...safe } = inv;
    return safe;
  }

  async preview(token: string) {
    const inv = await this.prisma.householdInvitation.findUnique({ where: { tokenHash: sha256(token) }, include: { household: { select: { name: true, pets: { select: { id: true, name: true } } } } } });
    if (!inv || inv.status !== 'PENDING' || inv.expiresAt < new Date()) throw Errors.badRequest('INVITATION_INVALID', 'This invitation is no longer valid');
    const inviter = await this.prisma.userProfile.findUnique({ where: { userId: inv.invitedById }, select: { firstName: true, lastName: true } });
    return { household: inv.household.name, role: inv.role, email: inv.email, pets: inv.household.pets.filter((p) => inv.petIds.includes(p.id)).map((p) => p.name), permissions: inv.permissions, accessExpiresAt: inv.accessExpiresAt, invitedBy: inviter ? `${inviter.firstName} ${inviter.lastName}` : null };
  }

  async accept(user: AuthUser, token: string, meta: RequestMeta) {
    const inv = await this.prisma.householdInvitation.findUnique({ where: { tokenHash: sha256(token) } });
    if (!inv || inv.status !== 'PENDING' || inv.expiresAt < new Date()) throw Errors.badRequest('INVITATION_INVALID', 'This invitation is no longer valid');
    if (inv.email.toLowerCase() !== user.email.toLowerCase()) throw Errors.forbidden(`This invitation was sent to ${inv.email}. Sign in with that account to accept.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.householdMember.upsert({ where: { householdId_userId: { householdId: inv.householdId, userId: user.id } }, update: { role: inv.role, status: 'ACTIVE' }, create: { householdId: inv.householdId, userId: user.id, role: inv.role } });
      for (const petId of inv.role === 'PET_OWNER' ? [] : inv.petIds) {
        await tx.petAccessPermission.upsert({ where: { petId_userId: { petId, userId: user.id } }, update: { permissions: inv.permissions, expiresAt: inv.accessExpiresAt, revokedAt: null, grantedById: inv.invitedById }, create: { petId, userId: user.id, permissions: inv.permissions, expiresAt: inv.accessExpiresAt, grantedById: inv.invitedById } });
      }
      await tx.householdInvitation.update({ where: { id: inv.id }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
    });
    const profile = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    await this.notifications.notify({ userIds: [inv.invitedById], category: 'CAREGIVER', title: `${profile?.firstName ?? user.email} joined your household`, body: `They now have the access you granted. You can change or revoke it any time.`, link: '/caregivers', dedupeKey: `invite-accepted:${inv.id}` });
    await this.audit.log({ actorId: user.id, action: 'household.invite_accept', entityType: 'household', entityId: inv.householdId, meta });
    return { householdId: inv.householdId };
  }

  async declineOrRevoke(user: AuthUser, invitationId: string) {
    const inv = await this.prisma.householdInvitation.findUnique({ where: { id: invitationId } });
    if (!inv) throw Errors.notFound('Invitation');
    await this.assertOwnerOf(user, inv.householdId);
    await this.prisma.householdInvitation.update({ where: { id: invitationId }, data: { status: 'REVOKED' } });
    return { revoked: true };
  }

  /** Removes a member: household membership disabled, every pet grant revoked immediately, assignments ended. */
  async removeMember(user: AuthUser, householdId: string, memberUserId: string, meta: RequestMeta) {
    await this.assertOwnerOf(user, householdId);
    if (memberUserId === user.id) {
      const owners = await this.prisma.householdMember.count({ where: { householdId, role: 'PET_OWNER', status: 'ACTIVE' } });
      if (owners <= 1) throw Errors.conflict('LAST_OWNER', 'A household needs at least one owner');
    }
    const petIds = (await this.prisma.pet.findMany({ where: { householdId }, select: { id: true } })).map((p) => p.id);
    await this.prisma.$transaction([
      this.prisma.householdMember.updateMany({ where: { householdId, userId: memberUserId }, data: { status: 'DISABLED' } }),
      this.prisma.petAccessPermission.updateMany({ where: { petId: { in: petIds }, userId: memberUserId, revokedAt: null }, data: { revokedAt: new Date() } }),
      this.prisma.careAssignment.updateMany({ where: { householdId, userId: memberUserId }, data: { active: false } }),
    ]);
    await this.notifications.notify({ userIds: [memberUserId], category: 'CAREGIVER', title: 'Your household access ended', body: 'The owner removed your access to their pets.', dedupeKey: `member-removed:${householdId}:${memberUserId}:${Date.now()}`, urgent: true });
    await this.audit.log({ actorId: user.id, action: 'household.member_remove', entityType: 'household', entityId: householdId, metadata: { memberUserId }, meta });
    return { removed: true };
  }

  async setGrant(user: AuthUser, petId: string, userId: string, dto: { permissions: string[]; expiresAt?: string | null }, meta: RequestMeta) {
    const { pet } = await this.access.assertPet(user, petId, 'OWNER');
    if (dto.permissions.some((p) => !(PET_PERMISSIONS as readonly string[]).includes(p))) throw Errors.invalid('INVALID_PERMISSION', 'Unknown permission');
    const member = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId: pet.householdId, userId } } });
    if (!member || member.status !== 'ACTIVE') throw Errors.notFound('Household member');
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    const g = dto.permissions.length
      ? await this.prisma.petAccessPermission.upsert({ where: { petId_userId: { petId, userId } }, update: { permissions: dto.permissions, expiresAt, revokedAt: null, grantedById: user.id }, create: { petId, userId, permissions: dto.permissions, expiresAt, grantedById: user.id } })
      : await this.prisma.petAccessPermission.updateMany({ where: { petId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: dto.permissions.length ? 'pet.access_grant' : 'pet.access_revoke', entityType: 'pet', entityId: petId, metadata: { userId, permissions: dto.permissions, expiresAt }, meta });
    return g;
  }

  async assignments(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'VIEW_PET_PROFILE');
    return this.prisma.careAssignment.findMany({ where: { petId, active: true }, include: { user: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } } } });
  }

  async assign(user: AuthUser, petId: string, dto: { userId: string; taskType: CareTaskType; schedule?: string; notes?: string }) {
    const { pet } = await this.access.assertPet(user, petId, 'OWNER');
    const member = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId: pet.householdId, userId: dto.userId } } });
    if (!member || member.status !== 'ACTIVE') throw Errors.invalid('NOT_A_MEMBER', 'Assign tasks to household members only');
    const assignment = await this.prisma.careAssignment.create({ data: { householdId: pet.householdId, petId, userId: dto.userId, taskType: dto.taskType, schedule: dto.schedule, notes: dto.notes, createdById: user.id } });
    if (dto.userId !== user.id) await this.notifications.notify({ userIds: [dto.userId], category: 'CAREGIVER', title: `New care task for ${pet.name}`, body: `You’re responsible for ${dto.taskType.toLowerCase()}${dto.schedule ? ` (${dto.schedule})` : ''}. You’ll receive the related reminders.`, link: `/pets/${petId}`, dedupeKey: `assignment:${assignment.id}` });
    return assignment;
  }

  async unassign(user: AuthUser, id: string) {
    const a = await this.prisma.careAssignment.findUnique({ where: { id } });
    if (!a) throw Errors.notFound('Assignment');
    await this.access.assertPet(user, a.petId, 'OWNER');
    await this.prisma.careAssignment.update({ where: { id }, data: { active: false } });
    return { removed: true };
  }

  /** Shared care calendar for the next days: appointments, due vaccinations/grooming, feeding times, with assignees. */
  async calendar(user: AuthUser, householdId: string, days = 7) {
    const m = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: user.id } } });
    if (!m || m.status !== 'ACTIVE') throw Errors.notFound('Household');
    const visible = await this.access.accessiblePetIds(user.id);
    const pets = await this.prisma.pet.findMany({ where: { householdId, status: 'ACTIVE', id: { in: visible } }, select: { id: true, name: true } });
    const ids = pets.map((p) => p.id);
    const to = new Date(Date.now() + days * 86_400_000);
    const [appts, vacs, grooming, dental, plans, assignments, reminders] = await Promise.all([
      this.prisma.appointment.findMany({ where: { petId: { in: ids }, status: { in: ['PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED'] }, startAt: { gte: new Date(), lte: to } }, include: { clinic: { select: { name: true } }, service: { select: { name: true } } } }),
      this.prisma.vaccination.findMany({ where: { petId: { in: ids }, nextDueAt: { gte: new Date(new Date().toISOString().slice(0, 10)), lte: to } } }),
      this.prisma.groomingLog.findMany({ where: { petId: { in: ids }, nextDueAt: { gte: new Date(), lte: to } } }),
      this.prisma.dentalLog.findMany({ where: { petId: { in: ids }, nextDueAt: { gte: new Date(), lte: to } } }),
      this.prisma.feedingPlan.findMany({ where: { petId: { in: ids }, active: true } }),
      this.prisma.careAssignment.findMany({ where: { householdId, active: true }, include: { user: { select: { profile: { select: { firstName: true } } } } } }),
      this.prisma.reminder.findMany({ where: { petId: { in: ids }, sourceType: 'MEDICATION', status: 'SCHEDULED', scheduledFor: { lte: to } }, orderBy: { scheduledFor: 'asc' }, take: 200 }),
    ]);
    const name = (petId: string) => pets.find((p) => p.id === petId)?.name ?? '';
    const who = (petId: string, task: CareTaskType) => assignments.filter((a) => a.petId === petId && a.taskType === task).map((a) => a.user.profile?.firstName).filter(Boolean).join(', ') || null;
    const events = [
      ...appts.map((a) => ({ at: a.startAt, petId: a.petId, pet: name(a.petId), kind: 'APPOINTMENT', title: `${a.service?.name ?? 'Appointment'} at ${a.clinic.name}`, assignee: who(a.petId, 'APPOINTMENTS') })),
      ...vacs.map((v) => ({ at: v.nextDueAt!, petId: v.petId, pet: name(v.petId), kind: 'VACCINATION', title: `${v.vaccineName} due`, assignee: who(v.petId, 'APPOINTMENTS') })),
      ...grooming.map((g) => ({ at: g.nextDueAt!, petId: g.petId, pet: name(g.petId), kind: 'GROOMING', title: `${g.type.toLowerCase().replace(/_/g, ' ')} due`, assignee: who(g.petId, 'GROOMING') })),
      ...dental.map((g) => ({ at: g.nextDueAt!, petId: g.petId, pet: name(g.petId), kind: 'DENTAL', title: `${g.type.toLowerCase().replace(/_/g, ' ')} due`, assignee: who(g.petId, 'GROOMING') })),
      ...reminders.map((r) => ({ at: r.scheduledFor, petId: r.petId!, pet: name(r.petId!), kind: 'MEDICATION', title: `${(r.payload as { medicationName?: string })?.medicationName ?? 'Medication'}: ${(r.payload as { dosage?: string })?.dosage ?? ''}`, assignee: who(r.petId!, 'MEDICATION') })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    return { events, feeding: plans.map((p) => ({ petId: p.petId, pet: name(p.petId), food: p.foodName, portion: `${p.portionAmount} ${p.portionUnit}`, times: p.timesOfDay, assignee: who(p.petId, 'FEEDING') })) };
  }

  /** Who did what: recent care logs across the household’s pets. */
  async activity(user: AuthUser, householdId: string) {
    const m = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: user.id } } });
    if (!m || m.status !== 'ACTIVE') throw Errors.notFound('Household');
    const ids = (await this.prisma.pet.findMany({ where: { householdId, id: { in: await this.access.accessiblePetIds(user.id) } }, select: { id: true } })).map((p) => p.id);
    const since = new Date(Date.now() - 14 * 86_400_000);
    const [meds, feeds, acts, groom] = await Promise.all([
      this.prisma.medicationLog.findMany({ where: { petId: { in: ids }, updatedAt: { gte: since } }, include: { pet: { select: { name: true } }, schedule: { select: { item: { select: { medicationName: true } } } } }, orderBy: { updatedAt: 'desc' }, take: 50 }),
      this.prisma.feedingLog.findMany({ where: { petId: { in: ids }, createdAt: { gte: since } }, include: { pet: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.activityLog.findMany({ where: { petId: { in: ids }, createdAt: { gte: since } }, include: { pet: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.groomingLog.findMany({ where: { petId: { in: ids }, createdAt: { gte: since } }, include: { pet: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    const people = await this.prisma.userProfile.findMany({ where: { userId: { in: [...new Set([...meds.map((x) => x.loggedById), ...feeds.map((x) => x.loggedById), ...acts.map((x) => x.loggedById), ...groom.map((x) => x.loggedById)])] } }, select: { userId: true, firstName: true } });
    const by = new Map(people.map((p) => [p.userId, p.firstName]));
    return [
      ...meds.map((x) => ({ at: x.updatedAt, pet: x.pet.name, by: by.get(x.loggedById) ?? null, text: `${x.schedule.item.medicationName}: ${x.status.toLowerCase()}` })),
      ...feeds.map((x) => ({ at: x.createdAt, pet: x.pet.name, by: by.get(x.loggedById) ?? null, text: `Fed ${x.foodName}${x.consumed !== 'ALL' ? ` (${x.consumed.toLowerCase()} eaten)` : ''}` })),
      ...acts.map((x) => ({ at: x.createdAt, pet: x.pet.name, by: by.get(x.loggedById) ?? null, text: `${x.type.toLowerCase()} · ${x.durationMinutes} min` })),
      ...groom.map((x) => ({ at: x.createdAt, pet: x.pet.name, by: by.get(x.loggedById) ?? null, text: x.type.toLowerCase().replace(/_/g, ' ') })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 80);
  }
}

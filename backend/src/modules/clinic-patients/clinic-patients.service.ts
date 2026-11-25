import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { randomToken, sha256 } from '../../common/utils/crypto';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { emailLayout, escapeHtml } from '../../infrastructure/email/email.service';
import { MailerService } from '../../infrastructure/email/mailer.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { AccessService } from '../permissions/access.service';
import { asDate } from '../pets/pet-utils';
import { TimelineService } from '../pets/timeline.service';

export interface RegisterPatientInput {
  owner: { email: string; firstName: string; lastName: string; phone?: string };
  pet: { name: string; speciesCode: string; breedText?: string; gender?: 'MALE' | 'FEMALE' | 'UNKNOWN'; dateOfBirth?: string; weightKg?: number; microchipNumber?: string; color?: string };
}

/** Clinic patient directory (Part 8.4). A clinic only sees pets it has a relationship or consent with. */
@Injectable()
export class ClinicPatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly timeline: TimelineService,
    private readonly mailer: MailerService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private relationWhere(clinicId: string): Prisma.PetWhereInput {
    return {
      OR: [
        { appointments: { some: { clinicId, status: { not: 'DRAFT' } } } },
        { clinicShares: { some: { clinicId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } } },
        { medicalRecords: { some: { clinicId } } },
      ],
    };
  }

  async list(ctx: ClinicContext, q: { q?: string; page: number; pageSize: number }) {
    const where: Prisma.PetWhereInput = {
      AND: [
        this.relationWhere(ctx.clinicId),
        q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { identifiers: { some: { value: { contains: q.q, mode: 'insensitive' } } } }, { primaryOwner: { email: { contains: q.q, mode: 'insensitive' } } }, { primaryOwner: { profile: { OR: [{ lastName: { contains: q.q, mode: 'insensitive' } }, { firstName: { contains: q.q, mode: 'insensitive' } }] } } }] } : {},
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.pet.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { species: { select: { name: true, code: true } }, breed: { select: { name: true } }, primaryOwner: { select: { email: true, profile: { select: { firstName: true, lastName: true, phone: true } } } }, allergies: { select: { allergen: true } }, appointments: { where: { clinicId: ctx.clinicId, status: 'COMPLETED' }, orderBy: { startAt: 'desc' }, take: 1, select: { startAt: true } } } }),
      this.prisma.pet.count({ where }),
    ]);
    return paginate(rows.map((p) => ({ id: p.id, name: p.name, species: p.species, breed: p.breed?.name ?? p.breedText, dateOfBirth: p.dateOfBirth, status: p.status, isDemo: p.isDemo, allergies: p.allergies.map((a) => a.allergen), owner: { name: p.primaryOwner.profile ? `${p.primaryOwner.profile.firstName} ${p.primaryOwner.profile.lastName}` : null, email: p.primaryOwner.email, phone: p.primaryOwner.profile?.phone ?? null }, lastVisit: p.appointments[0]?.startAt ?? null })), total, q);
  }

  async register(user: AuthUser, ctx: ClinicContext, dto: RegisterPatientInput, meta: RequestMeta) {
    const species = await this.prisma.species.findUnique({ where: { code: dto.pet.speciesCode } });
    if (!species) throw Errors.invalid('INVALID_SPECIES', 'Unknown species');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    const email = dto.owner.email.trim().toLowerCase();
    let owner = await this.prisma.user.findUnique({ where: { email } });
    if (owner && owner.status !== 'ACTIVE') throw Errors.conflict('OWNER_INACTIVE', 'This owner account is not active');
    let invited = false;
    const ownerRole = await this.prisma.role.findUniqueOrThrow({ where: { code: 'PET_OWNER' } });
    const result = await this.prisma.$transaction(async (tx) => {
      if (!owner) {
        owner = await tx.user.create({ data: { email, profile: { create: { firstName: dto.owner.firstName, lastName: dto.owner.lastName, phone: dto.owner.phone } }, roles: { create: { roleId: ownerRole.id } } } });
        await tx.household.create({ data: { name: `${dto.owner.firstName}'s household`, createdById: owner.id, members: { create: { userId: owner.id, role: 'PET_OWNER' } } } });
        invited = true;
      }
      const household = await tx.householdMember.findFirst({ where: { userId: owner.id, role: 'PET_OWNER', status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      const pet = await tx.pet.create({ data: { householdId: household!.householdId, primaryOwnerId: owner.id, name: dto.pet.name, speciesId: species.id, breedText: dto.pet.breedText, gender: dto.pet.gender, dateOfBirth: asDate(dto.pet.dateOfBirth), weightKg: dto.pet.weightKg, color: dto.pet.color } });
      if (dto.pet.microchipNumber) await tx.petIdentifier.create({ data: { petId: pet.id, type: 'MICROCHIP', value: dto.pet.microchipNumber } });
      // Registration creates the clinic relationship with the basic safety profile only (owner can grant full history).
      await tx.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: ctx.clinicId, scope: 'BASIC', grantedById: user.id } });
      return pet;
    });
    const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
    if (invited) {
      const token = randomToken(32);
      await this.prisma.passwordReset.create({ data: { userId: owner!.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 86_400_000) } });
      const url = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
      await this.mailer.send({ to: email, subject: `${clinic.name} created a PetCare record for ${dto.pet.name}`, text: `${clinic.name} registered ${dto.pet.name} as a patient on PetCare. Set a password to see appointments, prescriptions and records, and to control what the clinic can see:\n${url}\nThis link expires in 7 days.`, html: emailLayout(`${dto.pet.name} is now registered with ${clinic.name}`, `<p>${escapeHtml(clinic.name)} registered ${escapeHtml(dto.pet.name)} on PetCare. Set a password to manage appointments, prescriptions and records, and to control what the clinic can see. The link expires in 7 days.</p>`, { label: 'Set up my account', url }) });
    } else {
      await this.notifications.notify({ userIds: [owner!.id], category: 'ACCOUNT', title: `${clinic.name} registered ${dto.pet.name}`, body: `A new pet profile was created by ${clinic.name}. If this is a duplicate, you can archive it from My pets.`, link: `/pets/${result.id}`, dedupeKey: `patient-registered:${result.id}` });
    }
    await this.audit.log({ actorId: user.id, action: 'clinic.patient_register', entityType: 'pet', entityId: result.id, clinicId: ctx.clinicId, metadata: { invitedOwner: invited }, meta });
    return { petId: result.id, ownerInvited: invited };
  }

  async detail(ctx: ClinicContext, petId: string) {
    const acc = await this.access.assertClinicPet(ctx, petId);
    const clinical = ctx.permissions.has('clinic:clinical.read');
    const pet = await this.prisma.pet.findUniqueOrThrow({
      where: { id: petId },
      include: {
        species: { select: { code: true, name: true } }, breed: { select: { name: true } }, identifiers: true,
        primaryOwner: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true, phone: true } } } },
        allergies: true, conditions: true, emergencyContacts: true, insurance: true,
      },
    });
    const [appointments, vaccinations, invoices] = await Promise.all([
      this.prisma.appointment.findMany({ where: { petId, clinicId: ctx.clinicId, status: { not: 'DRAFT' } }, orderBy: { startAt: 'desc' }, take: 20, include: { doctor: { select: { displayName: true } }, service: { select: { name: true } }, branch: { select: { timezone: true } } } }),
      this.prisma.vaccination.findMany({ where: { petId }, orderBy: { administeredAt: 'desc' } }),
      ctx.permissions.has('clinic:billing.view') ? this.prisma.invoice.findMany({ where: { petId, clinicId: ctx.clinicId, status: 'ISSUED' }, orderBy: { issuedAt: 'desc' }, take: 20, select: { id: true, number: true, total: true, currency: true, status: true, issuedAt: true } }) : [],
    ]);
    const scope = acc.fullHistory ? {} : { clinicId: ctx.clinicId };
    const clinicalData = clinical ? await Promise.all([
      this.prisma.consultation.findMany({ where: { petId, ...scope }, orderBy: { startedAt: 'desc' }, take: 30, include: { doctor: { select: { displayName: true } }, clinic: { select: { name: true } }, diagnoses: { select: { name: true, isDifferential: true } } } }),
      this.prisma.diagnosis.findMany({ where: { petId, ...scope }, orderBy: { diagnosedAt: 'desc' }, take: 30 }),
      this.prisma.prescription.findMany({ where: { petId, status: { not: 'DRAFT' }, ...(acc.fullHistory ? {} : { clinicId: ctx.clinicId }) }, orderBy: { issuedAt: 'desc' }, include: { items: { select: { medicationName: true, strength: true, dosage: true, frequency: true } }, doctor: { select: { displayName: true } } } }),
      this.prisma.treatment.findMany({ where: { petId, ...scope, status: { in: ['PLANNED', 'ACTIVE'] } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.labResult.findMany({ where: { petId, ...(acc.fullHistory ? {} : { clinicId: ctx.clinicId }) }, orderBy: { resultDate: 'desc' }, take: 20, include: { values: { select: { analyte: true, value: true, unit: true, flag: true } } } }),
      this.timeline.build(petId, { viewer: 'CLINIC', clinicId: ctx.clinicId, fullHistory: acc.fullHistory }, { limit: 60 }),
    ]) : null;
    return {
      pet: { ...pet, weightKg: pet.weightKg?.toNumber() ?? null, heightCm: pet.heightCm?.toNumber() ?? null, targetWeightKg: pet.targetWeightKg?.toNumber() ?? null },
      owner: { id: pet.primaryOwner.id, email: pet.primaryOwner.email, name: pet.primaryOwner.profile ? `${pet.primaryOwner.profile.firstName} ${pet.primaryOwner.profile.lastName}` : null, phone: pet.primaryOwner.profile?.phone ?? null },
      access: { fullHistory: acc.fullHistory, clinical },
      appointments, vaccinations, issuedInvoices: invoices,
      ...(clinicalData ? { consultations: clinicalData[0], diagnoses: clinicalData[1], prescriptions: clinicalData[2], activeTreatments: clinicalData[3], labResults: clinicalData[4], timeline: clinicalData[5] } : {}),
    };
  }

  async addAllergy(user: AuthUser, ctx: ClinicContext, petId: string, dto: { allergen: string; reaction?: string; severity?: 'MILD' | 'MODERATE' | 'SEVERE' | 'UNKNOWN' }) {
    await this.access.assertClinicPet(ctx, petId);
    return this.prisma.petAllergy.create({ data: { petId, ...dto, source: 'CLINIC', verificationStatus: 'VERIFIED', clinicId: ctx.clinicId, recordedById: user.id } });
  }

  async addCondition(user: AuthUser, ctx: ClinicContext, petId: string, dto: { name: string; diagnosedAt?: string; status?: 'ACTIVE' | 'MANAGED' | 'RESOLVED'; notes?: string }) {
    await this.access.assertClinicPet(ctx, petId);
    return this.prisma.petCondition.create({ data: { petId, name: dto.name, diagnosedAt: asDate(dto.diagnosedAt), status: dto.status, notes: dto.notes, source: 'CLINIC', verificationStatus: 'VERIFIED', clinicId: ctx.clinicId, recordedById: user.id } });
  }
}

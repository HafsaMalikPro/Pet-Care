import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { detectMime } from '../../infrastructure/storage/file-signature';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AccessService } from '../permissions/access.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { AllergyDto, ClinicShareDto, ConditionDto, CreatePetDto, EmergencyContactDto, IdentifierDto, InsuranceDto, UpdatePetDto } from './dto/pet.dto';
import { computeLifeStage } from './life-stage';
import { asDate } from './pet-utils';
import { QUARANTINE_PREFIX } from '../medical-documents/document-processing.service';

const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

const PROFILE_INCLUDE = {
  species: { select: { id: true, code: true, name: true } },
  breed: { select: { id: true, name: true } },
  household: { select: { id: true, name: true } },
} satisfies Prisma.PetInclude;

@Injectable()
export class PetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly storage: StorageService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
  ) {}

  async photoUrl(key: string | null) {
    if (!key) return null;
    return (await this.storage.getDownloadUrl(key, 'pet-photo', 'image/*', true)).url;
  }

  async list(user: AuthUser, status: 'ACTIVE' | 'ARCHIVED' | 'ALL' = 'ACTIVE') {
    const ids = await this.access.accessiblePetIds(user.id);
    const pets = await this.prisma.pet.findMany({
      where: { id: { in: ids }, ...(status === 'ALL' ? {} : status === 'ARCHIVED' ? { status: { in: ['ARCHIVED', 'DECEASED'] } } : { status: 'ACTIVE' }) },
      include: PROFILE_INCLUDE,
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    return Promise.all(
      pets.map(async (p) => ({ ...this.serialize(p), photoUrl: await this.photoUrl(p.photoKey), isOwner: p.primaryOwnerId === user.id || undefined })),
    );
  }

  private serialize<T extends { weightKg: Prisma.Decimal | null; heightCm: Prisma.Decimal | null; targetWeightKg: Prisma.Decimal | null }>(p: T) {
    return { ...p, weightKg: p.weightKg?.toNumber() ?? null, heightCm: p.heightCm?.toNumber() ?? null, targetWeightKg: p.targetWeightKg?.toNumber() ?? null };
  }

  private async resolveSpecies(dto: Pick<CreatePetDto, 'speciesCode' | 'breedId'>) {
    const species = await this.prisma.species.findUnique({ where: { code: dto.speciesCode } });
    if (!species || !species.isActive) throw Errors.invalid('INVALID_SPECIES', 'Unknown species');
    if (dto.breedId) {
      const breed = await this.prisma.breed.findUnique({ where: { id: dto.breedId } });
      if (!breed || breed.speciesId !== species.id) throw Errors.invalid('INVALID_BREED', 'Breed does not match the selected species');
    }
    return species;
  }

  async create(user: AuthUser, dto: CreatePetDto, meta: RequestMeta) {
    await this.entitlements.assertCanAddPet(user.id);
    const species = await this.resolveSpecies(dto);
    let householdId = dto.householdId;
    if (householdId) {
      const m = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: user.id } } });
      if (!m || m.status !== 'ACTIVE' || m.role !== 'PET_OWNER') throw Errors.forbidden('You can only add pets to households you own');
    } else {
      const own = await this.prisma.householdMember.findFirst({ where: { userId: user.id, role: 'PET_OWNER', status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      householdId = own?.householdId ?? (await this.prisma.household.create({ data: { name: 'My household', createdById: user.id, members: { create: { userId: user.id, role: 'PET_OWNER' } } } })).id;
    }
    if (dto.dateOfBirth && new Date(dto.dateOfBirth) > new Date()) throw Errors.invalid('INVALID_DOB', 'Date of birth cannot be in the future');
    const pet = await this.prisma.$transaction(async (tx) => {
      const p = await tx.pet.create({
        data: {
          householdId: householdId!, primaryOwnerId: user.id, name: dto.name, speciesId: species.id, breedId: dto.breedId, breedText: dto.breedId ? null : dto.breedText,
          gender: dto.gender, dateOfBirth: asDate(dto.dateOfBirth), estimatedAgeMonths: dto.dateOfBirth ? null : dto.estimatedAgeMonths, weightKg: dto.weightKg, heightCm: dto.heightCm,
          color: dto.color, adoptionDate: asDate(dto.adoptionDate), neuterStatus: dto.neuterStatus, previousVeterinarian: dto.previousVeterinarian,
          specialCareInstructions: dto.specialCareInstructions, foodPreferences: dto.foodPreferences, dietaryRestrictions: dto.dietaryRestrictions,
          targetWeightKg: dto.targetWeightKg, dailyActivityGoalMin: dto.dailyActivityGoalMin,
        },
      });
      if (dto.microchipNumber) await tx.petIdentifier.create({ data: { petId: p.id, type: 'MICROCHIP', value: dto.microchipNumber } });
      if (dto.weightKg) await tx.weightLog.create({ data: { petId: p.id, weightKg: dto.weightKg, heightCm: dto.heightCm, measuredAt: new Date(), recordedById: user.id, notes: 'Initial weight' } });
      return p;
    });
    await this.audit.log({ actorId: user.id, action: 'pet.create', entityType: 'pet', entityId: pet.id, meta });
    return this.get(user, pet.id);
  }

  async get(user: AuthUser, petId: string) {
    const access = await this.access.assertPet(user, petId, 'VIEW_PET_PROFILE');
    const pet = await this.prisma.pet.findUniqueOrThrow({
      where: { id: petId },
      include: {
        ...PROFILE_INCLUDE,
        identifiers: true,
        allergies: { orderBy: { createdAt: 'desc' } },
        conditions: { orderBy: { createdAt: 'desc' } },
        insurance: { orderBy: { createdAt: 'desc' } },
        emergencyContacts: true,
        primaryOwner: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } },
      },
    });
    const defs = await this.prisma.lifeStageDefinition.findMany({ where: { speciesId: pet.speciesId } });
    return {
      ...this.serialize(pet),
      photoUrl: await this.photoUrl(pet.photoKey),
      lifeStage: computeLifeStage(defs, pet.dateOfBirth, pet.estimatedAgeMonths),
      access: { isOwner: access.isOwner, permissions: [...access.permissions] },
    };
  }

  async update(user: AuthUser, petId: string, dto: UpdatePetDto, meta: RequestMeta) {
    const { pet } = await this.access.assertPet(user, petId, 'OWNER');
    let speciesId: string | undefined;
    if (dto.speciesCode || dto.breedId) speciesId = (await this.resolveSpecies({ speciesCode: dto.speciesCode ?? (await this.prisma.species.findUniqueOrThrow({ where: { id: pet.speciesId } })).code, breedId: dto.breedId })).id;
    if (dto.dateOfBirth && new Date(dto.dateOfBirth) > new Date()) throw Errors.invalid('INVALID_DOB', 'Date of birth cannot be in the future');
    const { speciesCode: _s, microchipNumber, householdId: _h, ...rest } = dto;
    void _s; void _h;
    const before = pet;
    await this.prisma.$transaction(async (tx) => {
      await tx.pet.update({
        where: { id: petId },
        data: {
          ...rest,
          speciesId,
          dateOfBirth: dto.dateOfBirth !== undefined ? asDate(dto.dateOfBirth) ?? null : undefined,
          adoptionDate: dto.adoptionDate !== undefined ? asDate(dto.adoptionDate) ?? null : undefined,
          breedText: dto.breedId ? null : dto.breedText,
        },
      });
      if (microchipNumber !== undefined) {
        await tx.petIdentifier.deleteMany({ where: { petId, type: 'MICROCHIP' } });
        if (microchipNumber) await tx.petIdentifier.create({ data: { petId, type: 'MICROCHIP', value: microchipNumber } });
      }
      if (dto.weightKg && Number(before.weightKg ?? 0) !== dto.weightKg) {
        await tx.weightLog.create({ data: { petId, weightKg: dto.weightKg, measuredAt: new Date(), recordedById: user.id, notes: 'Updated on profile' } });
      }
    });
    await this.audit.log({ actorId: user.id, action: 'pet.update', entityType: 'pet', entityId: petId, before: { name: before.name, status: before.status }, after: dto, meta });
    return this.get(user, petId);
  }

  /** Removing a pet archives it. Medical history is never cascade-deleted (Part 23.2). */
  async archive(user: AuthUser, petId: string, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    await this.prisma.pet.update({ where: { id: petId }, data: { status: 'ARCHIVED', archivedAt: new Date() } });
    await this.prisma.reminder.updateMany({ where: { petId, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'pet.archive', entityType: 'pet', entityId: petId, meta });
    return { archived: true };
  }

  async restore(user: AuthUser, petId: string) {
    const { pet } = await this.access.assertPet(user, petId, 'OWNER');
    if (pet.status === 'ACTIVE') return this.get(user, petId);
    await this.entitlements.assertCanAddPet(user.id);
    await this.prisma.pet.update({ where: { id: petId }, data: { status: 'ACTIVE', archivedAt: null } });
    return this.get(user, petId);
  }

  // ── Photo (private storage, magic-number verified) ──
  async photoUpload(user: AuthUser, petId: string, mimeType: string, sizeBytes: number) {
    await this.access.assertPet(user, petId, 'OWNER');
    const key = `${QUARANTINE_PREFIX}/pets/${petId}/photo-${randomUUID()}`;
    return { key, upload: await this.storage.createUpload(key, mimeType, Math.min(sizeBytes, PHOTO_MAX_BYTES)) };
  }

  async photoComplete(user: AuthUser, petId: string, key: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    if (!/^[0-9a-f-]{36}$/.test(key.slice(`${QUARANTINE_PREFIX}/pets/${petId}/photo-`.length)) || !key.startsWith(`${QUARANTINE_PREFIX}/pets/${petId}/photo-`)) throw Errors.badRequest('INVALID_KEY', 'Invalid upload key');
    const uploaded = await this.storage.headObject(key);
    if (!uploaded) throw Errors.badRequest('UPLOAD_MISSING', 'Upload not found. Please try again.');
    if (uploaded.size > PHOTO_MAX_BYTES) {
      await this.storage.deleteObject(key);
      throw new AppError('FILE_TOO_LARGE', 'Photos can be up to 8 MB', 413);
    }
    // Snapshot to a key no upload URL was issued for, then verify the snapshot (SEC-01): the uploader cannot swap the
    // bytes after the check.
    const finalKey = `pets/${petId}/final-photo-${randomUUID()}`;
    await this.storage.copyObject(key, finalKey);
    await this.storage.deleteObject(key);
    const head = await this.storage.headObject(finalKey);
    let first = Buffer.alloc(0);
    for await (const raw of await this.storage.getObjectStream(finalKey)) {
      first = Buffer.concat([first, Buffer.from(raw as Buffer)]);
      if (first.length >= 64) break;
    }
    const mime = detectMime(first.subarray(0, 64));
    if (!head || head.size > PHOTO_MAX_BYTES || !mime || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      await this.storage.deleteObject(finalKey);
      throw Errors.invalid('INVALID_FILE_TYPE', 'Please upload a PNG, JPEG or WebP image');
    }
    await this.prisma.$transaction([
      this.prisma.petPhoto.updateMany({ where: { petId }, data: { isPrimary: false } }),
      this.prisma.petPhoto.create({ data: { petId, storageKey: finalKey, mimeType: mime, sizeBytes: head.size, isPrimary: true } }),
      this.prisma.pet.update({ where: { id: petId }, data: { photoKey: finalKey } }),
    ]);
    return { photoUrl: await this.photoUrl(finalKey) };
  }

  // ── Health profile sub-resources (owner-entered; clinic-verified entries cannot be removed by owners) ──
  async addAllergy(user: AuthUser, petId: string, dto: AllergyDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.prisma.petAllergy.create({ data: { petId, ...dto, recordedById: user.id } });
  }
  async updateAllergy(user: AuthUser, petId: string, id: string, dto: AllergyDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    const row = await this.prisma.petAllergy.findFirst({ where: { id, petId } });
    if (!row) throw Errors.notFound('Allergy');
    if (row.source === 'CLINIC') throw Errors.forbidden('Clinic-verified allergies can only be changed by the clinic');
    return this.prisma.petAllergy.update({ where: { id }, data: dto });
  }
  async removeAllergy(user: AuthUser, petId: string, id: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const row = await this.prisma.petAllergy.findFirst({ where: { id, petId } });
    if (!row) throw Errors.notFound('Allergy');
    if (row.source === 'CLINIC') throw Errors.forbidden('Clinic-verified allergies can only be changed by the clinic');
    await this.prisma.petAllergy.delete({ where: { id } });
    return { deleted: true };
  }
  async addCondition(user: AuthUser, petId: string, dto: ConditionDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.prisma.petCondition.create({ data: { petId, name: dto.name, status: dto.status, notes: dto.notes, diagnosedAt: asDate(dto.diagnosedAt), recordedById: user.id } });
  }
  async updateCondition(user: AuthUser, petId: string, id: string, dto: ConditionDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    const row = await this.prisma.petCondition.findFirst({ where: { id, petId } });
    if (!row) throw Errors.notFound('Condition');
    if (row.source === 'CLINIC') throw Errors.forbidden('Clinic-verified conditions can only be changed by the clinic');
    return this.prisma.petCondition.update({ where: { id }, data: { name: dto.name, status: dto.status, notes: dto.notes, diagnosedAt: asDate(dto.diagnosedAt) } });
  }
  async removeCondition(user: AuthUser, petId: string, id: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const row = await this.prisma.petCondition.findFirst({ where: { id, petId } });
    if (!row) throw Errors.notFound('Condition');
    if (row.source === 'CLINIC') throw Errors.forbidden('Clinic-verified conditions can only be changed by the clinic');
    await this.prisma.petCondition.delete({ where: { id } });
    return { deleted: true };
  }
  async addIdentifier(user: AuthUser, petId: string, dto: IdentifierDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.prisma.petIdentifier.create({ data: { petId, ...dto } });
  }
  async removeIdentifier(user: AuthUser, petId: string, id: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const r = await this.prisma.petIdentifier.deleteMany({ where: { id, petId } });
    if (!r.count) throw Errors.notFound('Identifier');
    return { deleted: true };
  }
  async addInsurance(user: AuthUser, petId: string, dto: InsuranceDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.prisma.petInsurance.create({ data: { petId, ...dto, validFrom: asDate(dto.validFrom), validTo: asDate(dto.validTo) } });
  }
  async updateInsurance(user: AuthUser, petId: string, id: string, dto: InsuranceDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    if (!(await this.prisma.petInsurance.count({ where: { id, petId } }))) throw Errors.notFound('Insurance');
    return this.prisma.petInsurance.update({ where: { id }, data: { ...dto, validFrom: asDate(dto.validFrom) ?? null, validTo: asDate(dto.validTo) ?? null } });
  }
  async removeInsurance(user: AuthUser, petId: string, id: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const r = await this.prisma.petInsurance.deleteMany({ where: { id, petId } });
    if (!r.count) throw Errors.notFound('Insurance');
    return { deleted: true };
  }
  async addContact(user: AuthUser, petId: string, dto: EmergencyContactDto) {
    await this.access.assertPet(user, petId, 'OWNER');
    return this.prisma.petEmergencyContact.create({ data: { petId, ...dto } });
  }
  async removeContact(user: AuthUser, petId: string, id: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const r = await this.prisma.petEmergencyContact.deleteMany({ where: { id, petId } });
    if (!r.count) throw Errors.notFound('Contact');
    return { deleted: true };
  }

  // ── Owner → clinic sharing (consent model, revocable, optionally time-limited) ──
  async shares(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'OWNER');
    const rows = await this.prisma.medicalRecordAccess.findMany({ where: { petId }, include: { clinic: { select: { id: true, name: true, slug: true } } }, orderBy: { createdAt: 'desc' } });
    const visited = await this.prisma.appointment.findMany({ where: { petId, status: { not: 'DRAFT' } }, distinct: ['clinicId'], select: { clinic: { select: { id: true, name: true, slug: true } } } });
    return {
      grants: rows.map((r) => ({ id: r.id, clinic: r.clinic, scope: r.scope, expiresAt: r.expiresAt, revokedAt: r.revokedAt, createdAt: r.createdAt, active: !r.revokedAt && (!r.expiresAt || r.expiresAt > new Date()) })),
      clinicsVisited: visited.map((v) => v.clinic),
    };
  }

  async share(user: AuthUser, petId: string, dto: ClinicShareDto, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    const clinic = await this.prisma.clinic.findUnique({ where: { id: dto.clinicId } });
    if (!clinic || clinic.closedAt) throw Errors.notFound('Clinic');
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date()) throw Errors.invalid('INVALID_EXPIRY', 'Expiry must be in the future');
    const grant = await this.prisma.medicalRecordAccess.upsert({
      where: { petId_clinicId: { petId, clinicId: dto.clinicId } },
      update: { scope: dto.scope, expiresAt, revokedAt: null, grantedById: user.id },
      create: { petId, clinicId: dto.clinicId, scope: dto.scope, expiresAt, grantedById: user.id },
    });
    await this.audit.log({ actorId: user.id, action: 'pet.share_with_clinic', entityType: 'pet', entityId: petId, clinicId: dto.clinicId, after: { scope: dto.scope, expiresAt }, meta });
    return grant;
  }

  async revokeShare(user: AuthUser, petId: string, clinicId: string, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    const r = await this.prisma.medicalRecordAccess.updateMany({ where: { petId, clinicId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw Errors.notFound('Sharing grant');
    await this.audit.log({ actorId: user.id, action: 'pet.revoke_clinic_share', entityType: 'pet', entityId: petId, clinicId, meta });
    return { revoked: true };
  }
}

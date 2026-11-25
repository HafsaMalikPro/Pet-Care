import { Injectable } from '@nestjs/common';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { day, disclaimer, header, keyValues, renderPdf, section, table } from '../../infrastructure/pdf/pdf';
import { AccessService } from '../permissions/access.service';
import { asDate, petTimezone } from '../pets/pet-utils';
import { PetSummaryService } from '../pets/pet-summary.service';
import { vaccinationReminders } from '../reminders/reminder-rules';
import { ReminderService } from '../reminders/reminder.service';

export interface VaccinationInput {
  vaccineId?: string;
  vaccineName?: string;
  administeredAt: string;
  nextDueAt?: string | null;
  manufacturer?: string;
  batchNumber?: string;
  administeredByName?: string;
  clinicName?: string;
  documentId?: string;
  notes?: string;
}

/**
 * Vaccinations (Part 11). Due dates are set per record by the veterinarian or owner; no universal
 * schedule is assumed. Reminders (due soon, due today, overdue) are re-derived on every change.
 */
@Injectable()
export class VaccinationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly reminders: ReminderService,
    private readonly summary: PetSummaryService,
    private readonly audit: AuditService,
  ) {}

  private async resolveVaccine(dto: VaccinationInput) {
    if (dto.vaccineId) {
      const v = await this.prisma.vaccineCatalog.findUnique({ where: { id: dto.vaccineId } });
      if (!v) throw Errors.invalid('INVALID_VACCINE', 'Unknown vaccine');
      return { vaccineId: v.id, vaccineName: v.name };
    }
    if (!dto.vaccineName?.trim()) throw Errors.invalid('VACCINE_REQUIRED', 'Choose a vaccine or enter its name');
    return { vaccineId: null, vaccineName: dto.vaccineName.trim() };
  }

  private validateDates(dto: VaccinationInput) {
    const adm = new Date(dto.administeredAt);
    if (adm > new Date(Date.now() + 86_400_000)) throw Errors.invalid('INVALID_DATE', 'Administration date cannot be in the future');
    if (dto.nextDueAt && new Date(dto.nextDueAt) <= adm) throw Errors.invalid('INVALID_DUE_DATE', 'Next due date must be after the administration date');
  }

  async syncReminders(tx: Tx, vaccinationId: string) {
    const v = await tx.vaccination.findUniqueOrThrow({ where: { id: vaccinationId } });
    const tz = await petTimezone(this.prisma, v.petId);
    // Only the latest record of a vaccine drives reminders; older ones are superseded.
    const newer = await tx.vaccination.findFirst({ where: { petId: v.petId, id: { not: v.id }, administeredAt: { gt: v.administeredAt }, ...(v.vaccineId ? { vaccineId: v.vaccineId } : { vaccineName: { equals: v.vaccineName, mode: 'insensitive' } }) } });
    const version = Math.floor(v.updatedAt.getTime() / 1000);
    await this.reminders.sync(tx, 'VACCINATION', v.id, version, newer ? [] : vaccinationReminders(v, tz));
    const older = await tx.vaccination.findMany({ where: { petId: v.petId, id: { not: v.id }, administeredAt: { lt: v.administeredAt }, ...(v.vaccineId ? { vaccineId: v.vaccineId } : { vaccineName: { equals: v.vaccineName, mode: 'insensitive' } }) }, select: { id: true } });
    for (const o of older) await this.reminders.cancelAll(tx, 'VACCINATION', o.id);
  }

  async list(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.prisma.vaccination.findMany({ where: { petId }, orderBy: { administeredAt: 'desc' }, include: { vaccine: { select: { id: true, name: true, targetDiseases: true } } } });
  }

  async upcoming(user: AuthUser) {
    const ids = await this.access.accessiblePetIds(user.id, 'VIEW_MEDICAL_RECORDS');
    const active = (await this.prisma.pet.findMany({ where: { id: { in: ids }, status: 'ACTIVE' }, select: { id: true } })).map((p) => p.id);
    const [dueSoon, overdue] = await Promise.all([
      this.prisma.vaccination.findMany({ where: { petId: { in: active }, nextDueAt: { gte: new Date(new Date().toISOString().slice(0, 10)), lte: new Date(Date.now() + 90 * 86_400_000) } }, orderBy: { nextDueAt: 'asc' }, include: { pet: { select: { id: true, name: true } } } }),
      this.summary.overdueVaccinations(active),
    ]);
    return { dueSoon, overdue };
  }

  async create(user: AuthUser, petId: string, dto: VaccinationInput, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    this.validateDates(dto);
    const vac = await this.resolveVaccine(dto);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.vaccination.create({
        data: { petId, ...vac, administeredAt: asDate(dto.administeredAt)!, nextDueAt: asDate(dto.nextDueAt ?? undefined) ?? null, manufacturer: dto.manufacturer, batchNumber: dto.batchNumber, administeredByName: dto.administeredByName, clinicName: dto.clinicName, documentId: dto.documentId, notes: dto.notes, source: 'OWNER', verificationStatus: 'OWNER_REPORTED', recordedById: user.id },
      });
      await this.syncReminders(tx, r.id);
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'vaccination.create', entityType: 'vaccination', entityId: row.id, meta });
    return row;
  }

  /** Clinic-administered vaccination (verified). */
  async createForClinic(user: AuthUser, ctx: ClinicContext, petId: string, dto: VaccinationInput & { doctorId?: string }, meta: RequestMeta) {
    await this.access.assertClinicPet(ctx, petId);
    this.validateDates(dto);
    const vac = await this.resolveVaccine(dto);
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    const doctorId = dto.doctorId ?? ctx.doctorId ?? undefined;
    const doctor = doctorId ? await this.prisma.doctor.findFirst({ where: { id: doctorId, clinicId: ctx.clinicId } }) : null;
    if (doctorId && !doctor) throw Errors.invalid('INVALID_DOCTOR', 'Doctor not found in this clinic');
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.vaccination.create({
        data: { petId, ...vac, administeredAt: asDate(dto.administeredAt)!, nextDueAt: asDate(dto.nextDueAt ?? undefined) ?? null, manufacturer: dto.manufacturer, batchNumber: dto.batchNumber, doctorId: doctor?.id, administeredByName: doctor?.displayName ?? dto.administeredByName, clinicId: ctx.clinicId, clinicName: clinic.name, notes: dto.notes, source: 'CLINIC', verificationStatus: 'VERIFIED', recordedById: user.id },
      });
      await this.syncReminders(tx, r.id);
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'vaccination.create', entityType: 'vaccination', entityId: row.id, clinicId: ctx.clinicId, meta });
    return row;
  }

  async update(user: AuthUser, id: string, dto: Partial<VaccinationInput>, meta: RequestMeta, ctx?: ClinicContext) {
    const v = await this.prisma.vaccination.findUnique({ where: { id } });
    if (!v) throw Errors.notFound('Vaccination');
    if (ctx) {
      if (v.clinicId !== ctx.clinicId) throw Errors.forbidden('Only the administering clinic can change this record');
    } else {
      await this.access.assertPet(user, v.petId, 'OWNER');
      if (v.source === 'CLINIC') throw Errors.forbidden('Clinic-verified vaccinations can only be changed by the clinic');
    }
    const merged = { administeredAt: dto.administeredAt ?? v.administeredAt.toISOString(), nextDueAt: dto.nextDueAt !== undefined ? dto.nextDueAt : v.nextDueAt?.toISOString() ?? null };
    this.validateDates(merged as VaccinationInput);
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.vaccination.update({
        where: { id },
        data: {
          administeredAt: dto.administeredAt ? asDate(dto.administeredAt) : undefined,
          nextDueAt: dto.nextDueAt !== undefined ? asDate(dto.nextDueAt ?? undefined) ?? null : undefined,
          manufacturer: dto.manufacturer, batchNumber: dto.batchNumber, notes: dto.notes,
          administeredByName: ctx ? undefined : dto.administeredByName, clinicName: ctx ? undefined : dto.clinicName,
        },
      });
      await this.syncReminders(tx, r.id);
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'vaccination.update', entityType: 'vaccination', entityId: id, clinicId: ctx?.clinicId, before: v, after: dto, meta });
    return row;
  }

  async remove(user: AuthUser, id: string, meta: RequestMeta) {
    const v = await this.prisma.vaccination.findUnique({ where: { id } });
    if (!v) throw Errors.notFound('Vaccination');
    await this.access.assertPet(user, v.petId, 'OWNER');
    if (v.source === 'CLINIC') throw Errors.forbidden('Clinic-verified vaccinations cannot be deleted');
    await this.prisma.$transaction(async (tx) => {
      await this.reminders.cancelAll(tx, 'VACCINATION', id);
      await tx.vaccination.delete({ where: { id } });
    });
    await this.audit.log({ actorId: user.id, action: 'vaccination.delete', entityType: 'vaccination', entityId: id, before: v, meta });
    return { deleted: true };
  }

  async certificate(user: AuthUser, petId: string): Promise<{ pdf: Buffer; fileName: string }> {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { species: true, breed: true, identifiers: true, primaryOwner: { select: { profile: true } } } });
    const vacs = await this.prisma.vaccination.findMany({ where: { petId }, orderBy: { administeredAt: 'desc' } });
    const chip = pet.identifiers.find((i) => i.type === 'MICROCHIP')?.value;
    const pdf = await renderPdf((doc) => {
      header(doc, 'Vaccination record', `${pet.name}${pet.isDemo ? ' (DEMO RECORD)' : ''} · generated from PetCare records`);
      section(doc, 'Pet');
      keyValues(doc, [
        ['Name', pet.name], ['Species / breed', `${pet.species.name}${pet.breed ? ` · ${pet.breed.name}` : pet.breedText ? ` · ${pet.breedText}` : ''}`],
        ['Date of birth', day(pet.dateOfBirth)], ['Microchip', chip], ['Owner', pet.primaryOwner.profile ? `${pet.primaryOwner.profile.firstName} ${pet.primaryOwner.profile.lastName}` : null],
      ]);
      section(doc, 'Vaccinations');
      table(doc, ['Vaccine', 'Given', 'Next due', 'Batch', 'Administered by', 'Verification'], vacs.map((v) => [v.vaccineName, day(v.administeredAt), day(v.nextDueAt), v.batchNumber, [v.administeredByName, v.clinicName].filter(Boolean).join(' · ') || null, v.verificationStatus === 'VERIFIED' ? 'Clinic-verified' : 'Owner-entered']), [130, 62, 62, 60, 125, 60]);
      disclaimer(doc, 'Entries marked “Owner-entered” were added by the pet owner and have not been verified by a veterinary clinic. Clinic-verified entries were recorded by the administering clinic in PetCare. Official travel or regulatory certificates must be issued by a licensed veterinarian.');
    }, { title: `${pet.name} vaccination record` });
    return { pdf, fileName: `${pet.name.replace(/[^\w-]+/g, '_')}-vaccinations.pdf` };
  }
}

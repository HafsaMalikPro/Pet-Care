import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { day, disclaimer, header, keyValues, renderPdf, section, table } from '../../infrastructure/pdf/pdf';
import { QueueService } from '../../infrastructure/queues/queue.service';
import { QUEUES } from '../../infrastructure/queues/queue-names';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AccessService } from '../permissions/access.service';

/**
 * Universal Pet Medical Passport (signature feature #1) and account data export.
 * Exports never depend on a paid plan (Part 15.3) and are generated asynchronously.
 */
@Injectable()
export class ExportsService {
  private readonly logger = new Logger(ExportsService.name);
  constructor(private readonly prisma: PrismaService, private readonly access: AccessService, private readonly storage: StorageService, private readonly queues: QueueService, private readonly audit: AuditService) {}

  /** Complete, portable history of one pet, independent of any clinic. */
  async passport(petId: string) {
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: { species: true, breed: true, identifiers: true, allergies: true, conditions: true, insurance: true, emergencyContacts: true, primaryOwner: { select: { email: true, profile: { select: { firstName: true, lastName: true, phone: true } } } } } });
    const [vaccinations, prescriptions, consultations, diagnoses, treatments, labResults, weights, documents, records] = await Promise.all([
      this.prisma.vaccination.findMany({ where: { petId }, orderBy: { administeredAt: 'desc' } }),
      this.prisma.prescription.findMany({ where: { petId, status: { not: 'DRAFT' } }, orderBy: { issuedAt: 'desc' }, include: { items: true, clinic: { select: { name: true } }, doctor: { select: { displayName: true } } } }),
      this.prisma.consultation.findMany({ where: { petId, status: 'SIGNED' }, orderBy: { startedAt: 'desc' }, include: { clinic: { select: { name: true } }, doctor: { select: { displayName: true } }, diagnoses: true, amendments: { select: { id: true } } } }),
      this.prisma.diagnosis.findMany({ where: { petId }, orderBy: { diagnosedAt: 'desc' } }),
      this.prisma.treatment.findMany({ where: { petId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.labResult.findMany({ where: { petId, OR: [{ releasedToOwnerAt: { not: null } }, { source: 'OWNER' }] }, orderBy: [{ resultDate: 'desc' }, { version: 'desc' }], include: { values: true } }),
      this.prisma.weightLog.findMany({ where: { petId }, orderBy: { measuredAt: 'desc' }, take: 100 }),
      this.prisma.medicalDocument.findMany({ where: { petId, deletedAt: null, status: 'AVAILABLE' }, orderBy: { createdAt: 'desc' }, include: { versions: { where: { uploadStatus: 'AVAILABLE' }, orderBy: { version: 'desc' }, take: 1, select: { fileName: true, checksumSha256: true, sizeBytes: true } } } }),
      this.prisma.medicalRecord.findMany({ where: { petId, deletedAt: null }, orderBy: { occurredAt: 'desc' }, include: { clinic: { select: { name: true } } } }),
    ]);
    const n = (d: { toNumber(): number } | null) => (d == null ? null : d.toNumber());
    return {
      schema: 'petcare.medical-passport/v1',
      generatedAt: new Date().toISOString(),
      isDemo: pet.isDemo,
      pet: { id: pet.id, name: pet.name, species: pet.species.name, breed: pet.breed?.name ?? pet.breedText, gender: pet.gender, dateOfBirth: pet.dateOfBirth, estimatedAgeMonths: pet.estimatedAgeMonths, weightKg: n(pet.weightKg), heightCm: n(pet.heightCm), color: pet.color, neuterStatus: pet.neuterStatus, adoptionDate: pet.adoptionDate, specialCareInstructions: pet.specialCareInstructions, dietaryRestrictions: pet.dietaryRestrictions },
      owner: { name: pet.primaryOwner.profile ? `${pet.primaryOwner.profile.firstName} ${pet.primaryOwner.profile.lastName}` : null, email: pet.primaryOwner.email, phone: pet.primaryOwner.profile?.phone ?? null },
      identifiers: pet.identifiers.map((i) => ({ type: i.type, value: i.value })),
      allergies: pet.allergies.map((a) => ({ allergen: a.allergen, reaction: a.reaction, severity: a.severity, source: a.source, verification: a.verificationStatus })),
      conditions: pet.conditions.map((c) => ({ name: c.name, status: c.status, diagnosedAt: c.diagnosedAt, source: c.source })),
      insurance: pet.insurance.map((i) => ({ provider: i.provider, policyNumber: i.policyNumber, validTo: i.validTo })),
      emergencyContacts: pet.emergencyContacts.map((c) => ({ name: c.name, phone: c.phone, relationship: c.relationship })),
      vaccinations: vaccinations.map((v) => ({ vaccine: v.vaccineName, administeredAt: v.administeredAt, nextDueAt: v.nextDueAt, batch: v.batchNumber, manufacturer: v.manufacturer, administeredBy: v.administeredByName, clinic: v.clinicName, source: v.source, verification: v.verificationStatus })),
      prescriptions: prescriptions.map((p) => ({ issuedAt: p.issuedAt, status: p.status, prescriber: p.doctor?.displayName ?? p.prescriberName, clinic: p.clinic?.name ?? null, source: p.source, items: p.items.map((i) => ({ medication: i.medicationName, strength: i.strength, dosage: i.dosage, route: i.route, frequency: i.frequency, startDate: i.startDate, endDate: i.endDate, instructions: i.instructions })) })),
      consultations: consultations.map((c) => ({ date: c.startedAt, clinic: c.clinic.name, veterinarian: c.doctor.displayName, chiefComplaint: c.chiefComplaint, assessment: c.assessment, plan: c.plan, followUpDate: c.followUpDate, diagnoses: c.diagnoses.map((d) => ({ name: d.name, differential: d.isDifferential })), amended: c.amendments.length > 0 })),
      diagnoses: diagnoses.map((d) => ({ name: d.name, code: d.code, differential: d.isDifferential, date: d.diagnosedAt })),
      treatments: treatments.map((t) => ({ type: t.type, name: t.name, status: t.status, startDate: t.startDate, endDate: t.endDate })),
      labResults: labResults.map((r) => ({ date: r.resultDate, laboratory: r.laboratory, version: r.version, source: r.source, vetComments: r.vetComments, values: r.values.map((v) => ({ analyte: v.analyte, value: v.value, unit: v.unit, referenceLow: n(v.referenceLow), referenceHigh: n(v.referenceHigh), referenceText: v.referenceText, flag: v.flag })) })),
      weights: weights.map((w) => ({ date: w.measuredAt, weightKg: w.weightKg.toNumber(), source: w.source })),
      records: records.map((r) => ({ date: r.occurredAt, type: r.recordType, title: r.title, source: r.source, verification: r.verificationStatus, clinic: r.clinic?.name ?? null, summary: (r.content as { summary?: string })?.summary ?? null })),
      documents: documents.map((d) => ({ title: d.title, category: d.category, uploadedAt: d.createdAt, source: d.source, fileName: d.versions[0]?.fileName, sha256: d.versions[0]?.checksumSha256 })),
    };
  }

  async passportFor(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    return this.passport(petId);
  }

  async requestPassport(user: AuthUser, petId: string, format: 'PDF' | 'JSON', meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    const recent = await this.prisma.dataExport.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
    if (recent >= 10) throw new AppError('RATE_LIMITED', 'Too many exports in the last hour', 429);
    const exp = await this.prisma.dataExport.create({ data: { userId: user.id, petId, kind: 'MEDICAL_PASSPORT', format } });
    await this.audit.log({ actorId: user.id, action: 'export.passport_requested', entityType: 'pet', entityId: petId, metadata: { format }, meta });
    await this.enqueue(exp.id);
    return this.prisma.dataExport.findUniqueOrThrow({ where: { id: exp.id } });
  }

  async requestAccountExport(user: AuthUser, meta: RequestMeta) {
    const exp = await this.prisma.dataExport.create({ data: { userId: user.id, kind: 'ACCOUNT', format: 'JSON' } });
    await this.audit.log({ actorId: user.id, action: 'export.account_requested', entityType: 'user', entityId: user.id, meta });
    await this.enqueue(exp.id);
    return this.prisma.dataExport.findUniqueOrThrow({ where: { id: exp.id } });
  }

  private async enqueue(id: string) {
    if (process.env.QUEUE_INLINE === 'true') return this.generate(id);
    await this.queues.add(QUEUES.exports, 'generate', { exportId: id }, { jobId: `export-${id}` });
  }

  /** Worker entry point (idempotent). */
  async generate(id: string) {
    const exp = await this.prisma.dataExport.findUnique({ where: { id } });
    if (!exp || exp.status === 'READY') return;
    await this.prisma.dataExport.update({ where: { id }, data: { status: 'PROCESSING' } });
    try {
      let body: Buffer;
      let ext: string;
      if (exp.kind === 'MEDICAL_PASSPORT') {
        const p = await this.passport(exp.petId!);
        if (exp.format === 'JSON') { body = Buffer.from(JSON.stringify(p, null, 2)); ext = 'json'; } else { body = await this.passportPdf(p); ext = 'pdf'; }
      } else {
        body = Buffer.from(JSON.stringify(await this.accountData(exp.userId), null, 2));
        ext = 'json';
      }
      const key = `exports/${exp.userId}/${id}.${ext}`;
      await this.storage.putObject(key, body, ext === 'pdf' ? 'application/pdf' : 'application/json');
      await this.prisma.dataExport.update({ where: { id }, data: { status: 'READY', storageKey: key, completedAt: new Date(), expiresAt: new Date(Date.now() + 7 * 86_400_000) } });
    } catch (e) {
      this.logger.error(`Export ${id} failed: ${(e as Error).message}`);
      await this.prisma.dataExport.update({ where: { id }, data: { status: 'FAILED', error: 'Generation failed. Please try again.' } });
      throw e;
    }
  }

  list(user: AuthUser) {
    return this.prisma.dataExport.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, kind: true, format: true, status: true, error: true, createdAt: true, completedAt: true, expiresAt: true, pet: { select: { id: true, name: true } } } });
  }

  async download(user: AuthUser, id: string) {
    const exp = await this.prisma.dataExport.findFirst({ where: { id, userId: user.id }, include: { pet: { select: { name: true } } } });
    if (!exp) throw Errors.notFound('Export');
    if (exp.status !== 'READY' || !exp.storageKey) throw Errors.conflict('NOT_READY', 'This export is not ready yet');
    if (exp.expiresAt && exp.expiresAt < new Date()) throw Errors.conflict('EXPORT_EXPIRED', 'This export link expired. Create a new export.');
    const name = exp.kind === 'ACCOUNT' ? 'petcare-account-export.json' : `${(exp.pet?.name ?? 'pet').replace(/[^\w-]+/g, '_')}-medical-passport.${exp.format === 'PDF' ? 'pdf' : 'json'}`;
    return this.storage.getDownloadUrl(exp.storageKey, name, exp.format === 'PDF' ? 'application/pdf' : 'application/json', false);
  }

  private async accountData(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, createdAt: true, profile: true, notificationPrefs: true, householdMembers: { select: { householdId: true, role: true, status: true } } } });
    const pets = await this.prisma.pet.findMany({ where: { primaryOwnerId: userId }, select: { id: true } });
    const [appointments, invoices, notifications, logins] = await Promise.all([
      this.prisma.appointment.findMany({ where: { bookedById: userId, status: { not: 'DRAFT' } }, select: { reference: true, startAt: true, status: true, reason: true, clinic: { select: { name: true } } } }),
      this.prisma.invoice.findMany({ where: { ownerId: userId, status: { not: 'DRAFT' } }, select: { number: true, issuedAt: true, total: true, currency: true, status: true, clinic: { select: { name: true } } } }),
      this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 500, select: { category: true, title: true, body: true, createdAt: true, readAt: true } }),
      this.prisma.loginEvent.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200, select: { success: true, method: true, ipAddress: true, createdAt: true } }),
    ]);
    return { schema: 'petcare.account-export/v1', generatedAt: new Date().toISOString(), user, pets: await Promise.all(pets.map((p) => this.passport(p.id))), appointments, invoices: invoices.map((i) => ({ ...i, total: i.total.toNumber() })), notifications, loginHistory: logins };
  }

  private passportPdf(p: Awaited<ReturnType<ExportsService['passport']>>) {
    const d = (x: Date | string | null | undefined) => (x ? day(new Date(x)) : '—');
    return renderPdf((doc) => {
      header(doc, `Medical passport · ${p.pet.name}`, `Portable PetCare medical history${p.isDemo ? ' (DEMO RECORD)' : ''} · generated ${p.generatedAt.slice(0, 10)}`);
      section(doc, 'Pet');
      keyValues(doc, [['Name', p.pet.name], ['Species / breed', `${p.pet.species}${p.pet.breed ? ` · ${p.pet.breed}` : ''}`], ['Sex', p.pet.gender.toLowerCase()], ['Date of birth', d(p.pet.dateOfBirth)], ['Neutering', p.pet.neuterStatus.toLowerCase()], ['Weight', p.pet.weightKg ? `${p.pet.weightKg} kg` : null], ['Identifiers', p.identifiers.map((i) => `${i.type.toLowerCase()} ${i.value}`).join(', ')], ['Owner', `${p.owner.name ?? ''} · ${p.owner.phone ?? p.owner.email}`], ['Emergency contact', p.emergencyContacts.map((c) => `${c.name} ${c.phone}`).join(', ')], ['Insurance', p.insurance.map((i) => `${i.provider} ${i.policyNumber}`).join(', ')], ['Special care', p.pet.specialCareInstructions]]);
      section(doc, 'Allergies & conditions');
      table(doc, ['Item', 'Details', 'Source'], [...p.allergies.map((a) => [`Allergy: ${a.allergen}`, [a.reaction, a.severity.toLowerCase()].filter(Boolean).join(' · '), a.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-entered']), ...p.conditions.map((c) => [`Condition: ${c.name}`, `${c.status.toLowerCase()}${c.diagnosedAt ? ` since ${d(c.diagnosedAt)}` : ''}`, c.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-entered'])], [180, 220, 99]);
      section(doc, 'Vaccinations');
      table(doc, ['Vaccine', 'Given', 'Next due', 'Batch', 'Verification'], p.vaccinations.map((v) => [v.vaccine, d(v.administeredAt), d(v.nextDueAt), v.batch, v.verification === 'VERIFIED' ? 'Clinic-verified' : 'Owner-entered']), [160, 70, 70, 100, 99]);
      section(doc, 'Medications & prescriptions');
      table(doc, ['Medication', 'Dosage', 'Period', 'Prescriber', 'Status'], p.prescriptions.flatMap((r) => r.items.map((i) => [`${i.medication}${i.strength ? ` ${i.strength}` : ''}`, `${i.dosage}, ${i.frequency}`, `${d(i.startDate)} – ${i.endDate ? d(i.endDate) : 'ongoing'}`, r.prescriber ?? (r.source === 'OWNER' ? 'Owner-entered' : '—'), r.status.toLowerCase()])), [120, 120, 100, 90, 69]);
      section(doc, 'Consultations');
      table(doc, ['Date', 'Clinic · vet', 'Complaint', 'Assessment / diagnoses'], p.consultations.map((c) => [d(c.date), `${c.clinic} · ${c.veterinarian}`, c.chiefComplaint, [c.assessment, c.diagnoses.map((x) => (x.differential ? `DDx ${x.name}` : x.name)).join(', ')].filter(Boolean).join(' · ') + (c.amended ? ' (amended)' : '')]), [60, 130, 120, 189]);
      section(doc, 'Laboratory results');
      for (const r of p.labResults) {
        doc.font('Helvetica-Bold').fontSize(9).text(`${d(r.date)}${r.laboratory ? ` · ${r.laboratory}` : ''}${r.version > 1 ? ` · version ${r.version}` : ''}`).font('Helvetica');
        table(doc, ['Test', 'Result', 'Reference', 'Flag'], r.values.map((v) => [v.analyte, `${v.value} ${v.unit ?? ''}`, v.referenceText ?? (v.referenceLow != null || v.referenceHigh != null ? `${v.referenceLow ?? ''}–${v.referenceHigh ?? ''}` : '—'), v.flag === 'NORMAL' ? 'within range' : v.flag.toLowerCase()]), [170, 110, 130, 89]);
        if (r.vetComments) doc.fontSize(8.5).text(`Veterinarian: ${r.vetComments}`).moveDown(0.4);
      }
      if (!p.labResults.length) doc.fontSize(9).text('No laboratory results.');
      section(doc, 'Other records & documents');
      table(doc, ['Date', 'Record', 'Source'], [...p.records.filter((r) => r.type !== 'CONSULTATION_NOTE').map((r) => [d(r.date), r.title, r.source === 'CLINIC' ? `Clinic${r.clinic ? ` · ${r.clinic}` : ''}` : 'Owner-entered']), ...p.documents.map((x) => [d(x.uploadedAt), `Document: ${x.title}`, x.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-uploaded'])], [70, 300, 129]);
      disclaimer(doc, 'This passport is a summary of records stored in PetCare. “Clinic-verified” entries were recorded by veterinary clinics on PetCare; “Owner-entered” entries were added by the owner and are not verified. Values outside a laboratory reference range are not a diagnosis. For official certificates, consult a licensed veterinarian. Document integrity can be checked against the listed SHA-256 checksums in the JSON export.');
    }, { title: `${p.pet.name} medical passport` });
  }
}

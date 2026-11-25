import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';

export type TimelineType =
  | 'CONSULTATION' | 'VACCINATION' | 'DIAGNOSIS' | 'PRESCRIPTION' | 'MEDICATION_CHANGE' | 'LAB_ORDER' | 'LAB_RESULT'
  | 'TREATMENT' | 'SURGERY' | 'ALLERGY' | 'WEIGHT' | 'DOCUMENT' | 'RECORD';

export interface TimelineEntry {
  id: string;
  type: TimelineType;
  title: string;
  detail?: string | null;
  occurredAt: Date;
  source: 'OWNER' | 'CLINIC' | 'SYSTEM';
  author: string | null;
  clinic: { id: string; name: string } | null;
  verificationStatus: string;
  attachments: { id: string; title: string }[];
  edited: boolean;
  link?: string;
}

export interface TimelineScope {
  /** owner view: everything (lab results only once released). Clinic view: restricted per consent. */
  viewer: 'OWNER' | 'CLINIC';
  clinicId?: string;
  fullHistory?: boolean;
}

/**
 * Chronological medical timeline (Part 5.4). Every entry shows title, date, source, author, clinic,
 * verification status, attachments and whether it was edited; owner-entered data is clearly distinguished
 * from clinic-verified records.
 */
@Injectable()
export class TimelineService {
  constructor(private readonly prisma: PrismaService) {}

  async build(petId: string, scope: TimelineScope, opts: { types?: TimelineType[]; limit?: number; before?: Date } = {}): Promise<TimelineEntry[]> {
    const limit = Math.min(opts.limit ?? 100, 300);
    const before = opts.before ?? new Date(Date.now() + 365 * 86_400_000);
    const want = (t: TimelineType) => !opts.types?.length || opts.types.includes(t);
    // Clinic without full-history consent: only its own clinical data (plus safety basics: allergies, vaccinations).
    const clinicOnly = scope.viewer === 'CLINIC' && !scope.fullHistory ? { clinicId: scope.clinicId } : {};
    const take = limit;

    const names = new Map<string, string>();
    const clinics = new Map<string, string>();
    const [consultations, vaccinations, diagnoses, prescriptions, changes, labOrders, labResults, treatments, allergies, weights, documents, records] = await Promise.all([
      want('CONSULTATION') ? this.prisma.consultation.findMany({ where: { petId, ...clinicOnly, startedAt: { lt: before } }, orderBy: { startedAt: 'desc' }, take, include: { doctor: { select: { displayName: true } }, clinic: { select: { id: true, name: true } }, amendments: { select: { id: true } } } }) : [],
      want('VACCINATION') ? this.prisma.vaccination.findMany({ where: { petId, administeredAt: { lt: before } }, orderBy: { administeredAt: 'desc' }, take }) : [],
      want('DIAGNOSIS') ? this.prisma.diagnosis.findMany({ where: { petId, ...clinicOnly, diagnosedAt: { lt: before } }, orderBy: { diagnosedAt: 'desc' }, take }) : [],
      want('PRESCRIPTION') ? this.prisma.prescription.findMany({ where: { petId, ...(scope.viewer === 'CLINIC' && !scope.fullHistory ? { clinicId: scope.clinicId } : {}), status: { not: 'DRAFT' }, issuedAt: { lt: before } }, orderBy: { issuedAt: 'desc' }, take, include: { items: { select: { medicationName: true, strength: true } }, doctor: { select: { displayName: true } }, clinic: { select: { id: true, name: true } } } }) : [],
      want('MEDICATION_CHANGE') ? this.prisma.medicationChange.findMany({ where: { prescription: { petId, ...(scope.viewer === 'CLINIC' && !scope.fullHistory ? { clinicId: scope.clinicId } : {}) }, changeType: { in: ['UPDATED', 'DISCONTINUED'] }, createdAt: { lt: before } }, orderBy: { createdAt: 'desc' }, take, include: { prescription: { select: { id: true, clinicId: true, items: { select: { medicationName: true } } } } } }) : [],
      want('LAB_ORDER') ? this.prisma.labOrder.findMany({ where: { petId, ...clinicOnly, requestedAt: { lt: before } }, orderBy: { requestedAt: 'desc' }, take, include: { items: { select: { testName: true } }, doctor: { select: { displayName: true } }, clinic: { select: { id: true, name: true } } } }) : [],
      want('LAB_RESULT') ? this.prisma.labResult.findMany({ where: { petId, ...(scope.viewer === 'OWNER' ? { OR: [{ releasedToOwnerAt: { not: null } }, { source: 'OWNER' }] } : scope.fullHistory ? {} : { clinicId: scope.clinicId }), resultDate: { lt: before } }, orderBy: { resultDate: 'desc' }, take, include: { attachments: { include: { document: { select: { id: true, title: true } } } }, values: { select: { flag: true } } } }) : [],
      want('TREATMENT') || want('SURGERY') ? this.prisma.treatment.findMany({ where: { petId, ...clinicOnly, createdAt: { lt: before } }, orderBy: { createdAt: 'desc' }, take }) : [],
      want('ALLERGY') ? this.prisma.petAllergy.findMany({ where: { petId, createdAt: { lt: before } }, orderBy: { createdAt: 'desc' }, take }) : [],
      want('WEIGHT') ? this.prisma.weightLog.findMany({ where: { petId, measuredAt: { lt: before } }, orderBy: { measuredAt: 'desc' }, take: Math.min(take, 30) }) : [],
      want('DOCUMENT') ? this.prisma.medicalDocument.findMany({ where: { petId, deletedAt: null, status: 'AVAILABLE', ...(scope.viewer === 'CLINIC' && !scope.fullHistory ? { clinicId: scope.clinicId } : {}), createdAt: { lt: before } }, orderBy: { createdAt: 'desc' }, take }) : [],
      want('RECORD') ? this.prisma.medicalRecord.findMany({ where: { petId, deletedAt: null, ...(scope.viewer === 'CLINIC' && !scope.fullHistory ? { clinicId: scope.clinicId } : {}), recordType: { in: ['NOTE', 'PROCEDURE', 'IMAGING', 'OTHER', 'SURGERY'] }, occurredAt: { lt: before } }, orderBy: { occurredAt: 'desc' }, take, include: { documents: { select: { id: true, title: true } }, clinic: { select: { id: true, name: true } } } }) : [],
    ]);

    const userIds = new Set<string>();
    [...vaccinations, ...allergies, ...weights].forEach((r) => userIds.add((r as { recordedById: string }).recordedById));
    documents.forEach((d) => userIds.add(d.uploadedById));
    records.forEach((r) => userIds.add(r.authorId));
    const clinicIds = new Set<string>();
    [...vaccinations, ...diagnoses, ...treatments, ...documents, ...labResults].forEach((r) => (r as { clinicId?: string | null }).clinicId && clinicIds.add((r as { clinicId: string }).clinicId));
    const [users, clinicRows] = await Promise.all([
      this.prisma.userProfile.findMany({ where: { userId: { in: [...userIds] } }, select: { userId: true, firstName: true, lastName: true } }),
      this.prisma.clinic.findMany({ where: { id: { in: [...clinicIds] } }, select: { id: true, name: true } }),
    ]);
    users.forEach((u) => names.set(u.userId, `${u.firstName} ${u.lastName}`));
    clinicRows.forEach((c) => clinics.set(c.id, c.name));
    const clinicRef = (id?: string | null) => (id && clinics.get(id) ? { id, name: clinics.get(id)! } : null);
    const out: TimelineEntry[] = [];

    for (const c of consultations) out.push({ id: c.id, type: 'CONSULTATION', title: c.chiefComplaint ? `Consultation: ${c.chiefComplaint}` : 'Veterinary consultation', detail: c.assessment, occurredAt: c.startedAt, source: 'CLINIC', author: c.doctor.displayName, clinic: c.clinic, verificationStatus: c.status === 'SIGNED' ? (c.amendments.length ? 'AMENDED' : 'VERIFIED') : 'DRAFT', attachments: [], edited: c.amendments.length > 0, link: `consultations/${c.id}` });
    for (const v of vaccinations) out.push({ id: v.id, type: 'VACCINATION', title: `Vaccination: ${v.vaccineName}`, detail: v.nextDueAt ? `Next due ${v.nextDueAt.toISOString().slice(0, 10)}` : null, occurredAt: v.administeredAt, source: v.source, author: v.administeredByName ?? names.get(v.recordedById) ?? null, clinic: clinicRef(v.clinicId) ?? (v.clinicName ? { id: '', name: v.clinicName } : null), verificationStatus: v.verificationStatus, attachments: [], edited: v.updatedAt.getTime() - v.createdAt.getTime() > 1000 });
    for (const d of diagnoses) out.push({ id: d.id, type: 'DIAGNOSIS', title: `${d.isDifferential ? 'Differential diagnosis' : 'Diagnosis'}: ${d.name}`, detail: d.notes, occurredAt: d.diagnosedAt, source: 'CLINIC', author: null, clinic: clinicRef(d.clinicId), verificationStatus: 'VERIFIED', attachments: [], edited: false });
    for (const p of prescriptions) out.push({ id: p.id, type: 'PRESCRIPTION', title: `Prescription: ${p.items.map((i) => [i.medicationName, i.strength].filter(Boolean).join(' ')).join(', ')}`, detail: p.status === 'DISCONTINUED' ? `Discontinued${p.discontinueReason ? `: ${p.discontinueReason}` : ''}` : null, occurredAt: p.issuedAt, source: p.source, author: p.doctor?.displayName ?? p.prescriberName ?? null, clinic: p.clinic, verificationStatus: p.source === 'CLINIC' ? 'VERIFIED' : 'OWNER_REPORTED', attachments: [], edited: p.version > 1, link: `prescriptions/${p.id}` });
    for (const m of changes) out.push({ id: m.id, type: 'MEDICATION_CHANGE', title: `Medication ${m.changeType === 'DISCONTINUED' ? 'discontinued' : 'changed'}: ${m.prescription.items.map((i) => i.medicationName).join(', ')}`, detail: m.reason, occurredAt: m.createdAt, source: m.prescription.clinicId ? 'CLINIC' : 'OWNER', author: null, clinic: clinicRef(m.prescription.clinicId), verificationStatus: m.prescription.clinicId ? 'VERIFIED' : 'OWNER_REPORTED', attachments: [], edited: false, link: `prescriptions/${m.prescription.id}` });
    for (const o of labOrders) out.push({ id: o.id, type: 'LAB_ORDER', title: `Lab test ordered: ${o.items.map((i) => i.testName).join(', ')}`, detail: `Status: ${o.status.replace(/_/g, ' ').toLowerCase()}`, occurredAt: o.requestedAt, source: 'CLINIC', author: o.doctor.displayName, clinic: o.clinic, verificationStatus: 'VERIFIED', attachments: [], edited: false });
    for (const r of labResults) {
      const abnormal = r.values.filter((v) => v.flag !== 'NORMAL').length;
      out.push({ id: r.id, type: 'LAB_RESULT', title: `Lab results${r.laboratory ? ` · ${r.laboratory}` : ''}`, detail: abnormal ? `${abnormal} value(s) outside the reference range. Discuss with your veterinarian.` : r.summary, occurredAt: r.resultDate, source: r.source, author: null, clinic: clinicRef(r.clinicId), verificationStatus: r.source === 'OWNER' ? 'OWNER_REPORTED' : r.reviewedAt ? 'VERIFIED' : 'DRAFT', attachments: r.attachments.map((a) => a.document), edited: r.version > 1, link: `lab-results/${r.id}` });
    }
    for (const t of treatments) {
      const type: TimelineType = t.type === 'SURGERY' ? 'SURGERY' : 'TREATMENT';
      if (!want(type)) continue;
      out.push({ id: t.id, type, title: `${type === 'SURGERY' ? 'Surgery' : 'Treatment'}: ${t.name}`, detail: t.description, occurredAt: t.startDate ?? t.createdAt, source: 'CLINIC', author: null, clinic: clinicRef(t.clinicId), verificationStatus: 'VERIFIED', attachments: [], edited: false });
    }
    for (const a of allergies) out.push({ id: a.id, type: 'ALLERGY', title: `Allergy recorded: ${a.allergen}`, detail: a.reaction, occurredAt: a.createdAt, source: a.source, author: names.get(a.recordedById) ?? null, clinic: clinicRef(a.clinicId), verificationStatus: a.verificationStatus, attachments: [], edited: false });
    for (const w of weights) out.push({ id: w.id, type: 'WEIGHT', title: `Weight: ${w.weightKg.toNumber()} kg`, detail: w.notes, occurredAt: w.measuredAt, source: w.source, author: names.get(w.recordedById) ?? null, clinic: null, verificationStatus: w.source === 'CLINIC' ? 'VERIFIED' : 'OWNER_REPORTED', attachments: [], edited: false });
    for (const d of documents) out.push({ id: d.id, type: 'DOCUMENT', title: `Document: ${d.title}`, detail: d.category.replace(/_/g, ' ').toLowerCase(), occurredAt: d.createdAt, source: d.source, author: names.get(d.uploadedById) ?? null, clinic: clinicRef(d.clinicId), verificationStatus: d.verificationStatus, attachments: [{ id: d.id, title: d.title }], edited: d.currentVersion > 1 });
    for (const r of records) out.push({ id: r.id, type: r.recordType === 'SURGERY' ? 'SURGERY' : 'RECORD', title: r.title, detail: typeof (r.content as { summary?: string })?.summary === 'string' ? (r.content as { summary: string }).summary : null, occurredAt: r.occurredAt, source: r.source, author: names.get(r.authorId) ?? null, clinic: r.clinic, verificationStatus: r.verificationStatus, attachments: r.documents, edited: r.version > 1, link: `medical-records/${r.id}` });

    return out.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()).slice(0, limit);
  }
}

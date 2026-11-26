import { Injectable } from '@nestjs/common';
import { InteractionReview, InteractionSeverity, Prisma } from '@prisma/client';
import type { AuthUser } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';

/** Exact matching only: case, surrounding space and repeated spaces are ignored; nothing else. No fuzzy matching. */
export const normalizeSubstance = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const pair = (a: string, b: string): [string, string] => { const x = normalizeSubstance(a), y = normalizeSubstance(b); return x < y ? [x, y] : [y, x]; };
export const BLOCKING: InteractionSeverity[] = ['CONTRAINDICATED', 'MAJOR'];

export interface SourceInput { name: string; version: string; licenceReference: string; licensee: string; effectiveDate: string }
export interface InteractionInput { substanceA: string; substanceB: string; severity: InteractionSeverity; species?: string[]; summary: string; management?: string; citation: string }
export interface CheckItem { medicationId?: string; medicationName: string; activeIngredient?: string }
export interface InteractionWarning {
  interactionId: string; severity: InteractionSeverity; blocking: boolean;
  substances: [string, string]; between: { a: string; b: string; withExisting: boolean };
  summary: string; management: string | null; citation: string;
  source: { name: string; version: string; licenceReference: string };
  reviewedBy: { name: string | null; credentials: string | null; reviewedAt: Date | null };
}
export interface InteractionCheck { checkedAt: string; dataLoaded: boolean; warnings: InteractionWarning[]; disclaimer: string }
export const DISCLAIMER = 'Interaction checks use only approved entries from licensed sources and do not replace clinical judgement. An absence of warnings does not mean a combination is safe.';

/**
 * Veterinary drug-interaction checks, from licensed source data only. PetCare contains no interaction data of its
 * own and never generates any (no AI). Imported rows are unusable until a clinical reviewer other than the importer
 * approves them; only approved rows of active sources produce warnings.
 */
@Injectable()
export class DrugInteractionsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async importSource(actor: AuthUser, d: { source: SourceInput; interactions: InteractionInput[] }, meta: RequestMeta) {
    const seen = new Set<string>();
    const rows = d.interactions.map((r, i) => {
      const [a, b] = pair(r.substanceA, r.substanceB);
      if (!a || !b || a === b) throw Errors.invalid('INVALID_INTERACTION', `Row ${i + 1}: two different substances are required`);
      if (seen.has(`${a}|${b}`)) throw Errors.invalid('DUPLICATE_INTERACTION', `Row ${i + 1}: ${a} + ${b} appears twice`);
      seen.add(`${a}|${b}`);
      return { substanceA: a, substanceB: b, severity: r.severity, species: (r.species ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean), summary: r.summary.trim(), management: r.management?.trim() || null, citation: r.citation.trim(), importedById: actor.id };
    });
    if (await this.prisma.drugInteractionSource.count({ where: { name: d.source.name, version: d.source.version } })) throw Errors.conflict('SOURCE_EXISTS', 'This source version was already imported');
    const source = await this.prisma.$transaction(async (tx) => {
      const s = await tx.drugInteractionSource.create({ data: { ...d.source, effectiveDate: new Date(d.source.effectiveDate), importedById: actor.id } });
      await tx.drugInteraction.createMany({ data: rows.map((r) => ({ ...r, sourceId: s.id })) });
      return s;
    });
    await this.audit.log({ actorId: actor.id, action: 'drug_interactions.import', entityType: 'drug_interaction_source', entityId: source.id, metadata: { name: source.name, version: source.version, rows: rows.length }, meta });
    return { ...source, imported: rows.length, status: 'PENDING_REVIEW' as const };
  }

  sources() {
    return this.prisma.drugInteractionSource.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { interactions: true } } } });
  }

  interactions(q: { reviewStatus?: InteractionReview; sourceId?: string; page?: number; pageSize?: number }) {
    const take = Math.min(q.pageSize ?? 50, 200);
    return this.prisma.drugInteraction.findMany({ where: { reviewStatus: q.reviewStatus, sourceId: q.sourceId }, orderBy: [{ substanceA: 'asc' }, { substanceB: 'asc' }], skip: ((q.page ?? 1) - 1) * take, take, include: { source: { select: { name: true, version: true, licenceReference: true, isActive: true } } } });
  }

  async setSourceActive(actor: AuthUser, id: string, isActive: boolean, meta: RequestMeta) {
    const s = await this.prisma.drugInteractionSource.findUnique({ where: { id } });
    if (!s) throw Errors.notFound('Source');
    const r = await this.prisma.drugInteractionSource.update({ where: { id }, data: { isActive } });
    await this.audit.log({ actorId: actor.id, action: isActive ? 'drug_interactions.source_activate' : 'drug_interactions.source_deactivate', entityType: 'drug_interaction_source', entityId: id, meta });
    return r;
  }

  /** A clinical reviewer (not the importer) approves or rejects one row, signing with their name and credentials. */
  async review(actor: AuthUser, id: string, d: { decision: 'APPROVED' | 'REJECTED'; reviewerName: string; reviewerCredentials: string; note?: string }, meta: RequestMeta) {
    const row = await this.prisma.drugInteraction.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Interaction');
    if (row.importedById === actor.id) throw Errors.forbidden('Entries must be reviewed by someone other than the person who imported them');
    const r = await this.prisma.drugInteraction.updateMany({ where: { id, reviewStatus: 'PENDING_REVIEW' }, data: { reviewStatus: d.decision, reviewedById: actor.id, reviewerName: d.reviewerName.trim(), reviewerCredentials: d.reviewerCredentials.trim(), reviewNote: d.note?.trim() || null, reviewedAt: new Date() } });
    if (!r.count) throw Errors.conflict('ALREADY_REVIEWED', 'This entry was already reviewed');
    await this.audit.log({ actorId: actor.id, action: `drug_interactions.${d.decision === 'APPROVED' ? 'approve' : 'reject'}`, entityType: 'drug_interaction', entityId: id, metadata: { reviewerName: d.reviewerName, reviewerCredentials: d.reviewerCredentials }, meta });
    return this.prisma.drugInteraction.findUniqueOrThrow({ where: { id } });
  }

  private async substancesOf(items: CheckItem[]) {
    const ids = items.map((i) => i.medicationId).filter((x): x is string => Boolean(x));
    const catalog = new Map((ids.length ? await this.prisma.medicationCatalog.findMany({ where: { id: { in: ids } }, select: { id: true, activeIngredient: true } }) : []).map((c) => [c.id, c.activeIngredient]));
    return items.map((i) => ({ label: i.medicationName, names: [...new Set([i.medicationName, i.activeIngredient, i.medicationId ? catalog.get(i.medicationId) : undefined].filter((x): x is string => Boolean(x?.trim())).map(normalizeSubstance))] }));
  }

  /**
   * Checks new items against each other and against the pet's active medications. Pure lookup: approved rows of
   * active sources, exact normalized names, species filter.
   */
  async check(petId: string, items: CheckItem[]): Promise<InteractionCheck> {
    const dataLoaded = (await this.prisma.drugInteraction.count({ where: { reviewStatus: 'APPROVED', source: { isActive: true } }, take: 1 })) > 0;
    const base = { checkedAt: new Date().toISOString(), dataLoaded, disclaimer: DISCLAIMER };
    if (!dataLoaded || !items.length) return { ...base, warnings: [] };
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: petId }, select: { species: { select: { code: true } } } });
    const today = new Date(new Date().toISOString().slice(0, 10));
    const existing = await this.prisma.prescriptionItem.findMany({ where: { prescription: { petId, status: 'ACTIVE' }, OR: [{ endDate: null }, { endDate: { gte: today } }] }, select: { medicationId: true, medicationName: true, activeIngredient: true } });
    const fresh = await this.substancesOf(items);
    const current = await this.substancesOf(existing.map((e) => ({ medicationId: e.medicationId ?? undefined, medicationName: e.medicationName, activeIngredient: e.activeIngredient ?? undefined })));
    const candidates: { a: string; b: string; la: string; lb: string; withExisting: boolean }[] = [];
    const cross = (x: { label: string; names: string[] }, y: { label: string; names: string[] }, withExisting: boolean) => { for (const a of x.names) for (const b of y.names) if (a !== b) { const [p, q] = pair(a, b); candidates.push({ a: p, b: q, la: x.label, lb: y.label, withExisting }); } };
    fresh.forEach((x, i) => { fresh.slice(i + 1).forEach((y) => cross(x, y, false)); current.forEach((y) => cross(x, y, true)); });
    if (!candidates.length) return { ...base, warnings: [] };
    const rows = await this.prisma.drugInteraction.findMany({
      where: { reviewStatus: 'APPROVED', source: { isActive: true }, OR: candidates.map((c) => ({ substanceA: c.a, substanceB: c.b })) },
      include: { source: { select: { name: true, version: true, licenceReference: true } } },
    });
    const species = pet.species.code.toUpperCase();
    const order: InteractionSeverity[] = ['CONTRAINDICATED', 'MAJOR', 'MODERATE', 'MINOR'];
    const out = new Map<string, InteractionWarning>();
    for (const r of rows) {
      if (r.species.length && !r.species.includes(species)) continue;
      const c = candidates.find((x) => x.a === r.substanceA && x.b === r.substanceB)!;
      if (out.has(r.id)) continue;
      out.set(r.id, {
        interactionId: r.id, severity: r.severity, blocking: BLOCKING.includes(r.severity), substances: [r.substanceA, r.substanceB], between: { a: c.la, b: c.lb, withExisting: c.withExisting },
        summary: r.summary, management: r.management, citation: r.citation, source: r.source, reviewedBy: { name: r.reviewerName, credentials: r.reviewerCredentials, reviewedAt: r.reviewedAt },
      });
    }
    return { ...base, warnings: [...out.values()].sort((x, y) => order.indexOf(x.severity) - order.indexOf(y.severity)) };
  }

  /**
   * Enforcement at clinic prescribing: contraindicated or major warnings block until the prescriber acknowledges
   * them with a reason. Returns the record to store on the prescription.
   */
  async enforce(petId: string, items: CheckItem[], ack: { reason: string; interactionIds: string[] } | undefined, userId: string) {
    const result = await this.check(petId, items);
    const blocking = result.warnings.filter((w) => w.blocking);
    if (blocking.length && (!ack || blocking.some((w) => !ack.interactionIds.includes(w.interactionId)))) {
      throw new AppError('INTERACTION_ACKNOWLEDGEMENT_REQUIRED', 'Serious drug interactions found. Review each warning and record your reason to continue.', 409, result);
    }
    const record = { ...result, acknowledgement: blocking.length && ack ? { reason: ack.reason.trim(), interactionIds: blocking.map((w) => w.interactionId), by: userId, at: new Date().toISOString() } : null };
    return { record: record as unknown as Prisma.InputJsonValue, overridden: blocking.length > 0 };
  }
}

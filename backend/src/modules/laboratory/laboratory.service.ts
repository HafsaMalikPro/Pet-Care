import { Injectable } from '@nestjs/common';
import { LabFlag, LabOrderStatus, LabPriority, LabTestType, Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { TenantContext } from '../../infrastructure/database/tenant-context';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { OutboxService } from '../../infrastructure/queues/outbox.service';
import { AccessService } from '../permissions/access.service';

/** Allowed lab order transitions (PROJECT_DOCUMENTATION §7.2). */
const LAB_TRANSITIONS: Record<LabOrderStatus, LabOrderStatus[]> = {
  REQUESTED: ['SCHEDULED', 'SAMPLE_COLLECTED', 'CANCELLED'],
  SCHEDULED: ['SAMPLE_COLLECTED', 'CANCELLED'],
  SAMPLE_COLLECTED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['RESULT_READY'],
  RESULT_READY: ['REVIEWED'],
  REVIEWED: [],
  CANCELLED: [],
};

export interface ResultValueInput {
  analyte: string;
  value: string;
  unit?: string;
  referenceLow?: number;
  referenceHigh?: number;
  referenceText?: string;
  referenceSource?: string;
  /** Explicit flag from the laboratory report (e.g. ABNORMAL/CRITICAL for non-numeric results). */
  flag?: LabFlag;
}

export interface ResultInput {
  resultDate: string;
  laboratory?: string;
  summary?: string;
  values: ResultValueInput[];
  documentIds?: string[];
}

/**
 * Flags compare a numeric value with the reference range reported by the laboratory. This is a
 * data comparison only: it is never presented as a diagnosis (Part 12.3).
 */
export function computeFlag(v: ResultValueInput): LabFlag {
  if (v.flag && v.flag !== 'NORMAL') return v.flag;
  const n = Number(String(v.value).replace(',', '.'));
  if (Number.isNaN(n)) return v.flag ?? 'NORMAL';
  if (v.referenceLow != null && n < v.referenceLow) return 'LOW';
  if (v.referenceHigh != null && n > v.referenceHigh) return 'HIGH';
  return 'NORMAL';
}

const ORDER_INCLUDE = {
  pet: { select: { id: true, name: true, species: { select: { name: true } } } },
  doctor: { select: { id: true, displayName: true } },
  items: true,
  statusHistory: { orderBy: { createdAt: 'asc' as const } },
  results: { orderBy: { version: 'desc' as const }, include: { values: true, attachments: { include: { document: { select: { id: true, title: true } } } } } },
} satisfies Prisma.LabOrderInclude;

@Injectable()
export class LaboratoryService {
  constructor(private readonly tenant: TenantContext, private readonly prisma: PrismaService, private readonly access: AccessService, private readonly outbox: OutboxService, private readonly audit: AuditService) {}

  async createOrder(user: AuthUser, ctx: ClinicContext, dto: { petId: string; consultationId?: string; doctorId?: string; priority?: LabPriority; laboratory?: string; notes?: string; scheduledAt?: string; assignedToId?: string; items: { testType: LabTestType; testName: string }[] }, meta: RequestMeta) {
    await this.access.assertClinicPet(ctx, dto.petId);
    if (!dto.items.length) throw Errors.invalid('ITEMS_REQUIRED', 'Add at least one test');
    const doctorId = dto.doctorId ?? ctx.doctorId;
    if (!doctorId || !(await this.prisma.doctor.count({ where: { id: doctorId, clinicId: ctx.clinicId } }))) throw Errors.forbidden('An ordering veterinarian is required');
    if (dto.consultationId && !(await this.prisma.consultation.count({ where: { id: dto.consultationId, clinicId: ctx.clinicId, petId: dto.petId } }))) throw Errors.notFound('Consultation');
    if (dto.assignedToId && !(await this.prisma.clinicMember.count({ where: { clinicId: ctx.clinicId, userId: dto.assignedToId, status: 'ACTIVE' } }))) throw Errors.invalid('INVALID_ASSIGNEE', 'Assignee is not on your team');
    const order = await this.prisma.$transaction(async (tx) => {
      const o = await tx.labOrder.create({ data: { petId: dto.petId, clinicId: ctx.clinicId, consultationId: dto.consultationId, doctorId, orderedById: user.id, assignedToId: dto.assignedToId, priority: dto.priority ?? 'ROUTINE', laboratory: dto.laboratory, notes: dto.notes, scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null, status: dto.scheduledAt ? 'SCHEDULED' : 'REQUESTED', items: { create: dto.items } } });
      await tx.labOrderStatusHistory.create({ data: { orderId: o.id, toStatus: o.status, changedById: user.id, note: 'Ordered' } });
      return o;
    });
    await this.audit.log({ actorId: user.id, action: 'lab.order_create', entityType: 'lab_order', entityId: order.id, clinicId: ctx.clinicId, meta });
    return this.getOrder(ctx, order.id);
  }

  /** Lab technicians without ordering rights only see work assigned to them or unassigned. */
  private scopeFor(ctx: ClinicContext, userId: string): Prisma.LabOrderWhereInput {
    const onlyAssigned = !ctx.permissions.has('clinic:lab.order') && !ctx.permissions.has('clinic:lab.review');
    return { clinicId: ctx.clinicId, ...(onlyAssigned ? { OR: [{ assignedToId: userId }, { assignedToId: null }] } : {}) };
  }

  async listOrders(user: AuthUser, ctx: ClinicContext, q: { status?: LabOrderStatus; petId?: string; mine?: boolean; page: number; pageSize: number }) {
    const where: Prisma.LabOrderWhereInput = { AND: [this.scopeFor(ctx, user.id), { status: q.status, petId: q.petId, ...(q.mine ? { assignedToId: user.id } : {}) }] };
    const [rows, total] = await this.tenant.run(ctx.clinicId, async (db) => [
      await db.labOrder.findMany({ where, orderBy: [{ priority: 'desc' }, { requestedAt: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true, species: { select: { name: true } } } }, doctor: { select: { displayName: true } }, items: true } }),
      await db.labOrder.count({ where }),
    ] as const);
    return paginate(rows, total, q);
  }

  async getOrder(ctx: ClinicContext, id: string, userId?: string) {
    const o = await this.prisma.labOrder.findFirst({ where: { id, ...(userId ? this.scopeFor(ctx, userId) : { clinicId: ctx.clinicId }) }, include: ORDER_INCLUDE });
    if (!o) throw Errors.notFound('Lab order');
    return { ...o, results: o.results.map((r) => this.serializeResult(r)) };
  }

  private serializeResult<T extends { values: { numericValue: Prisma.Decimal | null; referenceLow: Prisma.Decimal | null; referenceHigh: Prisma.Decimal | null }[] }>(r: T) {
    return { ...r, values: r.values.map((v) => ({ ...v, numericValue: v.numericValue?.toNumber() ?? null, referenceLow: v.referenceLow?.toNumber() ?? null, referenceHigh: v.referenceHigh?.toNumber() ?? null })) };
  }

  async transition(user: AuthUser, ctx: ClinicContext, id: string, to: LabOrderStatus, note: string | undefined, meta: RequestMeta) {
    const o = await this.prisma.labOrder.findFirst({ where: { id, ...this.scopeFor(ctx, user.id) } });
    if (!o) throw Errors.notFound('Lab order');
    if (to === 'RESULT_READY' || to === 'REVIEWED') throw Errors.invalid('USE_RESULTS', 'Enter results or review them to change this status');
    if (!LAB_TRANSITIONS[o.status].includes(to)) throw Errors.conflict('INVALID_TRANSITION', `Cannot move a ${o.status.toLowerCase().replace('_', ' ')} order to ${to.toLowerCase().replace('_', ' ')}`);
    await this.prisma.$transaction([
      this.prisma.labOrder.update({ where: { id }, data: { status: to, assignedToId: o.assignedToId ?? (to === 'SAMPLE_COLLECTED' || to === 'PROCESSING' ? user.id : null) } }),
      this.prisma.labOrderStatusHistory.create({ data: { orderId: id, fromStatus: o.status, toStatus: to, changedById: user.id, note } }),
    ]);
    await this.audit.log({ actorId: user.id, action: `lab.order_${to.toLowerCase()}`, entityType: 'lab_order', entityId: id, clinicId: ctx.clinicId, meta });
    return this.getOrder(ctx, id);
  }

  private async writeResult(tx: Tx, base: { orderId?: string; petId: string; clinicId?: string | null; enteredById: string; source: 'CLINIC' | 'OWNER'; supersedesId?: string; version: number; releasedToOwnerAt?: Date | null }, dto: ResultInput) {
    if (!dto.values.length && !dto.documentIds?.length) throw Errors.invalid('RESULT_EMPTY', 'Add at least one value or attach the laboratory report');
    const r = await tx.labResult.create({
      data: {
        orderId: base.orderId, petId: base.petId, clinicId: base.clinicId, enteredById: base.enteredById, source: base.source, supersedesId: base.supersedesId, version: base.version,
        resultDate: new Date(dto.resultDate), laboratory: dto.laboratory, summary: dto.summary, releasedToOwnerAt: base.releasedToOwnerAt ?? null,
        values: {
          create: dto.values.map((v) => {
            const n = Number(String(v.value).replace(',', '.'));
            return { analyte: v.analyte, value: v.value, numericValue: Number.isNaN(n) ? null : n, unit: v.unit, referenceLow: v.referenceLow, referenceHigh: v.referenceHigh, referenceText: v.referenceText, referenceSource: v.referenceSource ?? dto.laboratory, flag: computeFlag(v) };
          }),
        },
      },
    });
    if (dto.documentIds?.length) {
      const docs = await tx.medicalDocument.count({ where: { id: { in: dto.documentIds }, petId: base.petId, deletedAt: null } });
      if (docs !== new Set(dto.documentIds).size) throw Errors.invalid('INVALID_DOCUMENTS', 'Attachments must belong to this patient');
      await tx.labAttachment.createMany({ data: dto.documentIds.map((documentId) => ({ resultId: r.id, documentId })) });
    }
    return r;
  }

  /** Enter (or correct) results. A correction creates a new version; earlier versions stay retrievable. */
  async addResults(user: AuthUser, ctx: ClinicContext, orderId: string, dto: ResultInput, meta: RequestMeta) {
    const o = await this.prisma.labOrder.findFirst({ where: { id: orderId, ...this.scopeFor(ctx, user.id) }, include: { results: { orderBy: { version: 'desc' }, take: 1 } } });
    if (!o) throw Errors.notFound('Lab order');
    if (o.status === 'CANCELLED') throw Errors.conflict('ORDER_CANCELLED', 'This order was cancelled');
    if (!['SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY', 'REVIEWED'].includes(o.status)) throw Errors.conflict('NO_SAMPLE', 'Record the sample collection before entering results');
    const prev = o.results[0];
    const result = await this.prisma.$transaction(async (tx) => {
      const r = await this.writeResult(tx, { orderId, petId: o.petId, clinicId: ctx.clinicId, enteredById: user.id, source: 'CLINIC', supersedesId: prev?.id, version: (prev?.version ?? 0) + 1 }, dto);
      await tx.labOrder.update({ where: { id: orderId }, data: { status: 'RESULT_READY' } });
      await tx.labOrderStatusHistory.create({ data: { orderId, fromStatus: o.status, toStatus: 'RESULT_READY', changedById: user.id, note: prev ? `Corrected results (version ${r.version})` : 'Results entered' } });
      await this.outbox.add(tx, { type: 'lab.result_ready', aggregateType: 'lab_result', aggregateId: r.id, payload: { orderId, clinicId: ctx.clinicId, doctorId: o.doctorId } });
      return r;
    });
    await this.audit.log({ actorId: user.id, action: 'lab.result_entered', entityType: 'lab_result', entityId: result.id, clinicId: ctx.clinicId, metadata: { version: result.version }, meta });
    return this.getOrder(ctx, orderId);
  }

  /** Veterinarian review; releases the result to the owner (who is notified). */
  async review(user: AuthUser, ctx: ClinicContext, resultId: string, dto: { vetComments?: string }, meta: RequestMeta) {
    const r = await this.prisma.labResult.findFirst({ where: { id: resultId, clinicId: ctx.clinicId }, include: { order: true } });
    if (!r) throw Errors.notFound('Lab result');
    const latest = r.orderId ? await this.prisma.labResult.findFirst({ where: { orderId: r.orderId }, orderBy: { version: 'desc' } }) : r;
    if (latest && latest.id !== r.id) throw Errors.conflict('SUPERSEDED', 'A newer version of these results exists');
    await this.prisma.$transaction(async (tx) => {
      await tx.labResult.update({ where: { id: resultId }, data: { vetComments: dto.vetComments, reviewedById: user.id, reviewedAt: new Date(), releasedToOwnerAt: r.releasedToOwnerAt ?? new Date() } });
      if (r.order && r.order.status !== 'REVIEWED') {
        await tx.labOrder.update({ where: { id: r.order.id }, data: { status: 'REVIEWED' } });
        await tx.labOrderStatusHistory.create({ data: { orderId: r.order.id, fromStatus: r.order.status, toStatus: 'REVIEWED', changedById: user.id, note: 'Reviewed by veterinarian' } });
      }
      await this.outbox.add(tx, { type: 'lab.result_released', aggregateType: 'lab_result', aggregateId: resultId, payload: { petId: r.petId, clinicId: ctx.clinicId } });
    });
    await this.audit.log({ actorId: user.id, action: 'lab.result_reviewed', entityType: 'lab_result', entityId: resultId, clinicId: ctx.clinicId, meta });
    return r.orderId ? this.getOrder(ctx, r.orderId) : this.prisma.labResult.findUnique({ where: { id: resultId } });
  }

  // ── Owner side ──
  async ownerList(user: AuthUser, petId: string) {
    await this.access.assertPet(user, petId, 'VIEW_MEDICAL_RECORDS');
    const rows = await this.prisma.labResult.findMany({
      where: { petId, OR: [{ releasedToOwnerAt: { not: null } }, { source: 'OWNER' }] },
      orderBy: [{ resultDate: 'desc' }, { version: 'desc' }],
      include: { values: true, attachments: { include: { document: { select: { id: true, title: true } } } }, order: { select: { id: true, items: { select: { testName: true } }, clinic: { select: { name: true } }, doctor: { select: { displayName: true } } } } },
    });
    const pending = await this.prisma.labOrder.findMany({ where: { petId, status: { in: ['REQUESTED', 'SCHEDULED', 'SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_READY'] } }, select: { id: true, status: true, requestedAt: true, items: { select: { testName: true } }, clinic: { select: { name: true } } } });
    // show only the latest version of each order’s results; earlier versions are available on the detail view
    const seen = new Set<string>();
    const latest = rows.filter((r) => { if (!r.orderId) return true; if (seen.has(r.orderId)) return false; seen.add(r.orderId); return true; });
    return { results: latest.map((r) => this.serializeResult(r)), pending };
  }

  async ownerGet(user: AuthUser, id: string) {
    const r = await this.prisma.labResult.findUnique({ where: { id }, include: { values: true, attachments: { include: { document: { select: { id: true, title: true } } } }, order: { select: { id: true, items: true, clinic: { select: { name: true } }, doctor: { select: { displayName: true } } } } } });
    if (!r || (!r.releasedToOwnerAt && r.source !== 'OWNER')) throw Errors.notFound('Lab result');
    await this.access.assertPet(user, r.petId, 'VIEW_MEDICAL_RECORDS');
    const versions = r.orderId ? await this.prisma.labResult.findMany({ where: { orderId: r.orderId, releasedToOwnerAt: { not: null } }, orderBy: { version: 'desc' }, select: { id: true, version: true, resultDate: true, createdAt: true } }) : [];
    return { ...this.serializeResult(r), versions };
  }

  async ownerCreate(user: AuthUser, petId: string, dto: ResultInput, meta: RequestMeta) {
    await this.access.assertPet(user, petId, 'OWNER');
    const r = await this.prisma.$transaction((tx) => this.writeResult(tx, { petId, enteredById: user.id, source: 'OWNER', version: 1, releasedToOwnerAt: new Date() }, dto));
    await this.audit.log({ actorId: user.id, action: 'lab.owner_result_create', entityType: 'lab_result', entityId: r.id, meta });
    return this.ownerGet(user, r.id);
  }
}

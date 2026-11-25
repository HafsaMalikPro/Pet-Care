import { Injectable } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { TenantContext } from '../../infrastructure/database/tenant-context';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { day, header, keyValues, renderPdf, section, table } from '../../infrastructure/pdf/pdf';
import { OutboxService } from '../../infrastructure/queues/outbox.service';
import { AccessService } from '../permissions/access.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';
import { computeInvoice, LineInput } from './invoice-math';

const INCLUDE = {
  items: true,
  pet: { select: { id: true, name: true } },
  clinic: { select: { id: true, name: true, legalName: true, email: true, phone: true, registrationNumber: true, currency: true } },
} satisfies Prisma.InvoiceInclude;

const num = (d: Prisma.Decimal | null | undefined) => (d == null ? null : d.toNumber());

/**
 * Clinic invoicing (documents only). Payment processing — online checkout, recorded payments, refunds,
 * provider webhooks and reconciliation — is out of scope for this release and has been removed.
 * Invoices move DRAFT → ISSUED → (VOID); settlement happens outside PetCare.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly entitlements: EntitlementsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly tenant: TenantContext,
  ) {}

  private serialize<T extends { subtotal: Prisma.Decimal; discountTotal: Prisma.Decimal; taxTotal: Prisma.Decimal; total: Prisma.Decimal; items?: { quantity: Prisma.Decimal; unitPrice: Prisma.Decimal; discountAmount: Prisma.Decimal; taxRatePercent: Prisma.Decimal; lineTotal: Prisma.Decimal }[] }>(i: T) {
    // Legacy payment columns are never exposed.
    const { amountPaid: _p, amountRefunded: _r, ...rest } = i as T & { amountPaid?: unknown; amountRefunded?: unknown };
    return {
      ...rest,
      subtotal: num(i.subtotal)!, discountTotal: num(i.discountTotal)!, taxTotal: num(i.taxTotal)!, total: num(i.total)!,
      items: i.items?.map((x) => ({ ...x, quantity: num(x.quantity)!, unitPrice: num(x.unitPrice)!, discountAmount: num(x.discountAmount)!, taxRatePercent: num(x.taxRatePercent)!, lineTotal: num(x.lineTotal)! })),
    };
  }

  private async nextNumber(tx: Tx, clinicId: string) {
    const year = new Date().getUTCFullYear();
    const count = await tx.invoice.count({ where: { clinicId, number: { startsWith: `INV-${year}-` } } });
    return `INV-${year}-${String(count + 1).padStart(5, '0')}`;
  }

  private totals(items: LineInput[]) {
    try { return computeInvoice(items); } catch (e) { throw Errors.invalid('INVALID_LINE', (e as Error).message); }
  }

  async create(user: AuthUser, ctx: ClinicContext, dto: { petId: string; appointmentId?: string; consultationId?: string; items: LineInput[]; notes?: string; dueAt?: string }, meta: RequestMeta) {
    await this.entitlements.assertClinicFeature(ctx.clinicId, 'billing');
    await this.access.assertClinicPet(ctx, dto.petId);
    if (!dto.items.length) throw Errors.invalid('ITEMS_REQUIRED', 'Add at least one line');
    if (dto.appointmentId && !(await this.prisma.appointment.count({ where: { id: dto.appointmentId, clinicId: ctx.clinicId, petId: dto.petId } }))) throw Errors.notFound('Appointment');
    const clinic = await this.prisma.clinic.findUniqueOrThrow({ where: { id: ctx.clinicId } });
    const pet = await this.prisma.pet.findUniqueOrThrow({ where: { id: dto.petId } });
    const t = this.totals(dto.items);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const inv = await this.prisma.$transaction(async (tx) => tx.invoice.create({
          data: {
            clinicId: ctx.clinicId, branchId: ctx.branchId, number: await this.nextNumber(tx, ctx.clinicId), petId: dto.petId, ownerId: pet.primaryOwnerId, appointmentId: dto.appointmentId, consultationId: dto.consultationId,
            currency: clinic.currency, subtotal: t.subtotal, discountTotal: t.discountTotal, taxTotal: t.taxTotal, total: t.total, notes: dto.notes, dueAt: dto.dueAt ? new Date(dto.dueAt) : null, createdById: user.id,
            items: { create: t.items },
          },
        }));
        await this.audit.log({ actorId: user.id, action: 'invoice.create', entityType: 'invoice', entityId: inv.id, clinicId: ctx.clinicId, meta });
        return this.get(ctx, inv.id);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 2) continue; // number race
        throw e;
      }
    }
    throw new AppError('INVOICE_NUMBER_CONFLICT', 'Could not allocate an invoice number, please retry', 409);
  }

  /** Suggested lines from an appointment: booked services and medication dispensed for its consultation. */
  async draftFromAppointment(ctx: ClinicContext, appointmentId: string) {
    const a = await this.prisma.appointment.findFirst({ where: { id: appointmentId, clinicId: ctx.clinicId }, include: { services: { include: { service: true } }, consultation: { include: { prescriptions: { include: { pharmacyOrders: { where: { status: 'DISPENSED' }, include: { inventoryItem: true } } } }, labOrders: { include: { items: true } }, treatments: true } } } });
    if (!a) throw Errors.notFound('Appointment');
    const lines: LineInput[] = a.services.map((s) => ({ type: s.service.category === 'Consultation' || s.service.category === 'Telehealth' ? 'CONSULTATION' : 'PROCEDURE', description: s.service.name, quantity: 1, unitPrice: s.price.toNumber() }));
    for (const rx of a.consultation?.prescriptions ?? []) for (const po of rx.pharmacyOrders) if (po.inventoryItem) lines.push({ type: 'MEDICATION', description: po.inventoryItem.name, quantity: po.quantity, unitPrice: po.inventoryItem.unitPrice?.toNumber() ?? 0, inventoryItemId: po.inventoryItem.id });
    for (const lo of a.consultation?.labOrders ?? []) for (const it of lo.items) lines.push({ type: 'LABORATORY', description: it.testName, quantity: 1, unitPrice: 0 });
    for (const tr of a.consultation?.treatments ?? []) if (tr.type === 'PROCEDURE' || tr.type === 'SURGERY') lines.push({ type: 'PROCEDURE', description: tr.name, quantity: 1, unitPrice: 0 });
    return { petId: a.petId, appointmentId: a.id, consultationId: a.consultation?.id ?? null, items: lines, note: lines.some((l) => l.unitPrice === 0) ? 'Some lines have no price yet: enter the clinic price before issuing.' : null };
  }

  async update(user: AuthUser, ctx: ClinicContext, id: string, dto: { items?: LineInput[]; notes?: string; dueAt?: string | null }) {
    const inv = await this.prisma.invoice.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!inv) throw Errors.notFound('Invoice');
    if (inv.status !== 'DRAFT') throw Errors.conflict('INVOICE_LOCKED', 'Issued invoices cannot be edited. Void and reissue instead.');
    await this.prisma.$transaction(async (tx) => {
      if (dto.items) {
        const t = this.totals(dto.items);
        await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
        await tx.invoice.update({ where: { id }, data: { subtotal: t.subtotal, discountTotal: t.discountTotal, taxTotal: t.taxTotal, total: t.total, items: { create: t.items } } });
      }
      await tx.invoice.update({ where: { id }, data: { notes: dto.notes, dueAt: dto.dueAt === undefined ? undefined : dto.dueAt ? new Date(dto.dueAt) : null } });
    });
    return this.get(ctx, id);
  }

  async issue(user: AuthUser, ctx: ClinicContext, id: string, meta: RequestMeta) {
    const inv = await this.prisma.invoice.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!inv) throw Errors.notFound('Invoice');
    if (inv.status !== 'DRAFT') throw Errors.conflict('INVALID_STATE', 'Only draft invoices can be issued');
    if (inv.total.toNumber() <= 0) throw Errors.invalid('ZERO_INVOICE', 'Invoice total must be greater than zero');
    await this.prisma.$transaction(async (tx) => {
      await tx.invoice.update({ where: { id }, data: { status: 'ISSUED', issuedAt: new Date(), dueAt: inv.dueAt ?? new Date(Date.now() + 14 * 86_400_000) } });
      await this.outbox.add(tx, { type: 'invoice.issued', aggregateType: 'invoice', aggregateId: id, payload: { clinicId: ctx.clinicId } });
    });
    await this.audit.log({ actorId: user.id, action: 'invoice.issue', entityType: 'invoice', entityId: id, clinicId: ctx.clinicId, meta });
    return this.get(ctx, id);
  }

  async void(user: AuthUser, ctx: ClinicContext, id: string, reason: string, meta: RequestMeta) {
    const inv = await this.prisma.invoice.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!inv) throw Errors.notFound('Invoice');
    if (!['DRAFT', 'ISSUED'].includes(inv.status)) throw Errors.conflict('INVALID_STATE', 'Only draft or issued invoices can be voided');
    await this.prisma.invoice.update({ where: { id }, data: { status: 'VOID', notes: [inv.notes, `Voided: ${reason}`].filter(Boolean).join('\n') } });
    await this.audit.log({ actorId: user.id, action: 'invoice.void', entityType: 'invoice', entityId: id, clinicId: ctx.clinicId, metadata: { reason }, meta });
    return this.get(ctx, id);
  }

  async list(ctx: ClinicContext, q: { status?: InvoiceStatus; petId?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.InvoiceWhereInput = { clinicId: ctx.clinicId, status: q.status, petId: q.petId, ...(q.q ? { OR: [{ number: { contains: q.q, mode: 'insensitive' } }, { pet: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}) };
    // Tenant RLS engaged (defense in depth on top of the explicit clinicId filter).
    const [rows, total] = await this.tenant.run(ctx.clinicId, async (db) => [
      await db.invoice.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true } } } }),
      await db.invoice.count({ where }),
    ] as const);
    return paginate(rows.map((r) => this.serialize(r)), total, q);
  }

  async get(ctx: ClinicContext, id: string) {
    const inv = await this.tenant.run(ctx.clinicId, (db) => db.invoice.findFirst({ where: { id, clinicId: ctx.clinicId }, include: INCLUDE }));
    if (!inv) throw Errors.notFound('Invoice');
    const owner = inv.ownerId ? await this.prisma.user.findUnique({ where: { id: inv.ownerId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } }) : null;
    return { ...this.serialize(inv), owner };
  }

  // ── Owner side ──
  private async ownerInvoice(user: AuthUser, id: string) {
    const inv = await this.prisma.invoice.findUnique({ where: { id }, include: INCLUDE });
    if (!inv || inv.status === 'DRAFT' || !inv.petId) throw Errors.notFound('Invoice');
    if (inv.ownerId !== user.id) await this.access.assertPet(user, inv.petId, 'VIEW_BILLING');
    return inv;
  }

  async ownerList(user: AuthUser) {
    const petIds = await this.access.accessiblePetIds(user.id, 'VIEW_BILLING');
    const rows = await this.prisma.invoice.findMany({ where: { status: { not: 'DRAFT' }, OR: [{ ownerId: user.id }, { petId: { in: petIds } }] }, orderBy: { createdAt: 'desc' }, take: 100, include: { pet: { select: { id: true, name: true } }, clinic: { select: { id: true, name: true } } } });
    return rows.map((r) => this.serialize(r));
  }

  async ownerGet(user: AuthUser, id: string) {
    return this.serialize(await this.ownerInvoice(user, id));
  }

  async pdf(user: AuthUser | null, id: string, ctx?: ClinicContext) {
    const inv = ctx ? await this.prisma.invoice.findFirst({ where: { id, clinicId: ctx.clinicId }, include: INCLUDE }) : await this.ownerInvoice(user!, id);
    if (!inv) throw Errors.notFound('Invoice');
    const s = this.serialize(inv);
    const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: inv.currency }).format(n);
    const buf = await renderPdf((doc) => {
      header(doc, `Invoice ${inv.number}`, `${inv.clinic.name}${inv.clinic.registrationNumber ? ` · Reg. ${inv.clinic.registrationNumber}` : ''} · ${inv.clinic.email} · ${inv.clinic.phone}`);
      keyValues(doc, [['Status', inv.status.replace('_', ' ')], ['Issued', day(inv.issuedAt)], ['Due', day(inv.dueAt)], ['Patient', inv.pet?.name], ['Legal entity', inv.clinic.legalName]]);
      section(doc, 'Items');
      table(doc, ['Description', 'Qty', 'Unit price', 'Discount', 'Tax %', 'Total'], s.items!.map((i) => [i.description, String(Number(i.quantity)), money(Number(i.unitPrice)), Number(i.discountAmount) ? money(Number(i.discountAmount)) : '—', `${Number(i.taxRatePercent)}%`, money(Number(i.lineTotal))]), [190, 40, 70, 60, 50, 89]);
      keyValues(doc, [['Subtotal', money(s.subtotal)], ['Discounts', money(s.discountTotal)], ['Tax', money(s.taxTotal)], ['Total', money(s.total)]]);
    }, { title: `Invoice ${inv.number}` });
    return { pdf: buf, fileName: `${inv.number}.pdf` };
  }
}

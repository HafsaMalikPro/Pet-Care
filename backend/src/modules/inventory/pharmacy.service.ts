import { Injectable } from '@nestjs/common';
import { PharmacyOrderStatus, Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { InventoryService } from './inventory.service';

/** Pharmacy: dispensing against clinic prescriptions with refill limits and stock movements (GAP-07 decision). */
@Injectable()
export class PharmacyService {
  constructor(private readonly prisma: PrismaService, private readonly inventory: InventoryService, private readonly audit: AuditService) {}

  async queue(ctx: ClinicContext, q: { status?: PharmacyOrderStatus; page: number; pageSize: number }) {
    const where: Prisma.PharmacyOrderWhereInput = { clinicId: ctx.clinicId, status: q.status };
    const [rows, total] = await Promise.all([
      this.prisma.pharmacyOrder.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { prescription: { select: { id: true, pet: { select: { id: true, name: true } }, doctor: { select: { displayName: true } }, items: true } }, inventoryItem: { select: { id: true, name: true, unit: true, quantityOnHand: true } } } }),
      this.prisma.pharmacyOrder.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  /** Active clinic prescriptions awaiting dispensing (pharmacy work queue). */
  async prescriptions(ctx: ClinicContext, q: { status?: string; q?: string; page: number; pageSize: number }) {
    const where: Prisma.PrescriptionWhereInput = { clinicId: ctx.clinicId, source: 'CLINIC', ...(q.status ? { status: q.status as 'ACTIVE' } : {}), ...(q.q ? { OR: [{ pet: { name: { contains: q.q, mode: 'insensitive' } } }, { items: { some: { medicationName: { contains: q.q, mode: 'insensitive' } } } }] } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.prescription.findMany({ where, orderBy: { issuedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { pet: { select: { id: true, name: true, species: { select: { name: true } } } }, doctor: { select: { displayName: true } }, items: true, pharmacyOrders: { select: { id: true, status: true, prescriptionItemId: true, quantity: true } } } }),
      this.prisma.prescription.count({ where }),
    ]);
    return paginate(rows, total, q);
  }

  async create(user: AuthUser, ctx: ClinicContext, dto: { prescriptionId: string; prescriptionItemId: string; inventoryItemId?: string; quantity: number; notes?: string }) {
    const rx = await this.prisma.prescription.findFirst({ where: { id: dto.prescriptionId, clinicId: ctx.clinicId }, include: { items: true } });
    if (!rx) throw Errors.notFound('Prescription');
    if (rx.status !== 'ACTIVE') throw Errors.conflict('PRESCRIPTION_NOT_ACTIVE', 'Only active prescriptions can be dispensed');
    const item = rx.items.find((i) => i.id === dto.prescriptionItemId);
    if (!item) throw Errors.notFound('Prescription item');
    if (dto.inventoryItemId && !(await this.prisma.inventoryItem.count({ where: { id: dto.inventoryItemId, clinicId: ctx.clinicId, isActive: true } }))) throw Errors.notFound('Inventory item');
    if (dto.quantity <= 0) throw Errors.invalid('INVALID_QUANTITY', 'Quantity must be positive');
    return this.prisma.pharmacyOrder.create({ data: { clinicId: ctx.clinicId, prescriptionId: rx.id, prescriptionItemId: item.id, inventoryItemId: dto.inventoryItemId, quantity: dto.quantity, notes: dto.notes, createdById: user.id } });
  }

  async dispense(user: AuthUser, ctx: ClinicContext, id: string, meta: RequestMeta) {
    const o = await this.prisma.pharmacyOrder.findFirst({ where: { id, clinicId: ctx.clinicId }, include: { prescription: { include: { items: true } } } });
    if (!o) throw Errors.notFound('Pharmacy order');
    if (o.status !== 'PENDING') throw Errors.conflict('INVALID_STATE', `Order is ${o.status.toLowerCase()}`);
    if (o.prescription.status !== 'ACTIVE') throw Errors.conflict('PRESCRIPTION_NOT_ACTIVE', 'The prescription is no longer active');
    const item = o.prescription.items.find((i) => i.id === o.prescriptionItemId)!;
    const previous = await this.prisma.pharmacyOrder.count({ where: { prescriptionItemId: item.id, status: 'DISPENSED' } });
    // First dispense is the original fill; each further fill uses a refill (where legally permitted, set by the prescriber).
    if (previous > 0 && item.refillsUsed >= item.refillsAllowed) throw Errors.conflict('NO_REFILLS_LEFT', 'No refills remain on this prescription. The veterinarian must issue a new one.');
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.pharmacyOrder.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'DISPENSED', dispensedById: user.id, dispensedAt: new Date() } });
      if (!claim.count) throw Errors.conflict('INVALID_STATE', 'Already processed');
      if (o.inventoryItemId) await this.inventory.consume(tx, o.inventoryItemId, o.quantity, { type: 'pharmacy_order', id }, user.id);
      if (previous > 0) await tx.prescriptionItem.update({ where: { id: item.id }, data: { refillsUsed: { increment: 1 } } });
    });
    await this.audit.log({ actorId: user.id, action: 'pharmacy.dispense', entityType: 'pharmacy_order', entityId: id, clinicId: ctx.clinicId, metadata: { quantity: o.quantity, refill: previous > 0 }, meta });
    return this.prisma.pharmacyOrder.findUnique({ where: { id } });
  }

  async cancel(user: AuthUser, ctx: ClinicContext, id: string) {
    const r = await this.prisma.pharmacyOrder.updateMany({ where: { id, clinicId: ctx.clinicId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (!r.count) throw Errors.conflict('INVALID_STATE', 'Only pending orders can be cancelled');
    return { cancelled: true };
  }
}

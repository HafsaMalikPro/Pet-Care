import { Injectable } from '@nestjs/common';
import { InventoryCategory, Prisma } from '@prisma/client';
import type { AuthUser, ClinicContext } from '../../common/authz/auth-user';
import type { RequestMeta } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { paginate } from '../../common/pagination/pagination';
import { PrismaService, Tx } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../../infrastructure/monitoring/audit.service';
import { EntitlementsService } from '../subscriptions/entitlements.service';

export interface ItemInput { sku: string; name: string; category: InventoryCategory; unit: string; reorderLevel?: number; unitCost?: number; unitPrice?: number; medicationId?: string; branchId?: string; isActive?: boolean }

/** Inventory with batches and an append-only movement ledger. Stock can never go negative (DB check + transactions). */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService, private readonly entitlements: EntitlementsService, private readonly audit: AuditService) {}

  private gate(ctx: ClinicContext) {
    return this.entitlements.assertClinicFeature(ctx.clinicId, 'inventory');
  }

  async list(ctx: ClinicContext, q: { q?: string; category?: InventoryCategory; lowStock?: boolean; page: number; pageSize: number }) {
    await this.gate(ctx);
    const where: Prisma.InventoryItemWhereInput = { clinicId: ctx.clinicId, category: q.category, ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { sku: { contains: q.q, mode: 'insensitive' } }] } : {}),
      // Low stock compares two columns in SQL, so filtering and paging happen in the database (PERF-03).
      ...(q.lowStock ? { quantityOnHand: { lte: this.prisma.inventoryItem.fields.reorderLevel } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.inventoryItem.findMany({ where, orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { batches: { where: { quantity: { gt: 0 } }, orderBy: { expiryDate: 'asc' } } } }),
      this.prisma.inventoryItem.count({ where }),
    ]);
    const today = new Date();
    const soon = new Date(Date.now() + 60 * 86_400_000);
    return paginate(rows.map((r) => ({
      ...r, unitCost: r.unitCost?.toNumber() ?? null, unitPrice: r.unitPrice?.toNumber() ?? null, lowStock: r.quantityOnHand <= r.reorderLevel,
      expiringSoon: r.batches.filter((b) => b.expiryDate && b.expiryDate <= soon && b.expiryDate >= today).reduce((n, b) => n + b.quantity, 0),
      expired: r.batches.filter((b) => b.expiryDate && b.expiryDate < today).reduce((n, b) => n + b.quantity, 0),
    })), total, q);
  }

  async create(user: AuthUser, ctx: ClinicContext, dto: ItemInput) {
    await this.gate(ctx);
    const item = await this.prisma.inventoryItem.create({ data: { ...dto, clinicId: ctx.clinicId } });
    await this.audit.log({ actorId: user.id, action: 'inventory.item_create', entityType: 'inventory_item', entityId: item.id, clinicId: ctx.clinicId });
    return item;
  }

  async update(user: AuthUser, ctx: ClinicContext, id: string, dto: Partial<ItemInput>) {
    await this.gate(ctx);
    if (!(await this.prisma.inventoryItem.count({ where: { id, clinicId: ctx.clinicId } }))) throw Errors.notFound('Item');
    return this.prisma.inventoryItem.update({ where: { id }, data: dto });
  }

  async receive(user: AuthUser, ctx: ClinicContext, id: string, dto: { lotNumber: string; quantity: number; expiryDate?: string; unitCost?: number }, meta: RequestMeta) {
    await this.gate(ctx);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!item) throw Errors.notFound('Item');
    if (dto.quantity <= 0) throw Errors.invalid('INVALID_QUANTITY', 'Quantity must be positive');
    await this.prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.upsert({ where: { itemId_lotNumber: { itemId: id, lotNumber: dto.lotNumber } }, update: { quantity: { increment: dto.quantity } }, create: { itemId: id, lotNumber: dto.lotNumber, quantity: dto.quantity, expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null } });
      await tx.inventoryItem.update({ where: { id }, data: { quantityOnHand: { increment: dto.quantity }, ...(dto.unitCost != null ? { unitCost: dto.unitCost } : {}) } });
      await tx.inventoryMovement.create({ data: { itemId: id, batchId: batch.id, type: 'RECEIVE', quantity: dto.quantity, reason: 'Stock received', createdById: user.id } });
    });
    await this.audit.log({ actorId: user.id, action: 'inventory.receive', entityType: 'inventory_item', entityId: id, clinicId: ctx.clinicId, metadata: dto, meta });
    return this.prisma.inventoryItem.findUnique({ where: { id }, include: { batches: true } });
  }

  /** Manual adjustment (count correction, damage, expiry write-off). Reason required. */
  async adjust(user: AuthUser, ctx: ClinicContext, id: string, dto: { batchId?: string; quantity: number; type: 'ADJUST' | 'EXPIRE' | 'RETURN'; reason: string }, meta: RequestMeta) {
    await this.gate(ctx);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id, clinicId: ctx.clinicId } });
    if (!item) throw Errors.notFound('Item');
    if (!dto.quantity) throw Errors.invalid('INVALID_QUANTITY', 'Quantity cannot be zero');
    try {
      await this.prisma.$transaction(async (tx) => {
        if (dto.batchId) {
          const b = await tx.inventoryBatch.findFirst({ where: { id: dto.batchId, itemId: id } });
          if (!b) throw Errors.notFound('Batch');
          await tx.inventoryBatch.update({ where: { id: b.id }, data: { quantity: { increment: dto.quantity } } });
        }
        await tx.inventoryItem.update({ where: { id }, data: { quantityOnHand: { increment: dto.quantity } } });
        await tx.inventoryMovement.create({ data: { itemId: id, batchId: dto.batchId, type: dto.type, quantity: dto.quantity, reason: dto.reason, createdById: user.id } });
      });
    } catch (e) {
      if (e instanceof Error && e.message.includes('nonnegative')) throw new AppError('INSUFFICIENT_STOCK', 'Not enough stock for this adjustment', 409);
      throw e;
    }
    await this.audit.log({ actorId: user.id, action: 'inventory.adjust', entityType: 'inventory_item', entityId: id, clinicId: ctx.clinicId, metadata: dto, meta });
    return this.prisma.inventoryItem.findUnique({ where: { id }, include: { batches: true } });
  }

  async movements(ctx: ClinicContext, id: string) {
    await this.gate(ctx);
    if (!(await this.prisma.inventoryItem.count({ where: { id, clinicId: ctx.clinicId } }))) throw Errors.notFound('Item');
    return this.prisma.inventoryMovement.findMany({ where: { itemId: id }, orderBy: { createdAt: 'desc' }, take: 200, include: { batch: { select: { lotNumber: true } } } });
  }

  /** Removes stock first-expiry-first-out across non-expired batches. Throws if stock is insufficient. */
  async consume(tx: Tx, itemId: string, quantity: number, ref: { type: string; id: string }, userId: string) {
    const batches = await tx.inventoryBatch.findMany({ where: { itemId, quantity: { gt: 0 }, OR: [{ expiryDate: null }, { expiryDate: { gte: new Date(new Date().toISOString().slice(0, 10)) } }] }, orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }] });
    const available = batches.reduce((n, b) => n + b.quantity, 0);
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
    const unbatched = item.quantityOnHand - ((await tx.inventoryBatch.aggregate({ where: { itemId }, _sum: { quantity: true } }))._sum.quantity ?? 0);
    if (available + Math.max(0, unbatched) < quantity) throw new AppError('INSUFFICIENT_STOCK', `Only ${available + Math.max(0, unbatched)} ${item.unit}(s) of ${item.name} in date and in stock`, 409);
    let left = quantity;
    for (const b of batches) {
      if (!left) break;
      const take = Math.min(left, b.quantity);
      await tx.inventoryBatch.update({ where: { id: b.id }, data: { quantity: { decrement: take } } });
      await tx.inventoryMovement.create({ data: { itemId, batchId: b.id, type: 'DISPENSE', quantity: -take, referenceType: ref.type, referenceId: ref.id, createdById: userId } });
      left -= take;
    }
    if (left) await tx.inventoryMovement.create({ data: { itemId, type: 'DISPENSE', quantity: -left, referenceType: ref.type, referenceId: ref.id, createdById: userId } });
    await tx.inventoryItem.update({ where: { id: itemId }, data: { quantityOnHand: { decrement: quantity } } });
  }
}

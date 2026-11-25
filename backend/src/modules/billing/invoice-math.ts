import { InvoiceItemType } from '@prisma/client';

export interface LineInput {
  type: InvoiceItemType;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRatePercent?: number;
  inventoryItemId?: string;
}

const cents = (n: number) => Math.round(n * 100);

/** Invoice arithmetic in integer minor units to avoid floating-point drift. */
export function computeInvoice(lines: LineInput[]) {
  let subtotal = 0, discount = 0, tax = 0;
  const items = lines.map((l) => {
    if (l.quantity <= 0) throw new Error('Quantity must be positive');
    if (l.unitPrice < 0) throw new Error('Unit price cannot be negative');
    const gross = Math.round(cents(l.unitPrice) * l.quantity);
    const disc = Math.min(cents(l.discountAmount ?? 0), gross);
    const net = gross - disc;
    const t = Math.round((net * (l.taxRatePercent ?? 0)) / 100);
    subtotal += gross; discount += disc; tax += t;
    return { ...l, discountAmount: disc / 100, taxRatePercent: l.taxRatePercent ?? 0, lineTotal: (net + t) / 100 };
  });
  return { items, subtotal: subtotal / 100, discountTotal: discount / 100, taxTotal: tax / 100, total: (subtotal - discount + tax) / 100 };
}

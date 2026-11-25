import { computeFlag } from '../../src/modules/laboratory/laboratory.service';
import { computeInvoice } from '../../src/modules/billing/invoice-math';

describe('invoice math', () => {
  it('computes discounts and per-line tax without floating-point drift', () => {
    const r = computeInvoice([
      { type: 'CONSULTATION', description: 'Consult', quantity: 1, unitPrice: 55, taxRatePercent: 20 },
      { type: 'MEDICATION', description: 'Tablets', quantity: 3, unitPrice: 0.1, discountAmount: 0.05, taxRatePercent: 20 },
    ]);
    expect(r.subtotal).toBe(55.3);
    expect(r.discountTotal).toBe(0.05);
    expect(r.taxTotal).toBe(11.05);
    expect(r.total).toBe(66.3);
    expect(r.items[1].lineTotal).toBe(0.3);
  });
  it('caps discounts at the line amount and rejects invalid quantities', () => {
    expect(computeInvoice([{ type: 'OTHER', description: 'x', quantity: 1, unitPrice: 10, discountAmount: 50 }]).total).toBe(0);
    expect(() => computeInvoice([{ type: 'OTHER', description: 'x', quantity: 0, unitPrice: 10 }])).toThrow();
  });

});

describe('lab flags compare against the reported reference range only', () => {
  it('flags LOW/HIGH for numeric values; keeps lab-supplied flags; never infers for text', () => {
    expect(computeFlag({ analyte: 'ALT', value: '120', referenceLow: 10, referenceHigh: 100 })).toBe('HIGH');
    expect(computeFlag({ analyte: 'HCT', value: '30,5', referenceLow: 37 })).toBe('LOW');
    expect(computeFlag({ analyte: 'GLU', value: '5.1', referenceLow: 3.9, referenceHigh: 6.1 })).toBe('NORMAL');
    expect(computeFlag({ analyte: 'Parasites', value: 'Detected', flag: 'ABNORMAL' })).toBe('ABNORMAL');
    expect(computeFlag({ analyte: 'Colour', value: 'Yellow' })).toBe('NORMAL');
  });
});

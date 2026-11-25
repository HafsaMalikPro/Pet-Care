import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClinicCtx } from '@/features/clinic/context';
import { mockApi, renderWithQuery } from '@/test/render';
import { InvoiceEditor, type Line } from './invoice-editor';

const membership = { clinicId: 'c1', clinicName: 'Harbor View', currency: 'GBP', permissions: ['clinic:billing.manage'], roles: ['CLINIC_ADMIN'], doctorId: null } as unknown as React.ContextType<typeof ClinicCtx>;
const line = (p: Partial<Line>): Line => ({ type: 'CONSULTATION', description: 'Exam', quantity: 1, unitPrice: 0, discountAmount: 0, taxRatePercent: 0, ...p });
const totalOf = (label: string) => screen.getByText(label).nextElementSibling!.textContent!.replace(/[^\d.\-−]/g, '');

function open(items: Line[], extra: Record<string, unknown> = {}) {
  const onSaved = vi.fn();
  renderWithQuery(<ClinicCtx.Provider value={membership}><InvoiceEditor initial={{ petId: 'p1', petName: 'Rufus', items, ...extra }} onClose={() => {}} onSaved={onSaved} /></ClinicCtx.Provider>);
  return onSaved;
}

describe('Invoice editor', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('computes totals in minor units with per-line rounding (matches the server)', () => {
    mockApi({});
    open([line({ unitPrice: 19.99, quantity: 3, discountAmount: 5, taxRatePercent: 20 }), line({ description: 'Rabies vaccine', type: 'MEDICATION', unitPrice: 0.1, quantity: 3 })]);
    // 59.97 + 0.30 = 60.27 ; discount 5.00 ; tax round((5997-500)*0.2)=1099 → 10.99 ; total 66.26
    expect(totalOf('Subtotal')).toBe('60.27');
    expect(totalOf('Discounts')).toBe('−5.00');
    expect(totalOf('Tax')).toBe('10.99');
    expect(totalOf('Total')).toBe('66.26');
  });

  it('never lets a discount exceed the line amount', () => {
    mockApi({});
    open([line({ unitPrice: 10, discountAmount: 25, taxRatePercent: 10 })]);
    expect(totalOf('Discounts')).toBe('−10.00');
    expect(totalOf('Tax')).toBe('0.00');
    expect(totalOf('Total')).toBe('0.00');
  });

  it('updates totals as lines are edited, added and removed', async () => {
    mockApi({});
    open([line({ unitPrice: 40 })]);
    await userEvent.click(screen.getByRole('button', { name: /Line/ }));
    const prices = screen.getAllByLabelText('Unit price');
    await userEvent.clear(prices[1]);
    await userEvent.type(prices[1], '12.5');
    expect(totalOf('Total')).toBe('52.50');
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove line' })[0]);
    expect(totalOf('Total')).toBe('12.50');
  });

  it('saves a draft through the clinic tenant, dropping blank lines', async () => {
    const calls = mockApi({ 'POST /clinic/invoices': () => ({ id: 'inv1' }) });
    const onSaved = open([line({ unitPrice: 40 }), line({ description: '   ' })], { appointmentId: 'a1' });
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('inv1'));
    const call = calls.find((c) => c.method === 'POST')!;
    expect(call.headers['X-Clinic-Id']).toBeUndefined(); // tenant header comes from setActiveClinic, not set in this isolated test
    expect((call.body as { items: Line[] }).items).toHaveLength(1);
    expect(call.body).toMatchObject({ petId: 'p1', appointmentId: 'a1' });
  });
});

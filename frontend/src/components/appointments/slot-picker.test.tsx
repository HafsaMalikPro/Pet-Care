import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderWithQuery } from '@/test/render';
import { SlotPicker } from './slot-picker';

const today = new Date().toISOString().slice(0, 10);
const plus = (n: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const availability = {
  timezone: 'America/New_York',
  days: [
    { date: today, closed: true, reason: 'Closed on Sundays', slots: [] },
    { date: plus(1), closed: false, slots: [{ startAt: `${plus(1)}T14:00:00.000Z`, doctorIds: ['d1'] }, { startAt: `${plus(1)}T14:30:00.000Z`, doctorIds: ['d1', 'd2'] }] },
    ...[2, 3, 4, 5, 6].map((n) => ({ date: plus(n), closed: false, slots: [] })),
  ],
};

describe('Booking slot picker', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests a week of availability and shows times in the clinic’s timezone', async () => {
    const calls = mockApi({ 'GET /clinics/c1/availability': () => availability });
    renderWithQuery(<SlotPicker clinicId="c1" branchId="b1" serviceId="s1" value={null} onChange={() => {}} />);
    expect(await screen.findByRole('button', { name: '09:00' })).toBeTruthy(); // 14:00Z = 09:00 EST
    expect(screen.getByRole('button', { name: '09:30' })).toBeTruthy();
    expect(screen.getByText(/America\/New_York/)).toBeTruthy();
    expect(calls[0].path).toBe('/clinics/c1/availability');
  });

  it('disables closed and full days, and you cannot page into the past', async () => {
    mockApi({ 'GET /clinics/c1/availability': () => availability });
    renderWithQuery(<SlotPicker clinicId="c1" branchId="b1" serviceId="s1" value={null} onChange={() => {}} />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(7);
    expect((tabs[0] as HTMLButtonElement).disabled).toBe(true);
    expect(tabs[0].textContent).toContain('Closed');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true'); // first day with free slots is preselected
    expect((screen.getByRole('button', { name: 'Previous week' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('returns the chosen slot with eligible doctors and timezone', async () => {
    mockApi({ 'GET /clinics/c1/availability': () => availability });
    const onChange = vi.fn();
    renderWithQuery(<SlotPicker clinicId="c1" branchId="b1" serviceId="s1" value={null} onChange={onChange} />);
    await userEvent.click(await screen.findByRole('button', { name: '09:30' }));
    expect(onChange).toHaveBeenCalledWith({ startAt: `${plus(1)}T14:30:00.000Z`, doctorIds: ['d1', 'd2'], timezone: 'America/New_York' });
  });

  it('shows an error with retry when availability cannot load', async () => {
    let fail = true;
    mockApi({ 'GET /clinics/c1/availability': () => (fail ? apiError(503, 'UNAVAILABLE', 'Service unavailable') : availability) });
    renderWithQuery(<SlotPicker clinicId="c1" branchId="b1" serviceId="s1" value={null} onChange={() => {}} />);
    const retry = await screen.findByRole('button', { name: /try again|retry/i });
    fail = false;
    await userEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: '09:00' })).toBeTruthy());
  });
});

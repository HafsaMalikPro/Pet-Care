import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClinicCtx } from '@/features/clinic/context';
import { setActiveClinic } from '@/lib/api';
import { mockApi, renderWithQuery } from '@/test/render';
import type { ClinicMembership } from '@/types/api';
import { PrescriptionManageDialog } from './prescription-manage';

const RX = '22222222-2222-4222-8222-222222222222';
const rx = (status = 'ACTIVE') => ({
  id: RX, petId: 'p1', source: 'CLINIC', status, issuedAt: '2026-11-20T10:00:00Z', discontinuedAt: null, discontinueReason: null, notes: null, prescriberName: null, version: 1,
  doctor: { id: 'd1', displayName: 'Dr Rao' }, clinic: { id: 'c1', name: 'Harbor View' }, pet: { id: 'p1', name: 'Rex' },
  items: [{ id: 'i1', medicationName: 'Meloxicam', strength: '1.5 mg/ml', dosage: '1 ml', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], intervalDays: 1, startDate: '2026-11-20', endDate: null, durationDays: 7, instructions: null, quantity: null, refillsAllowed: 0, schedules: [{ status: 'ACTIVE' }] }],
  changes: [{ id: 'ch1', changeType: 'CREATED', reason: null, createdAt: '2026-11-20T10:00:00Z' }],
});
/** The payload has a `status` field, so wrap it explicitly (mockApi treats {status} as a response envelope). */
const ok = (data: unknown) => ({ status: 200, body: { data } });
const member = (permissions: string[]) => ({ clinicId: 'c1', clinicName: 'Harbor View', roles: ['VETERINARIAN'], permissions }) as unknown as ClinicMembership;
const wrap = (perms: string[]) => (
  <ClinicCtx.Provider value={member(perms)}><PrescriptionManageDialog id={RX} onClose={vi.fn()} /></ClinicCtx.Provider>
);

describe('Clinic prescription management', () => {
  beforeEach(() => setActiveClinic('c1'));
  afterEach(() => { vi.unstubAllGlobals(); setActiveClinic(null); });

  it('shows details and history, sending the clinic header', async () => {
    const calls = mockApi({ [`GET /clinic/prescriptions/${RX}`]: () => ok(rx()) });
    renderWithQuery(wrap(['clinic:prescriptions.read', 'clinic:prescriptions.write']));
    expect(await screen.findByText('Meloxicam 1.5 mg/ml')).toBeTruthy();
    expect(screen.getByText(/created/)).toBeTruthy();
    expect(calls[0].headers['X-Clinic-Id']).toBe('c1');
  });

  it('offers no changes to read-only staff', async () => {
    mockApi({ [`GET /clinic/prescriptions/${RX}`]: () => ok(rx()) });
    renderWithQuery(wrap(['clinic:prescriptions.read']));
    await screen.findByText('Meloxicam 1.5 mg/ml');
    expect(screen.queryByRole('button', { name: 'Change schedule' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discontinue' })).toBeNull();
  });

  it('edits the schedule through the clinic endpoint', async () => {
    const calls = mockApi({ [`GET /clinic/prescriptions/${RX}`]: () => ok(rx()), [`PATCH /clinic/prescriptions/${RX}`]: () => ok(rx()) });
    renderWithQuery(wrap(['clinic:prescriptions.write']));
    await userEvent.click(await screen.findByRole('button', { name: 'Change schedule' }));
    await userEvent.type(screen.getByLabelText('Reason for change'), 'Dose reduced');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toMatchObject({ reason: 'Dose reduced', items: [expect.objectContaining({ medicationName: 'Meloxicam', dosage: '1 ml' })] });
  });

  it('discontinues with a reason after confirmation', async () => {
    const calls = mockApi({ [`GET /clinic/prescriptions/${RX}`]: () => ok(rx()), [`POST /clinic/prescriptions/${RX}/discontinue`]: () => ok(rx('DISCONTINUED')) });
    renderWithQuery(wrap(['clinic:prescriptions.write']));
    await userEvent.click(await screen.findByRole('button', { name: 'Discontinue' }));
    await userEvent.type(screen.getByLabelText('Reason (shown to the owner)'), 'Side effects');
    const buttons = screen.getAllByRole('button', { name: 'Discontinue' });
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/discontinue'))?.body).toEqual({ reason: 'Side effects' }));
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderWithQuery } from '@/test/render';
import { ClinicSharing } from './clinic-sharing';

const PET = '11111111-1111-4111-8111-111111111111';
const shares = {
  grants: [
    { id: 'g1', clinic: { id: 'c1', name: 'Harbor View' }, scope: 'FULL', expiresAt: null, revokedAt: null, createdAt: '2026-10-01T10:00:00Z', active: true },
    { id: 'g2', clinic: { id: 'c2', name: 'Old Town Vets' }, scope: 'BASIC', expiresAt: '2026-10-05T00:00:00Z', revokedAt: '2026-10-03T00:00:00Z', createdAt: '2026-09-01T10:00:00Z', active: false },
  ],
  clinicsVisited: [{ id: 'c1', name: 'Harbor View' }, { id: 'c3', name: 'Riverside Animal Hospital' }],
};

describe('Clinic sharing (owner consent)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is owner-only and does not even fetch for other household members', () => {
    const calls = mockApi({});
    renderWithQuery(<ClinicSharing petId={PET} isOwner={false} />);
    expect(screen.getByText('Only the pet’s owner can manage clinic sharing.')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('lists active, revoked and expired grants, and offers only clinics without active access', async () => {
    mockApi({ [`GET /pets/${PET}/clinic-access`]: () => shares });
    renderWithQuery(<ClinicSharing petId={PET} isOwner />);
    expect(await screen.findByText('Harbor View', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText('Revoked')).toBeTruthy();
    const options = within(screen.getByLabelText('Clinic')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Select…', 'Riverside Animal Hospital']);
  });

  it('grants time-limited access until the end of the chosen day', async () => {
    const calls = mockApi({ [`GET /pets/${PET}/clinic-access`]: () => shares, [`POST /pets/${PET}/clinic-access`]: () => ({ id: 'g3' }) });
    renderWithQuery(<ClinicSharing petId={PET} isOwner />);
    const grant = await screen.findByRole('button', { name: 'Grant access' });
    expect((grant as HTMLButtonElement).disabled).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Clinic'), 'c3');
    await userEvent.selectOptions(screen.getByLabelText('Access'), 'BASIC');
    await userEvent.type(screen.getByLabelText('Expires (optional)'), '2027-01-31');
    await userEvent.click(grant);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')!.body as { clinicId: string; scope: string; expiresAt: string };
    expect(body.clinicId).toBe('c3');
    expect(body.scope).toBe('BASIC');
    expect(new Date(body.expiresAt).getTime()).toBe(new Date('2027-01-31T23:59:59').getTime());
  });

  it('revokes an active grant only after the owner confirms', async () => {
    const calls = mockApi({ [`GET /pets/${PET}/clinic-access`]: () => shares, [`DELETE /pets/${PET}/clinic-access/c1`]: () => ({ revoked: true }) });
    renderWithQuery(<ClinicSharing petId={PET} isOwner />);
    const revoked = () => calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/clinic-access/c1'));
    // Cancel: nothing is sent.
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Stop sharing with Harbor View?')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Stop sharing with Harbor View?')).toBeNull());
    expect(revoked()).toBe(false);
    // Confirm: the grant is revoked.
    await userEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke access' }));
    await waitFor(() => expect(revoked()).toBe(true));
  });
});

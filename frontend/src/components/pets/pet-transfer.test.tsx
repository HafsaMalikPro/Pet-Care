import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, nav, renderWithQuery, resetNav } from '@/test/render';
import { IncomingTransfers, PetTransferControl } from './pet-transfer';

vi.mock('next/navigation', async () => (await import('@/test/render')).nextNavigationMock());
const PET = '22222222-2222-4222-8222-222222222222';

describe('Pet ownership transfer', () => {
  beforeEach(() => resetNav());
  afterEach(() => vi.unstubAllGlobals());

  it('requires an email and explicit confirmation before sending', async () => {
    const calls = mockApi({ [`GET /pets/${PET}/transfers`]: () => [], [`POST /pets/${PET}/transfers`]: () => ({ id: 't1' }) });
    renderWithQuery(<PetTransferControl petId={PET} petName="Rufus" />);
    await userEvent.click(await screen.findByRole('button', { name: /Transfer/ }));
    const send = screen.getByRole('button', { name: 'Send transfer request' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('New owner’s email'), 'new@example.com');
    expect(send.disabled).toBe(true);
    await userEvent.click(screen.getByRole('checkbox', { name: /I understand I will lose access/ }));
    expect(send.disabled).toBe(false);
    await userEvent.click(send);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ email: 'new@example.com', keepClinicAccess: false });
  });

  it('keeps the dialog open and explains server refusals (e.g. upcoming appointments)', async () => {
    mockApi({ [`GET /pets/${PET}/transfers`]: () => [], [`POST /pets/${PET}/transfers`]: () => apiError(409, 'TRANSFER_BLOCKED', 'Cancel upcoming appointments first') });
    renderWithQuery(<PetTransferControl petId={PET} petName="Rufus" />);
    await userEvent.click(await screen.findByRole('button', { name: /Transfer/ }));
    await userEvent.type(screen.getByLabelText('New owner’s email'), 'new@example.com');
    await userEvent.click(screen.getByRole('checkbox', { name: /I understand/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send transfer request' }));
    expect(await screen.findByText('Cancel upcoming appointments first')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send transfer request' })).toBeTruthy();
  });

  it('shows a pending transfer and lets the owner cancel it', async () => {
    const calls = mockApi({ [`GET /pets/${PET}/transfers`]: () => [{ id: 't9', status: 'PENDING', toEmail: 'new@example.com', message: null, keepClinicAccess: false, expiresAt: '2026-12-08T00:00:00Z', createdAt: '2026-11-24T00:00:00Z' }], 'DELETE /pet-transfers/t9': () => ({ cancelled: true }) });
    renderWithQuery(<PetTransferControl petId={PET} petName="Rufus" />);
    expect(await screen.findByText(/Waiting for new@example.com to accept/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel transfer' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });

  it('recipient accepts an incoming transfer and lands on the pet', async () => {
    const calls = mockApi({
      'GET /pet-transfers/incoming': () => [{ id: 't5', status: 'PENDING', toEmail: 'me@example.com', message: 'Loves walks', keepClinicAccess: false, expiresAt: '2026-12-08T00:00:00Z', createdAt: '2026-11-24T00:00:00Z', pet: { id: PET, name: 'Rufus', species: { name: 'Dog' }, breed: null }, from: { firstName: 'Fran', lastName: 'Lee' } }],
      'POST /pet-transfers/t5/accept': () => ({ petId: PET }),
    });
    renderWithQuery(<IncomingTransfers />);
    expect(await screen.findByText('“Loves walks”')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(`/pets/${PET}`));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('renders nothing when there are no incoming transfers', async () => {
    mockApi({ 'GET /pet-transfers/incoming': () => [] });
    const { container } = renderWithQuery(<IncomingTransfers />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryBoundary } from '@/components/ui/states';
import { apiError, mockApi, renderWithQuery } from '@/test/render';
import { OwnerAccessTier } from './access-tier';

describe('Owner access tier', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the tier and usage against its limits', async () => {
    mockApi({ 'GET /subscriptions/me': () => ({ entitlements: { planCode: 'FREE', maxPets: 2, storageMb: 500, maxHouseholdMembers: 3 }, assignedTier: null, usage: { activePets: 2, storageBytes: 10 * 1_048_576 } }) });
    renderWithQuery(<OwnerAccessTier />);
    expect(await screen.findByText('Access tier: Free')).toBeTruthy();
    expect(screen.getByText('2 of 2')).toBeTruthy();
    expect(screen.getByText('10 MB of 500 MB')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Active pets' }).getAttribute('aria-valuenow')).toBe('2');
  });

  it('shows an error with retry instead of an empty card when loading fails', async () => {
    mockApi({ 'GET /subscriptions/me': () => apiError(500, 'INTERNAL', 'Something went wrong') });
    renderWithQuery(<OwnerAccessTier />);
    expect(await screen.findByText('Something went wrong')).toBeTruthy();
  });
});

describe('QueryBoundary', () => {
  it('renders loading, error (with retry) and content states', async () => {
    const refetch = vi.fn();
    const { rerender, container } = render(<QueryBoundary query={{ isLoading: true, isError: false, error: null, refetch }}><p>content</p></QueryBoundary>);
    expect(screen.queryByText('content')).toBeNull();
    expect(container.innerHTML).not.toBe('');
    rerender(<QueryBoundary query={{ isLoading: false, isError: true, error: new Error('Network down'), refetch }}><p>content</p></QueryBoundary>);
    expect(screen.queryByText('content')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalled();
    rerender(<QueryBoundary query={{ isLoading: false, isError: false, error: null, refetch }}><p>content</p></QueryBoundary>);
    expect(screen.getByText('content')).toBeTruthy();
  });
});

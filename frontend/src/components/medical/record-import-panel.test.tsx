import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderWithQuery } from '@/test/render';
import { RecordImportPanel } from './record-import-panel';

const ok = (data: unknown) => ({ status: 200, body: { data } });
const sug = (o: Record<string, unknown>) => ({ id: 's1', kind: 'MEDICATION', status: 'PENDING', data: { recordType: 'TREATMENT', title: 'Medication: Testamycin 50 mg', summary: 'As written in the document: 1 tab BID' }, sourceExcerpt: 'Testamycin 50 mg 1 tab BID', issues: ['occurredAt'], ...o });
const imp = (suggestions: unknown[]) => [{ id: 'i1', status: 'READY_FOR_REVIEW', error: null, documentTitle: 'Old records', createdAt: '2026-11-20T10:00:00Z', suggestions }];

describe('Record import review', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the excerpt, blocks confirming an incomplete item, and sends the corrected data before confirming', async () => {
    let state = imp([sug({})]);
    const calls = mockApi({
      'GET /pets/p1/documents': () => [],
      'GET /pets/p1/imports': () => ok(state),
      'PATCH /import-suggestions/s1': () => ok(state[0]),
      'POST /import-suggestions/s1/confirm': () => { state = imp([sug({ status: 'CONFIRMED', issues: [] })]); return ok(state[0]); },
    });
    renderWithQuery(<RecordImportPanel petId="p1" isOwner />);
    expect(await screen.findByText(/Testamycin 50 mg 1 tab BID/)).toBeTruthy();
    expect(screen.getByText(/Nothing is added until you confirm it/)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: /Confirm and add/ });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Date'), '2024-03-05');
    await userEvent.click(screen.getByRole('button', { name: /Confirm and add/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/import-suggestions/s1/confirm')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect((patch.body as { data: Record<string, unknown> }).data.occurredAt).toBe('2024-03-05T12:00:00.000Z');
    expect(calls.findIndex((c) => c.method === 'PATCH')).toBeLessThan(calls.findIndex((c) => c.path.endsWith('/confirm')));
    expect(await screen.findByText('Added')).toBeTruthy();
  });

  it('carers see reviewed items only and cannot start imports or confirm', async () => {
    mockApi({ 'GET /pets/p1/documents': () => [], 'GET /pets/p1/imports': () => ok(imp([sug({}), sug({ id: 's2', kind: 'ALLERGY', status: 'CONFIRMED', data: { allergen: 'Chicken' }, sourceExcerpt: 'chicken allergy', issues: [] })])) });
    renderWithQuery(<RecordImportPanel petId="p1" isOwner={false} />);
    expect(await screen.findByText(/chicken allergy/)).toBeTruthy();
    expect(screen.queryByText(/Testamycin 50 mg 1 tab BID/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Find entries/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Confirm and add/ })).toBeNull();
  });
});

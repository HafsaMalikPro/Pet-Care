import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const STEP_UP = () => respond(403, { error: { code: 'STEP_UP_REQUIRED', message: 'Please confirm your password' } });

/** Full flow: a sensitive request is rejected, the dialog collects the password, the request is retried. */
async function mount(responses: Response[]) {
  vi.resetModules();
  const fetchMock = vi.fn(async () => responses.shift()!);
  vi.stubGlobal('fetch', fetchMock);
  const { api } = await import('@/lib/api');
  const { StepUpDialog } = await import('./step-up-dialog');
  render(<StepUpDialog />);
  return { api, fetchMock };
}

describe('StepUpDialog', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('collects the password, confirms via /auth/step-up and retries the original request', async () => {
    const { api, fetchMock } = await mount([STEP_UP(), respond(200, { data: { expiresAt: 'x' } }), respond(200, { data: { saved: true } })]);
    const pending = api.put('/admin/feature-flags/ai_assistant', { enabled: false });
    await userEvent.type(await screen.findByLabelText('Password'), 'Correct-Horse-7');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await expect(pending).resolves.toEqual({ saved: true });
    const urls = fetchMock.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls).toEqual(['/api/v1/admin/feature-flags/ai_assistant', '/api/v1/auth/step-up', '/api/v1/admin/feature-flags/ai_assistant']);
    expect(JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual({ password: 'Correct-Horse-7' });
    await waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
  }, 20_000);

  it('asks for the authenticator code when MFA is required; cancelling rejects the original request', async () => {
    const { api, fetchMock } = await mount([STEP_UP(), respond(401, { error: { code: 'MFA_REQUIRED', message: 'Enter the 6-digit code from your authenticator app' } })]);
    const pending = api.put('/admin/settings/x', { value: 1 }).catch((e) => e);
    await userEvent.type(await screen.findByLabelText('Password'), 'Correct-Horse-7');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByLabelText('Authentication code')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/6-digit code/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(pending).resolves.toMatchObject({ code: 'STEP_UP_REQUIRED' });
    expect(fetchMock).toHaveBeenCalledTimes(2); // no retry after cancel
  }, 20_000);
});

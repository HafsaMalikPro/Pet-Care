import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, nav, renderWithQuery, resetNav } from '@/test/render';
import LoginPage from './page';

vi.mock('next/navigation', async () => (await import('@/test/render')).nextNavigationMock());

const owner = { id: 'u1', clinics: [], households: [{ id: 'h1' }], permissions: [], platformRoles: [] };
const vetOnly = { ...owner, clinics: [{ clinicId: 'c1' }], households: [] };
const providers = () => ({ google: false });

async function signIn(email = 'alex@example.com', password = 'Correct-Horse-7') {
  await userEvent.type(screen.getByLabelText('Email'), email);
  await userEvent.type(screen.getByLabelText('Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('Login page', () => {
  beforeEach(() => resetNav());
  afterEach(() => vi.unstubAllGlobals());

  it('validates input before calling the API', async () => {
    const calls = mockApi({ 'GET /auth/providers': providers });
    renderWithQuery(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(0);
  });

  it('signs in and returns to a safe same-site path', async () => {
    resetNav('next=/pets/42');
    const calls = mockApi({ 'GET /auth/providers': providers, 'POST /auth/login': () => ({ user: owner }) });
    renderWithQuery(<LoginPage />);
    await signIn();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/pets/42'));
    expect(calls.find((c) => c.path === '/auth/login')!.body).toEqual({ email: 'alex@example.com', password: 'Correct-Horse-7', remember: true });
  });

  it('ignores an off-site return path (open-redirect protection)', async () => {
    resetNav('next=//evil.example/steal');
    mockApi({ 'GET /auth/providers': providers, 'POST /auth/login': () => ({ user: owner }) });
    renderWithQuery(<LoginPage />);
    await signIn();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('sends clinic-only staff to the clinic workspace', async () => {
    mockApi({ 'GET /auth/providers': providers, 'POST /auth/login': () => ({ user: vetOnly }) });
    renderWithQuery(<LoginPage />);
    await signIn();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/clinic/dashboard'));
  });

  it('asks for the authenticator code when MFA is required, then sends it', async () => {
    let n = 0;
    const calls = mockApi({ 'GET /auth/providers': providers, 'POST /auth/login': () => (n++ === 0 ? apiError(401, 'MFA_REQUIRED', 'Enter your code') : { user: owner }) });
    renderWithQuery(<LoginPage />);
    await signIn();
    const code = await screen.findByLabelText('Authentication code');
    expect(screen.queryByRole('alert')).toBeNull(); // MFA prompt is not shown as an error
    await userEvent.type(code, '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/dashboard'));
    expect((calls.filter((c) => c.path === '/auth/login')[1].body as { mfaCode: string }).mfaCode).toBe('123456');
  });

  it('shows the server’s message for bad credentials and lockouts', async () => {
    mockApi({ 'GET /auth/providers': providers, 'POST /auth/login': () => apiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password') });
    renderWithQuery(<LoginPage />);
    await signIn();
    expect(await screen.findByText('Incorrect email or password')).toBeTruthy();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('explains OAuth failures and only offers Google when configured', async () => {
    resetNav('error=OAUTH_STATE_INVALID&next=/vaccinations');
    mockApi({ 'GET /auth/providers': () => ({ google: true }) });
    renderWithQuery(<LoginPage />);
    expect(screen.getByText('Google sign-in timed out. Please try again.')).toBeTruthy();
    const google = await screen.findByRole('link', { name: 'Continue with Google' });
    expect(google.getAttribute('href')).toBe('/api/v1/auth/google?next=%2Fvaccinations');
  });
});

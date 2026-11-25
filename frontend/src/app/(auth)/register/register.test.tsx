import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, nav, renderWithQuery, resetNav } from '@/test/render';
import RegisterPage from './page';

vi.mock('next/navigation', async () => (await import('@/test/render')).nextNavigationMock());

async function fill(password = 'Correct-Horse-7', terms = true) {
  await userEvent.type(screen.getByLabelText('First name'), 'Erin');
  await userEvent.type(screen.getByLabelText('Last name'), 'Tester');
  await userEvent.type(screen.getByLabelText('Email'), 'erin@example.com');
  await userEvent.type(screen.getByLabelText('Password'), password);
  if (terms) await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('Registration', () => {
  beforeEach(() => { resetNav(); window.history.replaceState(null, '', '/register'); });
  afterEach(() => vi.unstubAllGlobals());

  it('enforces the password policy and terms acceptance on the client', async () => {
    const calls = mockApi({});
    renderWithQuery(<RegisterPage />);
    await fill('weakpass', false);
    expect(await screen.findByText('You must accept the terms to continue')).toBeTruthy();
    const pwError = document.getElementById('password-error');
    expect(pwError?.getAttribute('role')).toBe('alert'); // the error replaces the hint and is announced
    expect(pwError?.textContent).toMatch(/At least 10 characters with upper-case/);
    expect(calls).toHaveLength(0);
  });

  it('submits with the browser timezone, then asks the user to check their email (no sign-in, no redirect)', async () => {
    const calls = mockApi({ 'POST /auth/register': () => ({ sent: true }) });
    renderWithQuery(<RegisterPage />);
    await fill();
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(screen.getByText('erin@example.com')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login?next=%2Fonboarding');
    expect(nav.replace).not.toHaveBeenCalled();
    expect(calls[0].body).toMatchObject({ firstName: 'Erin', lastName: 'Tester', email: 'erin@example.com', acceptTerms: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  });

  it('carries a safe return path to sign-in but never an external one', async () => {
    window.history.replaceState(null, '', '/register?next=https://evil.example');
    mockApi({ 'POST /auth/register': () => ({ sent: true }) });
    renderWithQuery(<RegisterPage />);
    await fill();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login?next=%2Fonboarding'));
  });

  it('keeps a safe internal return path', async () => {
    window.history.replaceState(null, '', '/register?next=/book/harbor-view');
    mockApi({ 'POST /auth/register': () => ({ sent: true }) });
    renderWithQuery(<RegisterPage />);
    await fill();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login?next=%2Fbook%2Fharbor-view'));
  });

  it('surfaces server validation such as a breached password', async () => {
    mockApi({ 'POST /auth/register': () => apiError(422, 'VALIDATION_FAILED', 'Validation failed', ['This password has appeared in a data breach']) });
    renderWithQuery(<RegisterPage />);
    await fill();
    expect(await screen.findByText('This password has appeared in a data breach')).toBeTruthy();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});

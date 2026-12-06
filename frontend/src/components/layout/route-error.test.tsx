import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteError } from './route-error';

afterEach(cleanup);

describe('RouteError (page crash screen)', () => {
  it('replaces a crash with a recoverable screen: Try again re-renders, and a reference is shown', async () => {
    const reset = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<RouteError error={Object.assign(new Error('boom'), { digest: 'abc123' })} reset={reset} home="/dashboard" />);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong on this page');
    expect(screen.getByText(/abc123/)).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull(); // internal error text is not shown to the user
    await userEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Go to start/ }).getAttribute('href')).toBe('/dashboard');
    expect(log).toHaveBeenCalled(); // logged locally for diagnosis
    log.mockRestore();
  });
});

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useConfirm } from './confirm';

function Harness({ run }: { run: () => Promise<unknown> }) {
  const { ask, dialog } = useConfirm();
  return (
    <>
      {dialog}
      <button onClick={() => ask({ title: 'Delete this entry?', run })}>Delete entry</button>
    </>
  );
}

afterEach(cleanup);

describe('useConfirm', () => {
  it('runs the action only on confirm, then closes', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    render(<Harness run={run} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    expect(screen.getByRole('dialog', { name: 'Delete this entry?' })).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(run).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('does nothing on cancel', async () => {
    const run = vi.fn();
    render(<Harness run={run} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(run).not.toHaveBeenCalled();
  });

  it('stays open when the action fails, so nothing looks deleted', async () => {
    const run = vi.fn().mockRejectedValue(new Error('500'));
    render(<Harness run={run} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(run).toHaveBeenCalled());
    expect(screen.getByRole('dialog', { name: 'Delete this entry?' })).toBeTruthy();
  });
});

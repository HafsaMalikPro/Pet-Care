import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThreadView, type Thread } from './chat';

afterEach(cleanup);
const base: Thread = {
  id: 'c1', subject: 'Results', status: 'OPEN', clinic: { id: 'k', name: 'Harbor' }, pet: null,
  messages: [
    { id: 'm1', body: 'Hello from me', createdAt: '2026-11-26T10:00:00Z', fromClinic: false, senderName: null, clientMessageId: null, status: 'READ' },
    { id: 'm2', body: 'Reply from clinic', createdAt: '2026-11-26T10:05:00Z', fromClinic: true, senderName: 'Dr Lee', clientMessageId: null, status: null },
  ],
};

describe('ThreadView delivery states', () => {
  it('shows the status only on your own messages', () => {
    render(<ThreadView thread={base} side="owner" onSend={vi.fn()} canSend />);
    const statuses = screen.getAllByTestId('message-status').map((n) => n.textContent);
    expect(statuses).toEqual([' · Read']);
  });

  it('keeps a failed message with Retry, and the retry reuses the same client id', async () => {
    const onSend = vi.fn().mockRejectedValueOnce(new Error('Network error')).mockResolvedValueOnce(undefined);
    const { rerender } = render(<ThreadView thread={base} side="owner" onSend={onSend} canSend />);
    await userEvent.type(screen.getByLabelText('Message'), 'Is the X-ray back?');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Not sent: Network error/)).toBeTruthy();
    expect(screen.getByText('Is the X-ray back?')).toBeTruthy(); // text not lost
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2));
    expect(onSend.mock.calls[1][1]).toBe(onSend.mock.calls[0][1]);
    expect(onSend.mock.calls[0][2]).toEqual([]); // no attachments
    expect(onSend.mock.calls[0][1]).toMatch(/^[0-9a-f-]{36}$/);
    // The server's thread now contains it: the outgoing bubble disappears and the stored message shows.
    const id = onSend.mock.calls[0][1] as string;
    await act(async () => rerender(<ThreadView thread={{ ...base, messages: [...base.messages, { id: 'm3', body: 'Is the X-ray back?', createdAt: '2026-11-26T10:06:00Z', fromClinic: false, senderName: null, clientMessageId: id, status: 'SENT' }] }} side="owner" onSend={onSend} canSend />));
    await waitFor(() => expect(screen.queryAllByTestId('outgoing-message')).toHaveLength(0));
    expect(screen.getAllByText('Is the X-ray back?')).toHaveLength(1);
  });

  it('Edit puts a failed message back in the composer', async () => {
    render(<ThreadView thread={base} side="clinic" onSend={vi.fn().mockRejectedValue(new Error('Offline'))} canSend />);
    await userEvent.type(screen.getByLabelText('Message'), 'Please call us');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Please call us');
  });
});

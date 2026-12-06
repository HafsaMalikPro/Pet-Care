import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';

/** Runs public/sw.js against a fake service-worker global and returns its event handlers. */
function loadWorker() {
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: 'https://app.petcare.test' },
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) },
    clients: { matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn().mockResolvedValue(undefined), claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, fn: (e: unknown) => void) => { handlers[type] = fn; },
  };
  new Function('self', readFileSync(join(__dirname, '../../public/sw.js'), 'utf8'))(self);
  return { self, handlers };
}
const waitAll = async (p: Promise<unknown>[]) => Promise.all(p);

describe('push service worker', () => {
  it('shows the notification with a bounded title and body', async () => {
    const { self, handlers } = loadWorker();
    const pending: Promise<unknown>[] = [];
    handlers.push({ data: { json: () => ({ title: 'Vaccination due', body: 'Rex is due a booster', url: '/vaccinations' }) }, waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await waitAll(pending);
    expect(self.registration.showNotification).toHaveBeenCalledWith('Vaccination due', expect.objectContaining({ body: 'Rex is due a booster', data: { url: '/vaccinations' } }));
  });

  it.each(['https://evil.example/phish', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])('never opens an off-site URL from a payload (%s)', async (url) => {
    const { self, handlers } = loadWorker();
    const pending: Promise<unknown>[] = [];
    handlers.push({ data: { json: () => ({ title: 'x', url }) }, waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await waitAll(pending);
    const data = (self.registration.showNotification.mock.calls[0][1] as { data: { url: string } }).data;
    expect(data.url).toBe('/notifications');
    const clicks: Promise<unknown>[] = [];
    handlers.notificationclick({ notification: { close: vi.fn(), data: { url } }, waitUntil: (p: Promise<unknown>) => clicks.push(p) });
    await waitAll(clicks);
    expect(self.clients.openWindow).toHaveBeenCalledWith('https://app.petcare.test/notifications');
  });
});

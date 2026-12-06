import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('./api', () => ({ api }));

import { disablePush, enablePush, pushState, pushSupported, urlBase64ToUint8Array } from './push';

const KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

function fakeBrowser(permission: NotificationPermission, existing = false) {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', getKey: (k: string) => new Uint8Array(k === 'auth' ? [1, 2, 3] : [4, 5, 6]).buffer, unsubscribe: vi.fn().mockResolvedValue(true) };
  const pushManager = { getSubscription: vi.fn().mockResolvedValue(existing ? sub : null), subscribe: vi.fn().mockResolvedValue(sub) };
  const reg = { pushManager };
  const serviceWorker = { getRegistration: vi.fn().mockResolvedValue(existing ? reg : undefined), register: vi.fn().mockResolvedValue(reg), ready: Promise.resolve(reg) };
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
  (window as unknown as { Notification: unknown }).Notification = { permission, requestPermission: vi.fn().mockResolvedValue(permission === 'default' ? 'granted' : permission) };
  return { sub, pushManager, serviceWorker };
}

describe('browser push client', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ enabled: true, publicKey: KEY });
    api.post.mockResolvedValue({ subscribed: true });
    api.delete.mockResolvedValue({ unsubscribed: true });
  });
  afterEach(() => {
    vi.clearAllMocks();
    delete (window as unknown as { PushManager?: unknown }).PushManager;
    delete (window as unknown as { Notification?: unknown }).Notification;
    Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  });

  it('decodes base64url VAPID keys to 65 raw bytes', () => {
    const bytes = urlBase64ToUint8Array(KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4); // uncompressed P-256 point
  });

  it('reports unsupported browsers and deployments without push', async () => {
    expect(pushSupported()).toBe(false);
    expect(await pushState()).toBe('unsupported');
    fakeBrowser('default');
    api.get.mockResolvedValue({ enabled: false, publicKey: null });
    expect(await pushState()).toBe('unavailable');
    expect(await enablePush()).toBe('unavailable');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('subscribes with the server key and registers the endpoint and keys', async () => {
    const b = fakeBrowser('default');
    expect(await enablePush()).toBe('enabled');
    expect(b.serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    expect(b.pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(api.post).toHaveBeenCalledWith('/push-subscriptions', { endpoint: b.sub.endpoint, p256dh: 'BAUG', auth: 'AQID' });
  });

  it('does not subscribe when the user blocks notifications', async () => {
    const b = fakeBrowser('denied');
    expect(await pushState()).toBe('denied');
    expect(await enablePush()).toBe('denied');
    expect(b.pushManager.subscribe).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('unsubscribes this device on the server and in the browser', async () => {
    const b = fakeBrowser('granted', true);
    expect(await pushState()).toBe('enabled');
    expect(await disablePush()).toBe('disabled');
    expect(api.delete).toHaveBeenCalledWith('/push-subscriptions', { query: { endpoint: b.sub.endpoint } });
    expect(b.sub.unsubscribe).toHaveBeenCalled();
  });
});

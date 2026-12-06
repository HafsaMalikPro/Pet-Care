/* PetCare service worker: Web Push notifications only (no offline caching). */
'use strict';

/** Only same-origin app paths may be opened from a notification (no open redirect via a crafted payload). */
function safePath(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : '/notifications';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'PetCare';
  const body = typeof data.body === 'string' ? data.body.slice(0, 400) : '';
  // Display first; then tell PetCare the device received it ("Delivered"). Acceptance by the push service alone is not
  // delivery. The ack carries no cookies: the token in the (encrypted, server-signed) payload is the proof.
  const ack = data.ack && typeof data.ack.url === 'string' && /^https?:\/\//.test(data.ack.url) && typeof data.ack.deliveryId === 'string' && typeof data.ack.token === 'string' ? data.ack : null;
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: '/icon.svg', badge: '/icon.svg', data: { url: safePath(data.url) } }).then(() => {
      if (!ack) return undefined;
      return fetch(ack.url, { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deliveryId: ack.deliveryId, token: ack.token }) }).catch(() => undefined);
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if (w.url.startsWith(self.location.origin) && 'focus' in w) return w.navigate(target).then((c) => (c || w).focus());
      return self.clients.openWindow(target);
    }),
  );
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/icon.svg', badge: '/icon.svg', data: { url: safePath(data.url) } }));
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

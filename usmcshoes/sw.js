// Service worker mínimo: permite instalar la app. No guarda nada en caché (los datos siempre vienen frescos).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

/* Avisos de pedidos nuevos (Web Push) */
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || 'Usmcshoes', { body: d.body || '', tag: d.tag || 'usmc', icon: 'img/icon-192.png?v=4', badge: 'img/icon-192.png?v=4', renotify: true, requireInteraction: true, vibrate: [200, 100, 200] }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL('./?app=panel#admin', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(c => c.url.startsWith(self.registration.scope) && c.url.endsWith('#admin'));
    return c ? c.focus() : self.clients.openWindow(url);
  }));
});

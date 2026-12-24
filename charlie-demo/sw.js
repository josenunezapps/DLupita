// El Carrito de Charlie · service worker: permite instalar la app y guarda las fotos para que cargue rápido.
// Nunca guarda la API (/api/*): pedidos, precios y panel siempre van en vivo.
const CACHE = 'charlie-img-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  if (/\/img\/[^/]+\.(webp|png)$/.test(u.pathname)) {
    e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#17100d;color:#fff2d8;font:18px system-ui;display:grid;place-items:center;height:100vh;text-align:center;margin:0"><div><h2>Sin conexión</h2><p>Revisá tu internet y volvé a intentar.</p></div>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
  }
});

// Avisos de pedidos nuevos (Web Push) para el panel
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'El Carrito de Charlie', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'El Carrito de Charlie', { body: d.body || '', tag: d.tag || 'charlie', icon: 'img/icon-192.png', badge: 'img/icon-192.png', data: { url: d.url || '/panel/#admin' }, renotify: true }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/panel/#admin', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => { for (const c of cs) { if (c.url.split('#')[0] === url.split('#')[0] && 'focus' in c) return c.focus(); } return self.clients.openWindow(url); }));
});

// Service worker de Locutor: agrega los encabezados que permiten usar varios núcleos
// (SharedArrayBuffer) en GitHub Pages, que no deja configurar encabezados propios.
// Se aplican a la página y al worker del motor de voz (engine-worker.js).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

function isolate(res) {
  if (!res || res.status === 0) return res;
  const headers = new Headers(res.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.mode === 'navigate') {
    // Siempre consulta la versión más nueva de la página (sin esperar el caché de 10 minutos).
    e.respondWith(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(isolate).catch(() => fetch(req)));
    return;
  }
  if (req.destination === 'worker' && new URL(req.url).origin === self.location.origin) {
    e.respondWith(fetch(req).then(isolate));
  }
});

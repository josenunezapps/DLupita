// LC Burger · tienda + API en un solo Worker de Cloudflare con D1 (tablas lc_*).
// Públicas:  GET  /api/catalog     productos, ajustes públicos, si el local está abierto
//            GET  /api/club?phone= sellos de un teléfono (sin nombre ni datos personales)
//            GET  /api/img/:key    foto subida desde el panel
//            POST /api/visit       {page} conteo anónimo (sin IP)
//            POST /api/quote       simula el pedido (cupón, premio, zona) sin guardarlo
//            POST /api/order       pedido: el servidor recalcula precios, cupón, club, zona y horario
//            POST /api/login       {pin} → {token}      POST /api/logout
// Dueño (Authorization: Bearer):
//            GET  /api/admin/data  productos, ajustes, cupones, pedidos y visitas
//            PUT  /api/admin/product · DELETE /api/admin/product/:id · PUT /api/admin/order-products {ids}
//            PUT  /api/admin/settings · PUT /api/admin/coupon · DELETE /api/admin/coupon/:code
//            PUT  /api/admin/order/:id {status} · DELETE /api/admin/orders · POST /api/admin/seed
//            POST /api/admin/pin {current,next} · POST /api/admin/reset
import * as L from '../../lc-logic.js';

const SESSION_DAYS = 180, MAX_LOGIN = 8, MAX_ORDERS = 12, WINDOW = 15 * 60000, ORDER_DAYS = 90, MAX_IMAGE = 1_500_000, MAX_BODY = 2_500_000;
const DEFAULT_PIN = '1234';

class HttpError extends Error { constructor(status, msg, field = '') { super(msg); this.status = status; this.field = field; } }
const fail = (status, msg, field) => { throw new HttpError(status, msg, field); };
const now = () => Date.now();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const token = (n = 40) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => (b % 36).toString(36)).join('');
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });

async function body(req) {
  if (Number(req.headers.get('Content-Length') || 0) > MAX_BODY) fail(413, 'El pedido es demasiado grande.');
  if (!/application\/json/i.test(req.headers.get('Content-Type') || '')) fail(415, 'Formato inválido.');
  try { return await req.json(); } catch { fail(400, 'Datos inválidos.'); }
}
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

/* ---------- base ---------- */
async function ensure(env) {
  const s = await env.DB.prepare('SELECT 1 AS x FROM lc_settings WHERE id = 1').first();
  if (s) return;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO lc_settings (id, data) VALUES (1, ?)').bind(JSON.stringify(L.cleanSettings({}))),
    env.DB.prepare('INSERT OR IGNORE INTO lc_auth (id, salt, hash) VALUES (1, ?, ?)').bind(b64(salt), await hashPin(DEFAULT_PIN, salt)),
    ...L.cleanProducts(L.DEFAULT_PRODUCTS).map((p, i) => env.DB.prepare('INSERT OR IGNORE INTO lc_products (id, data, position) VALUES (?, ?, ?)').bind(p.id, JSON.stringify(p), i)),
    ...[{ code: 'BIENVENIDA', type: 'percent', value: 10, firstOrderOnly: true }, { code: 'LOCOS10', type: 'percent', value: 10 }].map(c => L.cleanCoupon(c))
      .map(c => env.DB.prepare('INSERT OR IGNORE INTO lc_coupons (code, data) VALUES (?, ?)').bind(c.code, JSON.stringify(c))),
  ]);
}
const getSettings = async env => L.cleanSettings(JSON.parse((await env.DB.prepare('SELECT data FROM lc_settings WHERE id = 1').first())?.data || '{}'));
const getProducts = async env => (await env.DB.prepare('SELECT data FROM lc_products ORDER BY position, id').all()).results.map(r => JSON.parse(r.data));
const getCoupons = async env => (await env.DB.prepare('SELECT data FROM lc_coupons ORDER BY code').all()).results.map(r => JSON.parse(r.data));
const rowToOrder = r => L.cleanOrder({ ...r, items: JSON.parse(r.items) });

async function limited(env, ip, kind, max) {
  const since = now() - WINDOW;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM lc_attempts WHERE ip = ? AND kind = ? AND at > ?').bind(ip, kind, since).first();
  return (row?.n || 0) >= max;
}
const hit = (env, ip, kind) => env.DB.prepare('INSERT INTO lc_attempts (ip, kind, at) VALUES (?, ?, ?)').bind(ip, kind, now()).run();

async function requireOwner(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[a-z0-9]{40}$/.test(t)) fail(401, 'Iniciá sesión de nuevo.');
  const row = await env.DB.prepare('SELECT expires FROM lc_sessions WHERE token = ?').bind(t).first();
  if (!row || row.expires < now()) fail(401, 'La sesión venció. Iniciá sesión de nuevo.');
  return t;
}
async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) { if (image === '' || /^\.\/img\/[\w.-]+$/.test(image) || /^\/api\/img\/[\w-]{1,80}$/.test(image)) return image; fail(400, 'Foto inválida.'); }
  const bytes = unb64(m[2]); if (bytes.length > MAX_IMAGE) fail(413, 'La foto es demasiado grande.');
  const key = `${id}-${now().toString(36)}`.slice(0, 80);
  await env.DB.prepare('INSERT INTO lc_images (key, type, data, created) VALUES (?, ?, ?, ?)').bind(key, m[1], bytes, now()).run();
  return `/api/img/${key}`;
}
const imageKey = img => (/^\/api\/img\/([\w-]+)$/.exec(img || '') || [])[1] || null;

async function publicCatalog(env) {
  const [products, settings] = await Promise.all([getProducts(env), getSettings(env)]);
  const t = now(), a = await env.DB.prepare('SELECT changed FROM lc_auth WHERE id = 1').first();
  return { products, settings, open: L.isOpenNow(settings, t), label: L.openLabel(settings, t), serverTime: t, defaultPin: !a?.changed };
}
async function insertOrders(env, list) {
  // los pedidos de ejemplo llevan id propio; los reales los numera la base
  const sql = 'INSERT INTO lc_orders (id, created, updated, status, name, phone, pkey, mode, address, zone, pay, notes, items, subtotal, delivery, discount, coupon, reward, total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
  for (let i = 0; i < list.length; i += 50) await env.DB.batch(list.slice(i, i + 50).map(o => env.DB.prepare(sql).bind(o.id, o.created, o.updated, o.status, o.name, o.phone, L.phoneKey(o.phone), o.mode, o.address, o.zone, o.pay, o.notes, JSON.stringify(o.items), o.subtotal, o.delivery, o.discount, o.coupon, o.reward, o.total)));
}

/* ---------- rutas ---------- */
async function api(req, env, url) {
  const path = url.pathname.replace(/^\/api\//, ''), m = req.method, ip = req.headers.get('CF-Connecting-IP') || 'local';
  await ensure(env);

  if (m === 'GET' && path === 'catalog') return json(await publicCatalog(env));
  if (m === 'GET' && path.startsWith('img/')) {
    const row = await env.DB.prepare('SELECT type, data FROM lc_images WHERE key = ?').bind(path.slice(4)).first();
    if (!row) fail(404, 'No encontrada.');
    return new Response(row.data, { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
  }
  if (m === 'POST' && path === 'visit') {
    const b = await body(req).catch(() => ({})), page = b.page === 'panel' ? 'panel' : 'tienda';
    if (page === 'tienda') await env.DB.prepare('INSERT INTO lc_visits (day, page, n) VALUES (?, ?, 1) ON CONFLICT(day, page) DO UPDATE SET n = n + 1').bind(L.argTime(now()).date, page).run();
    return json({ ok: true });
  }
  if (m === 'GET' && path === 'club') {
    if (await limited(env, ip, 'club', 40)) fail(429, 'Demasiadas consultas. Esperá unos minutos.');
    await hit(env, ip, 'club');
    const settings = await getSettings(env), k = L.phoneKey(url.searchParams.get('phone'));
    if (k.length < 8) fail(400, 'Teléfono inválido.');
    const rows = (await env.DB.prepare('SELECT phone, status, reward FROM lc_orders WHERE pkey = ?').bind(k).all()).results;
    return json({ club: L.clubState(rows, k, settings.club) });
  }
  if (m === 'POST' && path === 'quote') {
    if (await limited(env, ip, 'quote', 120)) fail(429, 'Demasiadas consultas. Esperá unos minutos.');
    await hit(env, ip, 'quote');
    const input = await body(req), [settings, products, coupons] = await Promise.all([getSettings(env), getProducts(env), getCoupons(env)]);
    const k = L.phoneKey(input.phone), code = String(input.coupon || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const related = (await env.DB.prepare("SELECT phone, status, reward, coupon FROM lc_orders WHERE pkey = ? OR (coupon != '' AND coupon = ?)").bind(k || '-', code || '-').all()).results;
    try { return json({ quote: L.quote(input, { products, settings, coupons, orders: related, ts: now() }, true) }); } catch (e) { if (e instanceof L.QuoteError) fail(422, e.message, e.field); throw e; }
  }
  if (m === 'POST' && path === 'order') {
    if (await limited(env, ip, 'order', MAX_ORDERS)) fail(429, 'Hiciste muchos pedidos seguidos. Probá en unos minutos.');
    const input = await body(req), [settings, products, coupons] = await Promise.all([getSettings(env), getProducts(env), getCoupons(env)]);
    const k = L.phoneKey(input.phone), code = String(input.coupon || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const related = (await env.DB.prepare("SELECT phone, status, reward, coupon FROM lc_orders WHERE pkey = ? OR (coupon != '' AND coupon = ?)").bind(k || '-', code || '-').all()).results;
    let q; try { q = L.quote(input, { products, settings, coupons, orders: related, ts: now() }); } catch (e) { if (e instanceof L.QuoteError) fail(422, e.message, e.field); throw e; }
    await hit(env, ip, 'order');
    const t = now();
    const res = await env.DB.prepare('INSERT INTO lc_orders (created, updated, status, name, phone, pkey, mode, address, zone, pay, notes, items, subtotal, delivery, discount, coupon, reward, total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(t, t, 'pendiente', q.name, q.phone, L.phoneKey(q.phone), q.mode, q.address, q.zone, q.pay, q.notes, JSON.stringify(q.items), q.subtotal, q.delivery, q.discount, q.coupon, q.reward, q.total).run();
    // limpieza de datos viejos (privacidad de la demo)
    await env.DB.batch([env.DB.prepare('DELETE FROM lc_orders WHERE created < ?').bind(t - ORDER_DAYS * 86400000), env.DB.prepare('DELETE FROM lc_attempts WHERE at < ?').bind(t - 3600000)]);
    return json({ order: { id: res.meta.last_row_id, ...q, status: 'pendiente', created: t, updated: t } }, 201);
  }
  if (m === 'POST' && path === 'login') {
    if (await limited(env, ip, 'login', MAX_LOGIN)) fail(429, 'Demasiados intentos. Esperá unos minutos.');
    const { pin } = await body(req), auth = await env.DB.prepare('SELECT salt, hash FROM lc_auth WHERE id = 1').first();
    if (!auth || !same(await hashPin(String(pin || ''), unb64(auth.salt)), auth.hash)) { await hit(env, ip, 'login'); fail(401, 'Clave incorrecta.'); }
    const tk = token();
    await env.DB.batch([env.DB.prepare('INSERT INTO lc_sessions (token, expires) VALUES (?, ?)').bind(tk, now() + SESSION_DAYS * 86400000), env.DB.prepare('DELETE FROM lc_sessions WHERE expires < ?').bind(now())]);
    return json({ token: tk });
  }
  if (m === 'POST' && path === 'logout') { const t = await requireOwner(req, env); await env.DB.prepare('DELETE FROM lc_sessions WHERE token = ?').bind(t).run(); return json({ ok: true }); }
  if (!path.startsWith('admin/')) fail(404, 'No encontrado.');

  const session = await requireOwner(req, env);

  if (m === 'GET' && path === 'admin/data') {
    const [cat, coupons, orders, visits] = await Promise.all([publicCatalog(env), getCoupons(env),
      env.DB.prepare('SELECT * FROM lc_orders ORDER BY created DESC, id DESC LIMIT 600').all(),
      env.DB.prepare('SELECT day, n FROM lc_visits WHERE page = ? ORDER BY day DESC LIMIT 30').bind('tienda').all()]);
    return json({ ...cat, coupons, orders: orders.results.map(rowToOrder), visits: visits.results });
  }
  if (m === 'PUT' && path === 'admin/product') {
    const { product } = await body(req), p = L.cleanProduct({ ...product, img: '' }); if (!p) fail(400, 'Revisá el nombre del producto.');
    p.img = await saveImage(env, p.id, String(product.img || ''));
    const old = await env.DB.prepare('SELECT data FROM lc_products WHERE id = ?').bind(p.id).first();
    if (old) { const k = imageKey(JSON.parse(old.data).img); if (k && k !== imageKey(p.img)) await env.DB.prepare('DELETE FROM lc_images WHERE key = ?').bind(k).run(); }
    const pos = (await env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM lc_products').first()).n;
    await env.DB.prepare('INSERT INTO lc_products (id, data, position) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').bind(p.id, JSON.stringify(p), pos).run();
    return json({ product: p });
  }
  if (m === 'DELETE' && path.startsWith('admin/product/')) {
    const id = path.slice(14), row = await env.DB.prepare('SELECT data FROM lc_products WHERE id = ?').bind(id).first();
    if (row) { const k = imageKey(JSON.parse(row.data).img); if (k) await env.DB.prepare('DELETE FROM lc_images WHERE key = ?').bind(k).run(); }
    await env.DB.prepare('DELETE FROM lc_products WHERE id = ?').bind(id).run(); return json({ ok: true });
  }
  if (m === 'PUT' && path === 'admin/order-products') {
    const { ids } = await body(req); if (!Array.isArray(ids)) fail(400, 'Datos inválidos.');
    await env.DB.batch(ids.slice(0, 80).map((id, i) => env.DB.prepare('UPDATE lc_products SET position = ? WHERE id = ?').bind(i, String(id)))); return json({ ok: true });
  }
  if (m === 'PUT' && path === 'admin/settings') {
    const { settings } = await body(req), s = L.cleanSettings(settings); if (!s.name) fail(400, 'El local necesita un nombre.');
    await env.DB.prepare('UPDATE lc_settings SET data = ? WHERE id = 1').bind(JSON.stringify(s)).run(); return json({ settings: s });
  }
  if (m === 'PUT' && path === 'admin/coupon') {
    const { coupon } = await body(req), c = L.cleanCoupon(coupon); if (!c) fail(400, 'El código necesita al menos 3 letras o números.');
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM lc_coupons').first()).n, exists = await env.DB.prepare('SELECT 1 AS x FROM lc_coupons WHERE code = ?').bind(c.code).first();
    if (!exists && n >= 50) fail(400, 'Hay demasiados cupones.');
    await env.DB.prepare('INSERT INTO lc_coupons (code, data) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET data = excluded.data').bind(c.code, JSON.stringify(c)).run(); return json({ coupon: c });
  }
  if (m === 'DELETE' && path.startsWith('admin/coupon/')) { await env.DB.prepare('DELETE FROM lc_coupons WHERE code = ?').bind(path.slice(13).toUpperCase()).run(); return json({ ok: true }); }
  if (m === 'PUT' && path.startsWith('admin/order/')) {
    const id = Number(path.slice(12)), { status } = await body(req); if (!L.STATUS[status]) fail(400, 'Estado inválido.');
    const row = await env.DB.prepare('SELECT status FROM lc_orders WHERE id = ?').bind(id).first(); if (!row) fail(404, 'Pedido no encontrado.');
    if (row.status === 'cancelado' || row.status === 'entregado') fail(409, 'Ese pedido ya está cerrado.');
    await env.DB.prepare('UPDATE lc_orders SET status = ?, updated = ? WHERE id = ?').bind(status, now(), id).run(); return json({ ok: true });
  }
  if (m === 'DELETE' && path === 'admin/orders') { await env.DB.prepare('DELETE FROM lc_orders').run(); return json({ ok: true }); }
  if (m === 'POST' && path === 'admin/seed') {
    const [products, settings] = await Promise.all([getProducts(env), getSettings(env)]);
    const max = (await env.DB.prepare('SELECT COALESCE(MAX(id), 1000) AS n FROM lc_orders').first()).n;
    const list = L.sampleOrders(products, settings, now(), max + 1).map(L.cleanOrder).filter(Boolean);
    if (!list.length) fail(400, 'Primero cargá productos en la carta.');
    await insertOrders(env, list); return json({ added: list.length });
  }
  if (m === 'POST' && path === 'admin/pin') {
    const { current, next } = await body(req), auth = await env.DB.prepare('SELECT salt, hash FROM lc_auth WHERE id = 1').first();
    if (!same(await hashPin(String(current || ''), unb64(auth.salt)), auth.hash)) fail(401, 'La clave actual no es correcta.');
    if (!/^\d{4,8}$/.test(String(next || ''))) fail(400, 'La clave nueva debe tener entre 4 y 8 números.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await env.DB.batch([env.DB.prepare('UPDATE lc_auth SET salt = ?, hash = ?, changed = 1 WHERE id = 1').bind(b64(salt), await hashPin(String(next), salt)), env.DB.prepare('DELETE FROM lc_sessions WHERE token <> ?').bind(session)]);
    return json({ ok: true });
  }
  if (m === 'POST' && path === 'admin/reset') {
    await env.DB.batch(['lc_orders', 'lc_products', 'lc_settings', 'lc_coupons', 'lc_images', 'lc_visits', 'lc_attempts'].map(t => env.DB.prepare('DELETE FROM ' + t)));
    await ensure(env); return json({ ok: true });
  }
  fail(404, 'No encontrado.');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); }
      catch (e) {
        if (e instanceof HttpError) return json({ error: e.message, field: e.field }, e.status);
        console.error(e); return json({ error: 'Error del servidor. Probá de nuevo.' }, 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
};

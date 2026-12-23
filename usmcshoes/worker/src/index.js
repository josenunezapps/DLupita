// Usmcshoes · DEMO de zapatería (Zenix AR): tienda + panel + API en un solo Cloudflare Worker con D1.
// Assets: la carpeta usmcshoes/. Binding D1: DB (comparte la base de Bodegón; todas las tablas son usmc_*).
// Responde bajo zenix.com.ar/usmcshoes/ (se quita el prefijo y se atiende igual que en la raíz).
//
// Públicas:  GET  /api/catalog     productos activos (con stock por talle) + datos del local
//            POST /api/order       {name,phone,mode,address,note,pay,items:[{id,t,qty}]} → pedido creado
//            GET  /api/track/:code  estado de un pedido (sin datos personales)
//            POST /api/wait        {prodId,t,name,phone}  aviso cuando llegue un talle
//            GET  /api/img/:key    foto subida desde el panel
//            POST /api/login       {password} → {token}      POST /api/logout
// Dueño:     GET  /api/admin/data  productos (todos), pedidos, avisos, ajustes
//            PUT  /api/admin/product  {product}      DELETE /api/admin/product/:id
//            PUT  /api/admin/stock    {id,size,qty}   PUT /api/admin/active {id,active}
//            POST /api/admin/prices   {updates:[{id,price}]}
//            PUT  /api/admin/settings {settings}      POST /api/admin/password {current,next}
//            PUT  /api/admin/order/:id {status}       DELETE /api/admin/order/:id (entregado/cancelado)
//            PUT  /api/admin/wait/:id
//            GET  /api/admin/push/key · POST /api/admin/push/subscribe|unsubscribe|test   avisos al celular
// Páginas:   /?m=<id>  abre un modelo (con vista previa propia al compartir)   /?pedido=<código>  seguimiento

import { publicKey, notifyAll, saveSub } from './push.js';

const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 8;          // intentos de ingreso fallidos por IP cada 15 minutos
const MAX_PUBLIC = 15;           // pedidos / avisos por IP cada 15 minutos
const MAX_IMAGE = 1_500_000;     // bytes
const RESERVE_MS = 3 * 3600 * 1000; // un pedido nuevo reserva sus pares este tiempo, hasta que el local lo confirme o cancele
const PREFIX = '/usmcshoes';
const CAT_KEY = new Request('https://usmcshoes.cache/catalog');
const SIZES = [39, 40, 41, 42, 43, 44, 45];
const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?zenix\.com\.ar$/, /^https:\/\/josenunezapps\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/[a-z0-9-]+\.workers\.dev$/];

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const b64 = buf => { let s = ''; for (const c of new Uint8Array(buf)) s += String.fromCharCode(c); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const token = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/[+/=]/g, '').slice(0, n);
const now = () => Date.now();
const int = (v, min, max, msg) => { const n = Math.round(Number(v)); if (!Number.isSafeInteger(n) || n < min || n > max) fail(400, msg); return n; };

function cors(req) {
  const o = req.headers.get('Origin') || '';
  if (!ALLOWED_ORIGINS.some(r => r.test(o))) return {};
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
const json = (req, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) } });

async function body(req) {
  if (Number(req.headers.get('Content-Length') || 0) > 8_000_000) fail(413, 'Los datos son demasiado grandes.');
  try { return await req.json(); } catch { fail(400, 'Datos inválidos.'); }
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function requireOwner(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) fail(401, 'Iniciá sesión de nuevo.');
  const row = await env.DB.prepare('SELECT expires FROM usmc_sessions WHERE token = ?').bind(t).first();
  if (!row || row.expires < now()) fail(401, 'La sesión venció. Iniciá sesión de nuevo.');
  return t;
}

async function limit(env, req, prefix, max, msg) {
  const ip = prefix + (req.headers.get('CF-Connecting-IP') || 'local');
  const since = now() - 15 * 60 * 1000;
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM usmc_attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n >= max) fail(429, msg);
  return () => env.DB.batch([env.DB.prepare('INSERT INTO usmc_attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM usmc_attempts WHERE at < ?').bind(since)]);
}

const THEME_IDS = ['esmeralda', 'bordo', 'azul', 'cuero', 'negro'];
const DEFAULT_SETTINGS = { name: 'Usmcshoes', wa: '', address: '', hours: '', ig: 'zapatos_usmc_', shipping: 0, freeFrom: 0, alias: '', payNote: '', holder: '', cbu: '', bank: '', theme: 'esmeralda' };
async function getSettings(env) {
  const r = await env.DB.prepare('SELECT data FROM usmc_settings WHERE id = 1').first();
  return { ...DEFAULT_SETTINGS, ...(r ? JSON.parse(r.data) : {}) };
}
const outProduct = r => ({ ...JSON.parse(r.data), id: r.id, active: !!r.active });
async function getProducts(env, admin) {
  const rows = await env.DB.prepare(`SELECT id, data, active FROM usmc_products ${admin ? '' : 'WHERE active = 1'} ORDER BY position, id`).all();
  return rows.results.map(outProduct);
}
const outOrder = r => ({ id: r.id, code: r.code || '', until: r.status === 'nuevo' ? r.created + RESERVE_MS : 0, ts: r.created, status: r.status, name: r.name, phone: r.phone, mode: r.mode, address: r.address, note: r.note, pay: r.pay, items: JSON.parse(r.items), shipping: r.shipping, total: r.total });

// Pares apartados por pedidos nuevos todavía sin confirmar: Map "id|talle" → cantidad.
async function getReserved(env, upTo = Number.MAX_SAFE_INTEGER) {
  const { results } = await env.DB.prepare("SELECT items FROM usmc_orders WHERE status = 'nuevo' AND created > ? AND id <= ?").bind(now() - RESERVE_MS, upTo).all();
  const out = new Map();
  for (const r of results) for (const i of JSON.parse(r.items)) out.set(`${i.id}|${i.t}`, (out.get(`${i.id}|${i.t}`) || 0) + i.qty);
  return out;
}
// Lo que ve el cliente: stock real menos lo reservado. `held` = talles sin pares libres solo porque están reservados.
function publicStock(p, reserved) {
  const stock = {}, held = [];
  for (const t of SIZES) {
    const real = Number(p.stock?.[t]) || 0, free = Math.max(0, real - (reserved.get(`${p.id}|${t}`) || 0));
    if (free) stock[t] = free; else if (real) held.push(t);
  }
  return { ...p, stock, held };
}

function cleanStock(s) {
  const out = {};
  for (const t of SIZES) { const n = Math.round(Number(s?.[t])); if (Number.isFinite(n) && n > 0) out[t] = Math.min(999, n); }
  return out;
}
const IMG_OK = /^(img\/[a-z0-9_-]+\.webp|api\/img\/[A-Za-z0-9_-]+)$/;
const pesos = n => '$ ' + Math.round(n).toLocaleString('es-AR');
const imgKey = u => (/^api\/img\/([A-Za-z0-9_-]+)$/.exec(u) || [])[1] || null;

async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) fail(400, 'Foto inválida.');
  const bytes = unb64(m[2]);
  if (bytes.length > MAX_IMAGE) fail(413, 'La foto es demasiado grande.');
  const key = `${id}-${now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  await env.DB.prepare('INSERT INTO usmc_images (key, type, data, created) VALUES (?, ?, ?, ?)').bind(key, m[1], bytes, now()).run();
  return `api/img/${key}`;
}

async function api(req, env, url, ctx) {
  const path = url.pathname.replace(/^\/api\//, '');
  const m = req.method;

  if (m === 'GET' && path === 'catalog') {
    // Copia en caché del borde por unos segundos: la primera carga desde un dispositivo nuevo no espera a la base.
    const hit = await caches.default.match(CAT_KEY).catch(() => null);
    const hdr = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) };
    if (hit) return new Response(hit.body, { status: 200, headers: hdr });
    const [products, settings, reserved] = await Promise.all([getProducts(env, false), getSettings(env), getReserved(env)]);
    const text = JSON.stringify({ products: products.map(p => publicStock(p, reserved)), settings });
    await caches.default.put(CAT_KEY, new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=20' } })).catch(() => {});
    return new Response(text, { headers: hdr });
  }

  if (m === 'GET' && path.startsWith('img/')) {
    const key = path.slice(4);
    if (!/^[A-Za-z0-9_-]{1,140}$/.test(key)) fail(404, 'No encontrada.');
    const row = await env.DB.prepare('SELECT type, data FROM usmc_images WHERE key = ?').bind(key).first();
    if (!row) fail(404, 'No encontrada.');
    return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', ...cors(req) } });
  }

  if (m === 'POST' && path === 'order') {
    const mark = await limit(env, req, 'o:', MAX_PUBLIC, 'Hiciste muchos pedidos seguidos. Esperá unos minutos.');
    const o = await body(req);
    const name = str(o.name, 60), phone = str(o.phone, 25), mode = o.mode === 'Envío' ? 'Envío' : 'Retiro';
    const address = mode === 'Envío' ? str(o.address, 120) : '', note = str(o.note, 300), pay = o.pay === 'Transferencia' ? 'Transferencia' : 'Efectivo';
    if (name.length < 3) fail(400, 'Escribí tu nombre y apellido.');
    if (phone.replace(/\D/g, '').length < 8) fail(400, 'Escribí un teléfono para poder contactarte.');
    if (mode === 'Envío' && address.length < 5) fail(400, 'Escribí la dirección de entrega.');
    const wanted = (Array.isArray(o.items) ? o.items : []).slice(0, 40);
    if (!wanted.length) fail(400, 'El pedido está vacío.');
    const reserved = await getReserved(env);
    const products = (await getProducts(env, false)).map(p => ({ ...publicStock(p, reserved), real: p.stock })), merged = new Map();
    for (const w of wanted) {
      const t = Math.round(Number(w?.t)), qty = Math.round(Number(w?.qty));
      if (!SIZES.includes(t) || !(qty >= 1 && qty <= 20)) fail(400, 'Revisá talles y cantidades.');
      const k = `${w.id}|${t}`; merged.set(k, { id: String(w.id), t, qty: (merged.get(k)?.qty || 0) + qty });
    }
    const items = [...merged.values()].map(w => {
      const p = products.find(p => p.id === w.id);
      if (!p || !(p.price > 0)) fail(409, 'Un modelo de tu pedido ya no está disponible. Revisá el carrito.');
      if ((p.stock?.[w.t] || 0) < w.qty) fail(409, `Ya no hay stock suficiente de ${p.name} en talle ${w.t}. Revisá el carrito.`);
      return { id: p.id, name: p.name, t: w.t, qty: w.qty, price: p.price };
    });
    const st = await getSettings(env), sub = items.reduce((a, i) => a + i.price * i.qty, 0);
    const shipping = mode === 'Envío' && sub < (Number(st.freeFrom) || Infinity) ? Math.max(0, Math.round(Number(st.shipping)) || 0) : 0;
    const total = sub + shipping, created = now(), code = token(20);
    const row = await env.DB.prepare('INSERT INTO usmc_orders (created, status, name, phone, mode, address, note, pay, items, shipping, total, code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(created, 'nuevo', name, phone, mode, address, note, pay, JSON.stringify(items), shipping, total, code).first();
    // Si dos personas piden el último par a la vez, gana el pedido que entró primero.
    const upToMe = await getReserved(env, row.id);
    const clash = items.find(i => (upToMe.get(`${i.id}|${i.t}`) || 0) > (Number(products.find(p => p.id === i.id).real?.[i.t]) || 0));
    if (clash) {
      await env.DB.prepare('DELETE FROM usmc_orders WHERE id = ?').bind(row.id).run();
      fail(409, `Justo reservaron el último par de ${clash.name} en talle ${clash.t}. Revisá el carrito.`);
    }
    await caches.default.delete(CAT_KEY).catch(() => {});
    const first = items[0], more = items.reduce((a, i) => a + i.qty, 0) - first.qty;
    ctx.waitUntil(notifyAll(env, { title: `Pedido nuevo #${row.id}`, body: `${name.split(' ')[0]}: ${first.qty > 1 ? first.qty + ' × ' : ''}${first.name}, talle ${first.t}${more ? ` y ${more} más` : ''} · ${pesos(total)}`, tag: 'pedido-' + row.id }).catch(e => console.error('push', e)));
    await mark();
    return json(req, { id: row.id, code, ts: created, status: 'nuevo', name, phone, mode, address, note, pay, items, shipping, total });
  }

  if (m === 'GET' && path.startsWith('track/')) {
    const code = path.slice(6);
    const o = /^[A-Za-z0-9]{12,40}$/.test(code) ? await env.DB.prepare('SELECT * FROM usmc_orders WHERE code = ?').bind(code).first() : null;
    if (!o) fail(404, 'No encontramos ese pedido.');
    return json(req, { id: o.id, ts: o.created, status: o.status, mode: o.mode, pay: o.pay, items: JSON.parse(o.items), shipping: o.shipping, total: o.total });
  }

  if (m === 'POST' && path === 'wait') {
    const mark = await limit(env, req, 'w:', MAX_PUBLIC, 'Probá de nuevo en unos minutos.');
    const w = await body(req), name = str(w.name, 60), phone = str(w.phone, 25);
    const t = Math.round(Number(w.t));
    if (!SIZES.includes(t)) fail(400, 'Talle inválido.');
    if (!name) fail(400, 'Escribí tu nombre.');
    if (phone.replace(/\D/g, '').length < 8) fail(400, 'Escribí un WhatsApp válido.');
    const p = await env.DB.prepare('SELECT id FROM usmc_products WHERE id = ? AND active = 1').bind(String(w.prodId || '')).first();
    if (!p) fail(404, 'Ese modelo ya no está.');
    await env.DB.prepare('INSERT INTO usmc_wait (created, prod_id, size, name, phone) VALUES (?, ?, ?, ?, ?)').bind(now(), p.id, t, name, phone).run();
    await mark();
    return json(req, { ok: true });
  }

  if (m === 'POST' && path === 'login') {
    const mark = await limit(env, req, '', MAX_ATTEMPTS, 'Demasiados intentos. Probá de nuevo en 15 minutos.');
    const { password } = await body(req);
    const auth = await env.DB.prepare('SELECT salt, hash FROM usmc_auth WHERE id = 1').first();
    if (!auth || !same(await hashPassword(String(password || ''), unb64(auth.salt)), auth.hash)) { await mark(); fail(401, 'Contraseña incorrecta.'); }
    const t = token();
    await env.DB.batch([env.DB.prepare('INSERT INTO usmc_sessions (token, expires) VALUES (?, ?)').bind(t, now() + SESSION_DAYS * 86400000), env.DB.prepare('DELETE FROM usmc_sessions WHERE expires < ?').bind(now())]);
    return json(req, { token: t });
  }

  if (m === 'POST' && path === 'logout') {
    const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (t) await env.DB.prepare('DELETE FROM usmc_sessions WHERE token = ?').bind(t).run();
    return json(req, { ok: true });
  }

  if (!path.startsWith('admin/')) fail(404, 'No encontrado.');
  const session = await requireOwner(req, env);

  if (m === 'GET' && path === 'admin/data') {
    const [products, settings, orders, wait] = await Promise.all([
      getProducts(env, true), getSettings(env),
      env.DB.prepare('SELECT * FROM usmc_orders ORDER BY created DESC LIMIT 500').all(),
      env.DB.prepare('SELECT * FROM usmc_wait ORDER BY created DESC LIMIT 300').all(),
    ]);
    return json(req, {
      products, settings, orders: orders.results.map(outOrder),
      waitlist: wait.results.map(w => ({ id: w.id, prodId: w.prod_id, t: w.size, name: w.name, phone: w.phone, ts: w.created, done: !!w.done })),
    });
  }

  if (m === 'PUT' && path === 'admin/product') {
    const p = (await body(req)).product;
    if (!p || typeof p !== 'object') fail(400, 'Producto inválido.');
    const id = str(p.id, 60);
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(id)) fail(400, 'Identificador inválido.');
    const name = str(p.name, 60), cat = str(p.cat, 30);
    if (!name) fail(400, 'Poné un nombre.');
    if (!cat) fail(400, 'Elegí una categoría.');
    const oldRow = await env.DB.prepare('SELECT data, position FROM usmc_products WHERE id = ?').bind(id).first();
    const oldImgs = oldRow ? JSON.parse(oldRow.data).imgs || [] : [];
    const imgs = [];
    for (const u of (Array.isArray(p.imgs) ? p.imgs : []).slice(0, 6)) {
      const s = String(u || '');
      if (s.startsWith('data:image/')) imgs.push(await saveImage(env, id, s));
      else if (IMG_OK.test(s)) imgs.push(s);
      else fail(400, 'Foto inválida.');
    }
    const data = {
      name, cat, desc: str(p.desc, 400), price: int(p.price, 0, 100000000, 'Revisá el precio.'), oldPrice: int(p.oldPrice || 0, 0, 100000000, 'Revisá el precio anterior.'),
      tag: ['', 'Nuevo', 'Destacado', 'Oferta'].includes(p.tag) ? p.tag : '', featured: !!p.featured, stock: cleanStock(p.stock), imgs, demoSizes: !!p.demoSizes,
    };
    const position = oldRow ? oldRow.position : ((await env.DB.prepare('SELECT COALESCE(MIN(position), 1) - 1 AS p FROM usmc_products').first()).p);
    const stmts = [env.DB.prepare('INSERT INTO usmc_products (id, data, active, position) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, active = excluded.active').bind(id, JSON.stringify(data), p.active === false ? 0 : 1, position)];
    for (const u of oldImgs) { const k = imgKey(u); if (k && !imgs.includes(u)) stmts.push(env.DB.prepare('DELETE FROM usmc_images WHERE key = ?').bind(k)); }
    await env.DB.batch(stmts);
    return json(req, { ok: true });
  }

  if (m === 'DELETE' && path.startsWith('admin/product/')) {
    const id = decodeURIComponent(path.slice('admin/product/'.length));
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(id)) fail(400, 'Identificador inválido.');
    const row = await env.DB.prepare('SELECT data FROM usmc_products WHERE id = ?').bind(id).first();
    const stmts = [env.DB.prepare('DELETE FROM usmc_products WHERE id = ?').bind(id)];
    for (const u of row ? JSON.parse(row.data).imgs || [] : []) { const k = imgKey(u); if (k) stmts.push(env.DB.prepare('DELETE FROM usmc_images WHERE key = ?').bind(k)); }
    await env.DB.batch(stmts);
    return json(req, { ok: true });
  }

  if (m === 'PUT' && path === 'admin/stock') {
    const { id, size, qty } = await body(req);
    const t = Math.round(Number(size));
    if (!SIZES.includes(t)) fail(400, 'Talle inválido.');
    const n = int(qty, 0, 999, 'Cantidad inválida.');
    const row = await env.DB.prepare('SELECT data FROM usmc_products WHERE id = ?').bind(String(id || '')).first();
    if (!row) fail(404, 'Producto no encontrado.');
    const d = JSON.parse(row.data); d.stock = cleanStock({ ...d.stock, [t]: n });
    await env.DB.prepare('UPDATE usmc_products SET data = ? WHERE id = ?').bind(JSON.stringify(d), String(id)).run();
    return json(req, { ok: true });
  }

  if (m === 'PUT' && path === 'admin/active') {
    const { id, active } = await body(req);
    await env.DB.prepare('UPDATE usmc_products SET active = ? WHERE id = ?').bind(active ? 1 : 0, String(id || '')).run();
    return json(req, { ok: true });
  }

  if (m === 'POST' && path === 'admin/prices') {
    const { updates } = await body(req);
    if (!Array.isArray(updates) || !updates.length || updates.length > 200) fail(400, 'No hay precios para actualizar.');
    const stmts = [];
    for (const u of updates) {
      const price = int(u?.price, 0, 100000000, 'Revisá los precios.');
      const row = await env.DB.prepare('SELECT data FROM usmc_products WHERE id = ?').bind(String(u?.id || '')).first();
      if (!row) continue;
      const d = JSON.parse(row.data); d.price = price;
      stmts.push(env.DB.prepare('UPDATE usmc_products SET data = ? WHERE id = ?').bind(JSON.stringify(d), String(u.id)));
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json(req, { ok: true, n: stmts.length });
  }

  if (m === 'PUT' && path === 'admin/settings') {
    const s = (await body(req)).settings || {};
    const next = {
      name: str(s.name, 40) || 'Usmcshoes', wa: str(s.wa, 25), address: str(s.address, 80), hours: str(s.hours, 80), ig: str(s.ig, 40).replace(/[^A-Za-z0-9._]/g, ''),
      shipping: int(s.shipping || 0, 0, 10000000, 'Revisá el costo de envío.'), freeFrom: int(s.freeFrom || 0, 0, 100000000, 'Revisá el envío gratis.'),
      alias: str(s.alias, 40), payNote: str(s.payNote, 90), holder: str(s.holder, 60), bank: str(s.bank, 40), cbu: str(s.cbu, 22).replace(/\D/g, ''),
      theme: THEME_IDS.includes(s.theme) ? s.theme : 'esmeralda',
    };
    await env.DB.prepare('INSERT INTO usmc_settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').bind(JSON.stringify(next)).run();
    return json(req, { ok: true });
  }

  if (m === 'PUT' && path.startsWith('admin/order/')) {
    const id = Number(path.slice('admin/order/'.length));
    const { status } = await body(req);
    if (!Number.isSafeInteger(id) || !['confirmado', 'entregado', 'cancelado'].includes(status)) fail(400, 'Datos inválidos.');
    const o = await env.DB.prepare('SELECT status, items FROM usmc_orders WHERE id = ?').bind(id).first();
    if (!o) fail(404, 'Pedido no encontrado.');
    const ok = { nuevo: ['confirmado', 'cancelado'], confirmado: ['entregado', 'cancelado'] }[o.status] || [];
    if (!ok.includes(status)) fail(409, 'Ese pedido ya cambió de estado.');
    const items = JSON.parse(o.items), stmts = [];
    if (status === 'confirmado' || (status === 'cancelado' && o.status === 'confirmado')) {
      const sign = status === 'confirmado' ? -1 : 1, cache = new Map();
      for (const i of items) {
        let d = cache.get(i.id);
        if (!d) { const r = await env.DB.prepare('SELECT data FROM usmc_products WHERE id = ?').bind(i.id).first(); d = r ? JSON.parse(r.data) : null; if (d) cache.set(i.id, d); }
        if (!d) { if (sign < 0) fail(409, `${i.name} ya no existe en el catálogo.`); continue; }
        const cur = Number(d.stock?.[i.t]) || 0, nextQty = cur + sign * i.qty;
        if (nextQty < 0) fail(409, `Sin stock suficiente de ${i.name} talle ${i.t}`);
        d.stock = cleanStock({ ...d.stock, [i.t]: nextQty });
      }
      for (const [pid, d] of cache) stmts.push(env.DB.prepare('UPDATE usmc_products SET data = ? WHERE id = ?').bind(JSON.stringify(d), pid));
    }
    stmts.push(env.DB.prepare('UPDATE usmc_orders SET status = ? WHERE id = ? AND status = ?').bind(status, id, o.status));
    await env.DB.batch(stmts);
    return json(req, { ok: true });
  }

  if (m === 'DELETE' && path.startsWith('admin/order/')) {
    const id = Number(path.slice('admin/order/'.length));
    if (!Number.isSafeInteger(id)) fail(400, 'Datos inválidos.');
    const r = await env.DB.prepare("DELETE FROM usmc_orders WHERE id = ? AND status IN ('entregado', 'cancelado')").bind(id).run();
    if (!r.meta.changes) fail(409, 'Solo se pueden borrar pedidos entregados o cancelados.');
    return json(req, { ok: true });
  }

  if (m === 'PUT' && path.startsWith('admin/wait/')) {
    const id = Number(path.slice('admin/wait/'.length));
    if (!Number.isSafeInteger(id)) fail(400, 'Datos inválidos.');
    await env.DB.prepare('UPDATE usmc_wait SET done = 1 WHERE id = ?').bind(id).run();
    return json(req, { ok: true });
  }

  if (m === 'GET' && path === 'admin/push/key') return json(req, { key: await publicKey(env) });
  if (m === 'POST' && path === 'admin/push/subscribe') {
    if (!await saveSub(env, (await body(req)).subscription, session)) fail(400, 'No se pudo activar el aviso en este dispositivo.');
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/unsubscribe') {
    await env.DB.prepare('DELETE FROM usmc_push WHERE endpoint = ?').bind(str((await body(req)).endpoint, 600)).run();
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/test') return json(req, { sent: await notifyAll(env, { title: 'Aviso de prueba', body: 'Así te va a llegar cada pedido nuevo.', tag: 'prueba' }) });

  if (m === 'POST' && path === 'admin/password') {
    const { current, next } = await body(req);
    const auth = await env.DB.prepare('SELECT salt, hash FROM usmc_auth WHERE id = 1').first();
    if (!auth || !same(await hashPassword(String(current || ''), unb64(auth.salt)), auth.hash)) fail(401, 'La contraseña actual no es correcta.');
    if (String(next || '').length < 8) fail(400, 'La nueva contraseña tiene que tener al menos 8 caracteres.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await env.DB.batch([
      env.DB.prepare('UPDATE usmc_auth SET salt = ?, hash = ? WHERE id = 1').bind(b64(salt), await hashPassword(String(next), salt)),
      env.DB.prepare('DELETE FROM usmc_sessions WHERE token <> ?').bind(session),
    ]);
    return json(req, { ok: true });
  }

  fail(404, 'No encontrado.');
}

// Vista previa propia (título, precio y foto) para los enlaces de un modelo.
async function shareModel(res, env, base, id) {
  const p = /^[A-Za-z0-9_-]{1,60}$/.test(id) ? (await getProducts(env, false)).find(p => p.id === id) : null;
  if (!p) return res;
  const title = `${p.name}${p.price > 0 ? ' · ' + pesos(p.price) : ''} | Usmcshoes`, desc = (p.desc ? p.desc + ' ' : '') + 'Mirá los talles disponibles y hacé tu pedido.';
  const img = p.imgs?.[0] ? base + p.imgs[0].replace(/^img\/([a-z0-9_-]+)\.webp$/, 'img/og/$1.jpg') : null;
  const set = v => ({ element(e) { e.setAttribute('content', v); } });
  const rw = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[property="og:title"]', set(title)).on('meta[property="og:description"]', set(desc)).on('meta[name="description"]', set(desc));
  if (img) rw.on('meta[property="og:image"]', set(img));
  return rw.transform(res);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    let path = url.pathname;
    if (path === PREFIX) return Response.redirect(url.origin + PREFIX + '/' + url.search + url.hash, 301);
    let prefix = '';
    if (path.startsWith(PREFIX + '/')) { prefix = PREFIX; path = path.slice(PREFIX.length) || '/'; url.pathname = path; }
    if (path.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
      try {
        const res = await api(req, env, url, ctx);
        if (req.method !== 'GET' && path.startsWith('/api/admin/')) await caches.default.delete(CAT_KEY).catch(() => {});   // los cambios del panel se ven enseguida
        return res;
      }
      catch (e) {
        if (e instanceof HttpError) return json(req, { error: e.message }, e.status);
        console.error(e);
        return json(req, { error: 'Error del servidor. Probá de nuevo.' }, 500);
      }
    }
    // Acceso corto al panel: /panel abre la misma página directo en el panel.
    if (path === '/panel' || path === '/panel/') return Response.redirect(url.origin + prefix + '/?app=panel#admin', 302);
    // La app instalable del panel es otra app: misma página, pero con su propio manifiesto.
    if (path === '/' && url.searchParams.get('app') === 'panel' && req.method === 'GET') {
      const res = await env.ASSETS.fetch(new Request(url.origin + '/', req));
      return new HTMLRewriter()
        .on('link[rel="manifest"]', { element(e) { e.setAttribute('href', 'manifest-panel.webmanifest'); } })
        .on('title', { element(e) { e.setInnerContent('Panel Usmcshoes'); } })
        .transform(res);
    }
    if (path === '/' && req.method === 'GET' && url.searchParams.has('m')) {
      const res = await env.ASSETS.fetch(new Request(url.origin + '/', { headers: { Accept: 'text/html' } }));
      return shareModel(res, env, url.origin + prefix + '/', url.searchParams.get('m')).catch(() => env.ASSETS.fetch(new Request(url.origin + '/', req)));
    }
    return env.ASSETS.fetch(new Request(url.origin + path + url.search, req));
  },
};

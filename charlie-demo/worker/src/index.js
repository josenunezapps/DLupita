// El Carrito de Charlie (demo de Zenix AR) · tienda + API en un solo Cloudflare Worker con D1.
// Es la misma app que Brasero Burgers. Assets: la carpeta charlie-demo/. Binding D1: DB → base compartida "brasero",
// donde las tablas de CHARLIE llevan el prefijo de TABLE_PREFIX (charlie_), así no se pisan con las de Brasero ni se gasta otra base.
//
// Públicas:  GET  /api/catalog            productos activos + datos del negocio
//            GET  /api/img/:key           foto subida desde el panel (caché larga)
//            POST /api/visit              {page: tienda|panel, me}  registro anónimo de visitas (sin IP)
//            POST /api/order              {name,phone,mode,address,notes,items:[{id,variant,qty}]} → {id,total,whatsapp}
// Sesión:    POST /api/login              {password} → {token}
//            POST /api/logout
// Dueño:     GET  /api/admin/catalog      todos los productos (también ocultos)
//            PUT  /api/admin/product      {product}  crea o actualiza; image puede ser data:image/jpeg;base64
//            DELETE /api/admin/product/:id
//            PUT  /api/admin/settings     {settings}
//            POST /api/admin/password     {current,next}
//            GET  /api/admin/orders       {pending:[...], done:[...]}
//            GET  /api/admin/report/returning  (plan Pro) clientes que vuelven, últimos 30 días
//            PUT  /api/admin/order/:id    {status: pendiente|confirmado|entregado|cancelado, delivery?} o {paid: true|false} (cobrado: suma el sello)
// Club:      GET  /api/club/card/:token     tarjeta del cliente (pública, con su link)
//            GET  /api/admin/club           clientes y movimientos
//            POST /api/admin/club           {action: add|stamp|redeem|undo|delete, cid?, name?, phone?}
// El pedido acepta además {clubToken, useReward, ref} y responde {club:{...}}.

import { planOf, returningReport, salesReport } from './pro.js';
import { pushAll, getVapid, cleanSub } from './push.js';
import { createPayment, handleWebhook, getToken, setToken, validToken } from './mp.js';
import { prepareOrder, afterOrder, onOrderStatus, publicCard, adminClub, adminAction, cleanClub, ClubError } from './club.js';

const SESSION_DAYS = 180;
const MAX_ATTEMPTS = 8;           // intentos fallidos por IP cada 15 minutos
const MAX_IMAGE = 1_500_000;      // bytes
const ORDER_DAYS = 90;            // los pedidos se borran solos después de estos días (privacidad)
const MAX_VISITS = 60;            // visitas registradas por IP cada 15 minutos
const MAX_ORDERS = 12;            // pedidos por IP cada 15 minutos
const ALLOWED_ORIGINS = [/^https:\/\/charlie\.zenix\.com\.ar$/, /^https:\/\/josenunezapps\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

// Todas las consultas del Worker usan nombres de tabla sin prefijo; si hay TABLE_PREFIX se agrega acá, en un solo lugar.
const TABLES = ['products', 'settings', 'auth', 'sessions', 'images', 'attempts', 'orders', 'visits', 'club_customers', 'club_events', 'kv', 'push_subs'];
const TABLE_RE = new RegExp('\\b(FROM|INTO|UPDATE|JOIN)(\\s+)(' + TABLES.join('|') + ')\\b', 'gi');
export const prefixSql = (sql, p) => (p ? sql.replace(TABLE_RE, (m, k, sp, t) => k + sp + p + t) : sql);
function withPrefix(env) {
  const p = env.TABLE_PREFIX || '';
  if (!p || env.__prefixed) return env;
  const db = env.DB;
  return { ...env, __prefixed: true, DB: { prepare: sql => db.prepare(prefixSql(sql, p)), batch: l => db.batch(l), exec: sql => db.exec(prefixSql(sql, p)) } };
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const token = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/[+/=]/g, '').slice(0, n);
const now = () => Date.now();

function cors(req) {
  const o = req.headers.get('Origin') || '';
  if (!ALLOWED_ORIGINS.some(r => r.test(o))) return {};
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
const json = (req, data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req), ...extra } });

async function body(req, max = 100_000) {
  if (Number(req.headers.get('Content-Length') || 0) > max) fail(413, max > 1_000_000 ? 'La foto es demasiado grande.' : 'Los datos enviados son demasiado grandes.');
  let t; try { t = await req.text(); } catch { fail(400, 'Datos inválidos.'); }
  if (t.length > max) fail(413, max > 1_000_000 ? 'La foto es demasiado grande.' : 'Los datos enviados son demasiado grandes.');
  try { return JSON.parse(t); } catch { fail(400, 'Datos inválidos.'); }
}

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function requireOwner(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) fail(401, 'Iniciá sesión de nuevo.');
  const row = await env.DB.prepare('SELECT expires FROM sessions WHERE token = ?').bind(t).first();
  if (!row || row.expires < now()) fail(401, 'La sesión venció. Iniciá sesión de nuevo.');
  return t;
}

async function catalog(env, admin) {
  const [rows, s, tk] = await Promise.all([
    env.DB.prepare(`SELECT id, data, active FROM products ${admin ? '' : 'WHERE active = 1'} ORDER BY position, id`).all(),
    env.DB.prepare('SELECT data FROM settings WHERE id = 1').first(),
    env.DB.prepare("SELECT 1 AS x FROM kv WHERE k = 'mp_token'").first(),
  ]);
  const settings = s ? JSON.parse(s.data) : {}, plan = planOf(settings);
  const mpOn = plan === 'pro' && !!tk && settings.payMp !== false;
  // el token de Mercado Pago no sale nunca: solo se informa si el cobro online está disponible
  return { products: rows.results.map(r => ({ ...JSON.parse(r.data), id: r.id, active: !!r.active })), settings, openPanel: env.OPEN_PANEL === '1', plan, mpOnline: mpOn, transfer: !!transferOf(settings), ...(admin ? { mpConfigured: !!tk } : {}) };
}

// transferencia: el local la tiene prendida (por defecto sí) y cargó al menos alias o CBU/CVU
function transferOf(st) {
  const alias = String(st.mpAlias || '').trim(), cbu = String(st.payCbu || '').trim();
  return st.payTransfer !== false && (alias || cbu) ? { alias, cbu, holder: String(st.payHolder || '').trim() } : null;
}

function cleanProduct(p) {
  if (!p || typeof p !== 'object') fail(400, 'Producto inválido.');
  const id = str(p.id, 100) || crypto.randomUUID();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, 'Identificador inválido.');
  const name = str(p.name, 100); if (!name) fail(400, 'Escribí un nombre.');
  const category = str(p.category, 40) || 'Hamburguesas';
  const variants = (Array.isArray(p.variants) ? p.variants : []).slice(0, 10).map(v => ({ name: str(v?.name, 50), price: Math.round(Number(v?.price)) }));
  if (!variants.length || variants.some(v => !v.name || !Number.isSafeInteger(v.price) || v.price <= 0 || v.price > 100000000)) fail(400, 'Revisá los nombres y precios de las variantes.');
  return { id, name, category, description: str(p.description, 700), image: String(p.image || ''), active: p.active !== false, demo: !!p.demo, soldOut: !!p.soldOut, variants };
}

async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) {
    if (image === '' || /^img\/[a-z0-9_-]+\.webp(\?v=\d+)?$/.test(image) || /^\/api\/img\/[A-Za-z0-9_-]+$/.test(image) || /^https:\/\/[^\s"'<>]{1,500}$/.test(image)) return image;
    fail(400, 'Foto inválida.');
  }
  const bytes = unb64(m[2]);
  if (bytes.length > MAX_IMAGE) fail(413, 'La foto es demasiado grande.');
  const key = `${id}-${now().toString(36)}`;
  await env.DB.prepare('INSERT INTO images (key, type, data, created) VALUES (?, ?, ?, ?)').bind(key, m[1], bytes, now()).run();
  return `/api/img/${key}`;
}

async function oldImageKey(env, id) {
  const row = await env.DB.prepare('SELECT data FROM products WHERE id = ?').bind(id).first();
  const img = row ? JSON.parse(row.data).image || '' : '';
  return (/^\/api\/img\/([A-Za-z0-9_-]+)$/.exec(img) || [])[1] || null;
}

// corre una tarea después de responder (aviso push, etc.); en las pruebas, sin ctx, se espera directamente
async function later(ctx, p) { const q = Promise.resolve(p).catch(e => console.error(e)); if (ctx?.waitUntil) ctx.waitUntil(q); else await q; }
const trackToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => (b % 36).toString(36)).join('');
const money = n => '$' + Number(n).toLocaleString('es-AR');

async function api(req, env, url, ctx) {
  const path = url.pathname.replace(/^\/api\//, '');
  const m = req.method;

  if (m === 'GET' && path === 'catalog') return json(req, await catalog(env, false));

  if (m === 'GET' && path.startsWith('img/')) {
    const key = path.slice(4);
    if (!/^[A-Za-z0-9_-]{1,140}$/.test(key)) fail(404, 'No encontrada.');
    const row = await env.DB.prepare('SELECT type, data FROM images WHERE key = ?').bind(key).first();
    if (!row) fail(404, 'No encontrada.');
    return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', ...cors(req) } });
  }

  if (m === 'POST' && path === 'visit') {
    const v = await body(req, 5_000);
    const vip = 'v:' + (req.headers.get('CF-Connecting-IP') || 'local'), vsince = now() - 15 * 60 * 1000;
    if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(vip, vsince).first()).n >= MAX_VISITS) return json(req, { ok: true });
    const page = v.page === 'panel' ? 'panel' : 'tienda';
    const ua = req.headers.get('User-Agent') || '';
    const device = /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro';
    const browser = /Instagram/i.test(ua) ? 'Instagram' : /FBAN|FBAV/i.test(ua) ? 'Facebook' : /WhatsApp/i.test(ua) ? 'WhatsApp' : /Edg\//i.test(ua) ? 'Edge' : /SamsungBrowser/i.test(ua) ? 'Samsung' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Otro';
    const cf = req.cf || {};
    await env.DB.batch([
      env.DB.prepare('INSERT INTO visits (at, page, mine, city, region, country, device, browser) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(now(), page, v.me ? 1 : 0, str(cf.city, 60), str(cf.region, 60), str(cf.country, 4), device, browser),
      env.DB.prepare('DELETE FROM visits WHERE at < ?').bind(now() - ORDER_DAYS * 86400000),
      env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(vip, now()),
      env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(vsince),
    ]);
    return json(req, { ok: true });
  }

  if (m === 'POST' && path === 'order') {
    const ip = 'o:' + (req.headers.get('CF-Connecting-IP') || 'local');
    const since = now() - 15 * 60 * 1000;
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
    if (n >= MAX_ORDERS) fail(429, 'Hiciste muchos pedidos seguidos. Esperá unos minutos o escribí al local por WhatsApp.');
    const o = await body(req, 20_000);
    const name = str(o.name, 80), mode = o.mode === 'Retiro' ? 'Retiro' : 'Delivery', address = str(o.address, 150), notes = str(o.notes, 300);
    const phone = String(o.phone || '').replace(/\D/g, '').slice(0, 15);
    if (!name) fail(400, 'Escribí tu nombre.');
    if (phone.length < 8) fail(400, 'Escribí tu número de WhatsApp para que el local te confirme.');
    if (mode === 'Delivery' && !address) fail(400, 'Escribí la dirección de entrega.');
    const wanted = (Array.isArray(o.items) ? o.items : []).slice(0, 40);
    if (!wanted.length) fail(400, 'El pedido está vacío.');
    const { products } = await catalog(env, false);
    const items = wanted.map(w => {
      const p = products.find(p => p.id === w?.id), v = p?.variants.find(v => v.name === w?.variant);
      const qty = Math.round(Number(w?.qty));
      if (!p || !v) fail(409, 'Un producto de tu pedido cambió o ya no está disponible. Revisá el carrito.');
      if (p.soldOut) fail(409, `${p.name} se agotó. Sacalo del carrito para seguir.`);
      if (!(qty >= 1 && qty <= 50)) fail(400, 'Revisá las cantidades.');
      return { id: p.id, name: p.name, variant: v.name, price: v.price, qty, demo: !!p.demo };
    });
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    const delivery = mode === 'Delivery' && Number.isSafeInteger(st.deliveryFee) ? st.deliveryFee : null;   // null = a confirmar
    // club de clientes: identifica al cliente por teléfono y, si lo pide con su tarjeta, agrega el premio sin cargo
    const prep = await prepareOrder(env.DB, st, { phone, name, token: str(o.clubToken, 20), useReward: !!o.useReward, ref: str(o.ref, 20) });
    if (prep?.reward) {
      const ri = prep.club.rewardItem, p = ri && products.find(p => p.id === ri.id), v = p && (p.variants.find(v => v.name === ri.variant) || p.variants[0]);
      items.push(p && v ? { id: p.id, name: p.name, variant: v.name, price: 0, qty: 1, reward: true } : { id: 'club-premio', name: 'Premio del club', variant: prep.club.reward, price: 0, qty: 1, reward: true });
    }
    const total = items.reduce((a, x) => a + x.price * x.qty, 0) + (delivery || 0);
    // pago online con Mercado Pago (plan Pro): el envío tiene que tener precio fijo y el comercio, el cobro configurado
    const online = o.pay === 'mp';
    const tr = o.pay === 'transfer' ? transferOf(st) : null, transfer = !!tr;   // transferencia: se cobra a mano
    if (online && !(planOf(st) === 'pro' && await getToken(env.DB))) fail(400, 'El pago online no está disponible en este local.');
    if (online && mode === 'Delivery' && delivery === null) fail(400, 'Para pagar online el envío tiene que tener precio fijo. Elegí otra forma de pago.');
    if (online && total <= 0) fail(400, 'No hay nada para cobrar online.');
    const track = trackToken();
    const res = await env.DB.prepare('INSERT INTO orders (created, name, phone, mode, address, notes, items, total, delivery, club_cid, reward, track, pay) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(now(), name, phone, mode, mode === 'Delivery' ? address : '', notes, JSON.stringify(items), total, mode === 'Delivery' ? delivery : 0, prep?.customer.id || null, prep?.reward ? 1 : 0, track, online ? 'mp' : transfer ? 'transfer' : '').first();
    const club = await afterOrder(env.DB, prep, res.id);
    await env.DB.batch([env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since), env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000)]);
    let payUrl = '';
    if (online) {
      try { payUrl = await createPayment(env.DB, { origin: url.origin, order: res.id, items, delivery: delivery || 0, track }); }
      catch (e) { console.error(e.message); await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(res.id).run(); fail(502, 'No pudimos iniciar el pago online. Probá de nuevo o elegí otra forma de pago.'); }
    } else {
      // aviso al celular del comerciante (los pedidos con pago online avisan cuando se acredita el pago)
      await later(ctx, pushAll(env.DB, { title: `🍔 Nuevo pedido #${res.id}`, body: `${name} · ${money(total)} · ${mode}`, url: '/panel/#admin', tag: 'pedido-' + res.id }));
    }
    return json(req, { id: res.id, track, payUrl, transfer, alias: tr?.alias || '', cbu: tr?.cbu || '', holder: tr?.holder || '', total, delivery: mode === 'Delivery' ? delivery : 0, whatsapp: st.whatsappOrders !== false, club });
  }

  // seguimiento del pedido para el cliente: el link con su código secreto, sin datos personales
  if (m === 'GET' && path.startsWith('track/')) {
    const t = path.slice(6);
    if (!/^[a-z0-9]{12,24}$/.test(t)) fail(404, 'No encontramos ese pedido.');
    const o = await env.DB.prepare('SELECT id, created, status, mode, total, delivery, items, paid_at, pay, confirmed_at, done_at FROM orders WHERE track = ?').bind(t).first();
    if (!o) fail(404, 'No encontramos ese pedido. Puede que ya haya pasado mucho tiempo.');
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    return json(req, { id: o.id, created: o.created, status: o.status, mode: o.mode, total: o.total, delivery: o.delivery, paid: !!o.paid_at, online: o.pay === 'mp', transfer: o.pay === 'transfer', alias: o.pay === 'transfer' ? (st.mpAlias || '') : '', cbu: o.pay === 'transfer' ? (st.payCbu || '') : '', holder: o.pay === 'transfer' ? (st.payHolder || '') : '', confirmedAt: o.confirmed_at, doneAt: o.done_at,
      items: JSON.parse(o.items).map(i => ({ name: i.name, variant: i.variant, qty: i.qty, reward: !!i.reward })), phone: st.phone || '', address: st.address || '' });
  }

  if (m === 'POST' && path === 'mp/webhook') {
    const payload = await body(req, 20_000).catch(() => ({}));
    const r = await handleWebhook(env.DB, url, payload);
    return json(req, { ok: r.ok }, r.ok ? 200 : r.status);
  }

  if (m === 'GET' && path.startsWith('club/card/')) {
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    return json(req, { card: await publicCard(env.DB, st, path.slice('club/card/'.length)) });
  }

  if (m === 'POST' && path === 'login') {
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    const since = now() - 15 * 60 * 1000;
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
    if (n >= MAX_ATTEMPTS) fail(429, 'Demasiados intentos. Probá de nuevo en 15 minutos.');
    const { password } = await body(req, 5_000);
    const auth = await env.DB.prepare('SELECT salt, hash FROM auth WHERE id = 1').first();
    // OPEN_PANEL=1 (wrangler.jsonc): panel de la demo sin contraseña, solo temporal
    if (env.OPEN_PANEL !== '1' && (!auth || !same(await hashPassword(String(password || ''), unb64(auth.salt)), auth.hash))) {
      await env.DB.batch([env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since)]);
      fail(401, 'Contraseña incorrecta.');
    }
    const t = token();
    await env.DB.batch([env.DB.prepare('INSERT INTO sessions (token, expires) VALUES (?, ?)').bind(t, now() + SESSION_DAYS * 86400000), env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now())]);
    return json(req, { token: t });
  }

  if (m === 'POST' && path === 'logout') {
    const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(t).run();
    return json(req, { ok: true });
  }

  if (!path.startsWith('admin/')) fail(404, 'No encontrado.');
  const session = await requireOwner(req, env);

  if (m === 'GET' && path === 'admin/catalog') return json(req, await catalog(env, true));

  if (m === 'PUT' && path === 'admin/product') {
    const p = cleanProduct((await body(req, 2_500_000)).product);
    const old = await oldImageKey(env, p.id);
    p.image = await saveImage(env, p.id, p.image);
    const exists = await env.DB.prepare('SELECT position FROM products WHERE id = ?').bind(p.id).first();
    const position = exists ? exists.position : ((await env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM products').first()).p);
    const stmts = [env.DB.prepare('INSERT INTO products (id, data, active, position) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, active = excluded.active').bind(p.id, JSON.stringify(p), p.active ? 1 : 0, position)];
    if (old && p.image !== `/api/img/${old}`) stmts.push(env.DB.prepare('DELETE FROM images WHERE key = ?').bind(old));
    await env.DB.batch(stmts);
    return json(req, await catalog(env, true));
  }

  if (m === 'DELETE' && path.startsWith('admin/product/')) {
    const id = decodeURIComponent(path.slice('admin/product/'.length));
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, 'Identificador inválido.');
    const old = await oldImageKey(env, id);
    const stmts = [env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id)];
    if (old) stmts.push(env.DB.prepare('DELETE FROM images WHERE key = ?').bind(old));
    await env.DB.batch(stmts);
    return json(req, await catalog(env, true));
  }

  if (m === 'PUT' && path === 'admin/settings') {
    const s = (await body(req)).settings || {};
    const cur = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    const phone = str(s.phone, 15);
    if (!/^[0-9]{10,15}$/.test(phone)) fail(400, 'El WhatsApp tiene que tener entre 10 y 15 números.');
    const storeStatus = ['auto', 'open', 'closed'].includes(s.storeStatus) ? s.storeStatus : 'auto';
    if (s.mpToken !== undefined || s.mpTokenClear) {
      // token de Mercado Pago: solo plan Pro, y nunca con el panel abierto de la demo
      if (env.OPEN_PANEL === '1') fail(403, 'Con el panel abierto de la demo no se pueden guardar claves de cobro.');
      if (planOf(cur) !== 'pro') fail(403, 'El cobro online es del plan Pedidos Pro.');
      const t = String(s.mpToken || '').trim();
      if (s.mpTokenClear) await setToken(env.DB, '');
      else if (validToken(t)) await setToken(env.DB, t);
      else fail(400, 'Ese token de Mercado Pago no parece válido. Tiene que empezar con APP_USR- o TEST-.');
    }
    const tm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
    const schedule = Array.isArray(s.schedule) && s.schedule.length === 7
      ? s.schedule.map(d => ({ on: !!(d && d.on), from: tm(d && d.from, '20:00'), to: tm(d && d.to, '00:00') })) : cur.schedule;
    const next = { ...cur, phone, address: str(s.address, 150), hours: str(s.hours, 100), schedule, storeStatus, scheduleDefault: storeStatus === 'auto' && !!schedule, // sin horarios cargados no se muestra abierto/cerrado
      whatsappOrders: s.whatsappOrders !== false,
      mpAlias: str(s.mpAlias, 60).replace(/\s+/g, ''),
      payCbu: String(s.payCbu || '').replace(/\D/g, '').slice(0, 22),
      payHolder: str(s.payHolder, 80),
      payTransfer: s.payTransfer !== false,
      payMp: s.payMp !== false,
      deliveryFee: s.deliveryFee === null || s.deliveryFee === '' || s.deliveryFee === undefined ? null : (Number.isSafeInteger(Math.round(Number(s.deliveryFee))) && Number(s.deliveryFee) >= 0 && Number(s.deliveryFee) <= 1000000 ? Math.round(Number(s.deliveryFee)) : fail(400, 'Revisá el costo de envío.')),
      categories: [...new Set((Array.isArray(s.categories) ? s.categories : []).map(c => str(c, 40)).filter(Boolean))].slice(0, 15),
      club: s.club && typeof s.club === 'object' ? cleanClub(s.club, cur.club) : cur.club };
    await env.DB.prepare('INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').bind(JSON.stringify(next)).run();
    return json(req, await catalog(env, true));
  }

  // avisos push: el celular del comerciante se suscribe y recibe cada pedido nuevo aunque tenga el panel cerrado
  if (m === 'GET' && path === 'admin/push/key') return json(req, { key: (await getVapid(env.DB)).pub });
  if (m === 'POST' && path === 'admin/push/subscribe') {
    const sub = cleanSub((await body(req)).subscription); if (!sub) fail(400, 'Suscripción inválida.');
    await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, created) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth').bind(sub.endpoint, sub.p256dh, sub.auth, now()).run();
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/unsubscribe') {
    await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(str((await body(req)).endpoint, 700)).run();
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/test') {
    const r = await pushAll(env.DB, { title: '🔔 Avisos activados', body: 'Así vas a ver cada pedido nuevo, aunque tengas el panel cerrado.', url: '/panel/#admin', tag: 'prueba' });
    return json(req, r);
  }

  // producto agotado: se pausa con un toque y vuelve igual de fácil
  if (m === 'PUT' && path === 'admin/stock') {
    const { id, soldOut } = await body(req);
    const row = typeof id === 'string' && typeof soldOut === 'boolean' ? await env.DB.prepare('SELECT data FROM products WHERE id = ?').bind(id).first() : null;
    if (!row) fail(400, 'Datos inválidos.');
    await env.DB.prepare('UPDATE products SET data = ? WHERE id = ?').bind(JSON.stringify({ ...JSON.parse(row.data), soldOut }), id).run();
    return json(req, { ok: true });
  }

  if (m === 'GET' && path === 'admin/report/sales') {
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    if (planOf(st) !== 'pro') fail(403, 'Este informe es del plan Pedidos Pro.');
    return json(req, await salesReport(env.DB, now(), 30));
  }

  if (m === 'GET' && path === 'admin/report/returning') {
    // Plan Pro: ¿cuántos clientes vuelven a comprar? (últimos 30 días, solo pedidos cobrados y no cancelados)
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    if (planOf(st) !== 'pro') fail(403, 'Este informe es del plan Pedidos Pro.');
    return json(req, await returningReport(env.DB, now(), 30));
  }

  if (m === 'GET' && path === 'admin/orders') {
    await env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000).run();
    const row = r => ({ ...r, items: JSON.parse(r.items) });
    const [pending, done] = await Promise.all([
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('pendiente', 'confirmado') ORDER BY created").all(),
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('entregado', 'cancelado') ORDER BY done_at DESC LIMIT 60").all(),
    ]);
    // datos del club de cada cliente (sellos y link de su tarjeta) para el panel y el mensaje de confirmación
    const all = [...pending.results, ...done.results], ids = [...new Set(all.map(o => o.club_cid).filter(Boolean))];
    const cs = ids.length ? (await env.DB.prepare(`SELECT id, token, stamps FROM club_customers WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    const map = Object.fromEntries(cs.map(c => [c.id, c]));
    const row2 = r => ({ ...row(r), club: map[r.club_cid] ? { token: map[r.club_cid].token, stamps: map[r.club_cid].stamps } : null });
    return json(req, { pending: pending.results.map(row2), done: done.results.map(row2) });
  }

  if (m === 'PUT' && path.startsWith('admin/order/')) {
    const id = Number(path.slice('admin/order/'.length));
    const { status, delivery, paid } = await body(req);
    if (!Number.isSafeInteger(id) || (status === undefined ? typeof paid !== 'boolean' : !['pendiente', 'confirmado', 'entregado', 'cancelado'].includes(status))) fail(400, 'Datos inválidos.');
    const o = await env.DB.prepare('SELECT id, status, items, mode, delivery, club_cid, reward, paid_at FROM orders WHERE id = ?').bind(id).first();
    if (!o) fail(404, 'Pedido no encontrado.');
    if (status === undefined) {
      // marcar o deshacer el cobro: es lo que suma (o quita) el sello del club
      const at = paid ? (o.paid_at || now()) : null;
      await env.DB.prepare('UPDATE orders SET paid_at = ? WHERE id = ?').bind(at, id).run();
      const st0 = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
      await onOrderStatus(env.DB, st0, { ...o, paid_at: at }, o.status);
      return json(req, { ok: true });
    }
    if (status === 'confirmado') {
      let d = o.mode === 'Delivery' ? o.delivery : 0;
      if (o.mode === 'Delivery' && delivery !== undefined && delivery !== null && delivery !== '') {
        d = Math.round(Number(delivery)); if (!Number.isSafeInteger(d) || d < 0 || d > 1000000) fail(400, 'Revisá el costo de envío.');
      }
      const total = JSON.parse(o.items).reduce((a, x) => a + x.price * x.qty, 0) + (d || 0);
      await env.DB.prepare('UPDATE orders SET status = ?, delivery = ?, total = ?, confirmed_at = ?, done_at = NULL WHERE id = ?').bind(status, d, total, now(), id).run();
    } else {
      await env.DB.prepare('UPDATE orders SET status = ?, done_at = ? WHERE id = ?').bind(status, status === 'pendiente' ? null : now(), id).run();
    }
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    await onOrderStatus(env.DB, st, o, status);
    return json(req, { ok: true });
  }

  if (path === 'admin/club') {
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    if (m === 'GET') return json(req, await adminClub(env.DB, st));
    if (m === 'POST') return json(req, { customer: await adminAction(env.DB, st, await body(req)) });
  }

  if (m === 'POST' && path === 'admin/password') {
    if (env.OPEN_PANEL === '1') fail(403, 'Con el panel abierto no se puede cambiar la contraseña.');
    const { current, next } = await body(req, 5_000);
    const auth = await env.DB.prepare('SELECT salt, hash FROM auth WHERE id = 1').first();
    if (!same(await hashPassword(String(current || ''), unb64(auth.salt)), auth.hash)) fail(401, 'La contraseña actual no es correcta.');
    if (String(next || '').length < 8) fail(400, 'La nueva contraseña tiene que tener al menos 8 caracteres.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await env.DB.batch([
      env.DB.prepare('UPDATE auth SET salt = ?, hash = ? WHERE id = 1').bind(b64(salt), await hashPassword(String(next), salt)),
      env.DB.prepare('DELETE FROM sessions WHERE token <> ?').bind(session),
    ]);
    return json(req, { ok: true });
  }

  fail(404, 'No encontrado.');
}

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
// cabeceras de seguridad en todas las respuestas (el CSP solo en las páginas HTML)
function secure(res) {
  const r = new Response(res.body, res);
  r.headers.set('X-Content-Type-Options', 'nosniff');
  r.headers.set('X-Frame-Options', 'DENY');
  r.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  r.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  r.headers.set('Strict-Transport-Security', 'max-age=31536000');
  if ((r.headers.get('Content-Type') || '').includes('text/html')) r.headers.set('Content-Security-Policy', CSP);
  return r;
}

export default {
  async fetch(req, env0, ctx) { return secure(await handle(req, env0, ctx)); },
};

const handle = async (req, env0, ctx) => {
  {
    const env = withPrefix(env0);
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
      try { return await api(req, env, url, ctx); }
      catch (e) {
        if (e instanceof HttpError || e instanceof ClubError) return json(req, { error: e.message }, e.status);
        console.error(e);
        return json(req, { error: 'Error del servidor. Probá de nuevo.' }, 500);
      }
    }
    // /panel/: la misma app abierta en el panel, con su propio manifiesto para instalarla aparte de la tienda.
    if (url.pathname === '/panel') return Response.redirect(url.origin + '/panel/' + url.search + url.hash, 301);
    if (url.pathname === '/panel/' || url.pathname === '/panel/index.html') {
      const page = await env.ASSETS.fetch(new Request(url.origin + '/', { headers: req.headers }));
      let html = await page.text();
      html = html.replace('<head>', `<head><base href="/"><script>if(location.hash!=='#admin')history.replaceState(null,'',location.pathname+location.search+'#admin')</script>`)
        .replace('href="manifest.webmanifest"', 'href="/manifest-panel.webmanifest"')
        .replace('href="img/icon-180.png"', 'href="/img/icon-panel-180.png"')
        .replace('content="El Carrito de Charlie"', 'content="El Carrito de Charlie Panel"')
        .replace(/<title>[^<]*<\/title>/, '<title>El Carrito de Charlie Panel</title>');
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }
    return env.ASSETS.fetch(req);
  }
};

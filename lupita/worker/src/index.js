// Doña Lupita · tienda (la web de siempre) + API + panel en un solo Cloudflare Worker con D1.
// Assets: la carpeta lupita/. Binding D1: DB → base "lupita" (propia, aislada del resto).
//   GET  /api/track/:código  seguimiento del pedido para el cliente (sin datos personales)
//   GET  /api/top            los más pedidos (últimos 60 días) para la portada
// Responde bajo zenix.com.ar/dlupita/ (se quita el prefijo) y en workers.dev.
// Panel: /dlupita/admin/ (app.html abierta en #admin, copia del panel de Brasero).
// La dirección vieja zenix.com.ar/dl-vista-7q4m/... redirige a /dlupita/... (con sus ?de= y ?club=).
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
//            PUT  /api/admin/order/:id    {status: pendiente|confirmado|encamino|entregado|cancelado, delivery?} o {paid: true|false} (cobrado: suma el sello)
// Club:      GET  /api/club/card/:token     tarjeta del cliente (pública, con su link)
//            GET  /api/admin/club           clientes y movimientos
//            POST /api/admin/club           {action: add|stamp|redeem|undo|delete, cid?, name?, phone?}
// El pedido acepta además {clubToken, useReward, ref} y responde {club:{...}}.

import { normPhone, prepareOrder, afterOrder, onOrderStatus, publicCard, adminClub, adminAction, cleanClub, ClubError } from './club.js';

const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 8;           // intentos fallidos por IP cada 15 minutos
const MAX_IMAGE = 1_500_000;      // bytes
const ORDER_DAYS = 90;            // los pedidos se borran solos después de estos días (privacidad)
const MAX_ORDERS = 12;            // pedidos por IP cada 15 minutos
const PREFIX = '/dlupita', OLD_PREFIX = '/dl-vista-7q4m';
const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?zenix\.com\.ar$/, /^https:\/\/josenunezapps\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/[a-z0-9-]+\.workers\.dev$/];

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

async function body(req) {
  if (Number(req.headers.get('Content-Length') || 0) > 2_500_000) fail(413, 'La foto es demasiado grande.');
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
  const row = await env.DB.prepare('SELECT expires FROM sessions WHERE token = ?').bind(t).first();
  if (!row || row.expires < now()) fail(401, 'La sesión venció. Iniciá sesión de nuevo.');
  return t;
}

async function catalog(env, admin) {
  const [rows, s] = await Promise.all([
    env.DB.prepare(`SELECT id, data, active FROM products ${admin ? '' : 'WHERE active = 1'} ORDER BY position, id`).all(),
    env.DB.prepare('SELECT data FROM settings WHERE id = 1').first(),
  ]);
  const t = now();
  // en la web solo se ven las promos vigentes (las vencidas o programadas quedan en el panel)
  const products = rows.results.map(r => ({ ...JSON.parse(r.data), id: r.id, active: !!r.active })).filter(p => admin || !((p.until && p.until < t) || (p.from && p.from > t)));
  return { products, settings: s ? JSON.parse(s.data) : {}, openPanel: env.OPEN_PANEL === '1', now: t };
}

function cleanProduct(p) {
  if (!p || typeof p !== 'object') fail(400, 'Producto inválido.');
  const id = str(p.id, 100) || crypto.randomUUID();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, 'Identificador inválido.');
  const name = str(p.name, 100); if (!name) fail(400, 'Escribí un nombre.');
  const category = str(p.category, 40) || 'Pizzas';
  const variants = (Array.isArray(p.variants) ? p.variants : []).slice(0, 10).map(v => ({ name: str(v?.name, 50), price: Math.round(Number(v?.price)) }));
  if (!variants.length || variants.some(v => !v.name || !Number.isSafeInteger(v.price) || v.price <= 0 || v.price > 100000000)) fail(400, 'Revisá los nombres y precios de las variantes.');
  // vigencia (promos): desde / hasta en milisegundos; vacío = sin límite
  const ts = v => { const n = Math.round(Number(v)); return v !== null && v !== '' && v !== undefined && Number.isSafeInteger(n) && n > 0 ? n : null; };
  const from = ts(p.from), until = ts(p.until);
  if (from && until && until <= from) fail(400, 'La fecha de fin de la promo tiene que ser después de la de inicio.');
  return { id, name, category, description: str(p.description, 700), image: String(p.image || ''), active: p.active !== false, demo: !!p.demo, soldOut: !!p.soldOut, from, until, variants };
}

async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) {
    if (image === '' || /^(img|assets)\/[a-z0-9_\/-]+\.(webp|jpg|png)(\?v=\d+)?$/.test(image) || /^\/api\/img\/[A-Za-z0-9_-]+$/.test(image) || /^https:\/\/[^\s"'<>]{1,500}$/.test(image)) return image;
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

const trackToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => (b % 36).toString(36)).join('');

async function api(req, env, url) {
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
    const v = await body(req);
    const page = v.page === 'panel' ? 'panel' : 'tienda';
    const ua = req.headers.get('User-Agent') || '';
    const device = /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro';
    const browser = /Instagram/i.test(ua) ? 'Instagram' : /FBAN|FBAV/i.test(ua) ? 'Facebook' : /WhatsApp/i.test(ua) ? 'WhatsApp' : /Edg\//i.test(ua) ? 'Edge' : /SamsungBrowser/i.test(ua) ? 'Samsung' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Otro';
    const cf = req.cf || {};
    await env.DB.batch([
      env.DB.prepare('INSERT INTO visits (at, page, mine, city, region, country, device, browser, tag, path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(now(), page, v.me ? 1 : 0, str(cf.city, 60), str(cf.region, 60), str(cf.country, 4), device, browser, /^[a-z0-9-]{1,30}$/.test(String(v.tag || '')) ? v.tag : null, str(v.path, 80) || null),
      env.DB.prepare('DELETE FROM visits WHERE at < ?').bind(now() - ORDER_DAYS * 86400000),
    ]);
    return json(req, { ok: true });
  }

  // Registro privado de visitas para José: /api/visitas?k=<clave> (la clave está en la tabla meta, no en el código).
  if (m === 'GET' && path === 'visitas') {
    const k = url.searchParams.get('k') || '';
    const row = await env.DB.prepare("SELECT v FROM meta WHERE k = 'visitas_clave'").first();
    if (!row || !k || !same(k, row.v)) fail(404, 'No encontrado.');
    const rows = (await env.DB.prepare('SELECT * FROM visits ORDER BY at DESC LIMIT 300').all()).results;
    const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const fecha = t => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Ushuaia', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
    const quien = r => r.mine ? 'Vos' : r.tag ? r.tag.charAt(0).toUpperCase() + r.tag.slice(1) : 'Otra persona';
    const otros = rows.filter(r => !r.mine), tags = [...new Set(otros.map(r => r.tag).filter(Boolean))];
    const resumen = tags.map(t => { const l = otros.filter(r => r.tag === t); return `<li><b>${esc(quien(l[0]))}</b>: ${l.length} ${l.length === 1 ? 'página vista' : 'páginas vistas'} · última vez ${esc(fecha(l[0].at))}${l.some(r => r.page === 'panel') ? ' · <b>entró al panel</b>' : ''}</li>`; }).join('');
    const html = `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Visitas · Doña Lupita</title><style>body{margin:0;background:#17130f;color:#faf6ef;font:15px/1.5 system-ui,sans-serif;padding:18px}h1{font-size:22px;margin:0 0 4px}p.s{color:#bfae98;margin:0 0 16px}ul{padding-left:18px}.r{border-bottom:1px solid #ffffff18;padding:9px 0}.r b{color:#f0cf9c}.r small{display:block;color:#a99a88}.me{opacity:.45}</style></head><body><h1>Visitas a la demo</h1><p class="s">Web y panel de Doña Lupita · últimas 300 · se borran a los 90 días</p>${resumen ? `<ul>${resumen}</ul>` : '<p>Todavía no entró nadie con un link personalizado.</p>'}<p class="s">${otros.length} visitas de otras personas · ${rows.length - otros.length} tuyas</p>${rows.map(r => `<div class="r ${r.mine ? 'me' : ''}"><b>${esc(quien(r))}</b> · ${esc(fecha(r.at))} · ${r.page === 'panel' ? '🔐 Panel' : '🌐 ' + esc(r.path || 'Web')}<small>${esc([r.device, r.browser, r.city].filter(Boolean).join(' · '))}</small></div>`).join('')}</body></html>`;
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  }

  if (m === 'POST' && path === 'order') {
    const ip = 'o:' + (req.headers.get('CF-Connecting-IP') || 'local');
    const since = now() - 15 * 60 * 1000;
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
    if (n >= MAX_ORDERS) fail(429, 'Hiciste muchos pedidos seguidos. Esperá unos minutos o escribí al local por WhatsApp.');
    const o = await body(req);
    const name = str(o.name, 80), mode = o.mode === 'Retiro' ? 'Retiro' : 'Delivery', address = str(o.address, 150), notes = str(o.notes, 300);
    const phone = normPhone(o.phone).slice(0, 15);   // celular argentino a 10 dígitos (sin 0, 15 ni 54 9): así el WhatsApp del panel funciona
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
      if (p.soldOut) fail(409, `${p.name} se quedó sin stock. Sacalo del carrito para seguir.`);
      if (!(qty >= 1 && qty <= 50)) fail(400, 'Revisá las cantidades.');
      // pizza mitad y mitad: las dos mitades del mismo tamaño; se cobra la más cara
      if (w?.half && w.half !== p.id) {
        const h = products.find(x => x.id === w.half), hv = h?.variants.find(x => x.name === v.name);
        if (!h || !hv || p.category !== 'Pizzas' || h.category !== 'Pizzas') fail(409, 'La pizza mitad y mitad cambió. Revisá el carrito.');
        if (h.soldOut) fail(409, `${h.name} se quedó sin stock. Elegí otra mitad.`);
        const [a, b] = [p.name, h.name].sort((x, y) => x.localeCompare(y, 'es'));
        return { id: p.id, half: h.id, name: `½ ${a} + ½ ${b}`, variant: v.name, price: Math.max(v.price, hv.price), qty, demo: !!(p.demo || h.demo) };
      }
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
    const track = trackToken();
    const res = await env.DB.prepare('INSERT INTO orders (created, name, phone, mode, address, notes, items, total, delivery, club_cid, reward, track) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(now(), name, phone, mode, mode === 'Delivery' ? address : '', notes, JSON.stringify(items), total, mode === 'Delivery' ? delivery : 0, prep?.customer.id || null, prep?.reward ? 1 : 0, track).first();
    const club = await afterOrder(env.DB, prep, res.id);
    await env.DB.batch([env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since), env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000)]);
    return json(req, { id: res.id, track, total, delivery: mode === 'Delivery' ? delivery : 0, whatsapp: st.whatsappOrders !== false, club });
  }

  // seguimiento del pedido: el cliente solo ve el estado, los productos y el total (nada de datos personales)
  if (m === 'GET' && path.startsWith('track/')) {
    const t = path.slice(6);
    if (!/^[a-z0-9]{12,24}$/.test(t)) fail(404, 'No encontramos ese pedido.');
    const o = await env.DB.prepare('SELECT id, created, status, mode, total, delivery, items, paid_at, confirmed_at, done_at FROM orders WHERE track = ?').bind(t).first();
    if (!o) fail(404, 'No encontramos ese pedido. Puede que ya haya pasado mucho tiempo.');
    const st = JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
    return json(req, { id: o.id, created: o.created, status: o.status, mode: o.mode, total: o.total, delivery: o.delivery, paid: !!o.paid_at, confirmedAt: o.confirmed_at, doneAt: o.done_at, phone: st.phone || '',
      items: JSON.parse(o.items).map(i => ({ name: i.name, variant: i.variant, qty: i.qty, reward: !!i.reward })) });
  }

  // los más pedidos de los últimos 60 días (para la portada); si todavía no hay pedidos, la web usa sus favoritos
  if (m === 'GET' && path === 'top') {
    const rows = (await env.DB.prepare("SELECT items FROM orders WHERE status != 'cancelado' AND created > ?").bind(now() - 60 * 86400000).all()).results;
    const count = {};
    for (const r of rows) for (const i of JSON.parse(r.items)) if (!i.reward) { count[i.id] = (count[i.id] || 0) + i.qty; if (i.half) count[i.half] = (count[i.half] || 0) + i.qty; }
    const ids = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
    return json(req, { ids }, 200, { 'Cache-Control': 'public, max-age=300' });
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
    const { password } = await body(req);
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
    const p = cleanProduct((await body(req)).product);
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
    const next = { ...cur, phone, address: str(s.address, 150), hours: str(s.hours, 100), storeStatus, scheduleDefault: storeStatus === 'auto',
      whatsappOrders: s.whatsappOrders !== false,
      mpAlias: str(s.mpAlias, 60).replace(/\s+/g, ''),
      deliveryFee: s.deliveryFee === null || s.deliveryFee === '' || s.deliveryFee === undefined ? null : (Number.isSafeInteger(Math.round(Number(s.deliveryFee))) && Number(s.deliveryFee) >= 0 && Number(s.deliveryFee) <= 1000000 ? Math.round(Number(s.deliveryFee)) : fail(400, 'Revisá el costo de envío.')),
      categories: [...new Set((Array.isArray(s.categories) ? s.categories : []).map(c => str(c, 40)).filter(Boolean))].slice(0, 15),
      club: s.club && typeof s.club === 'object' ? cleanClub(s.club, cur.club) : cur.club };
    await env.DB.prepare('INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').bind(JSON.stringify(next)).run();
    return json(req, await catalog(env, true));
  }

  if (m === 'GET' && path === 'admin/orders') {
    await env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000).run();
    const row = r => ({ ...r, items: JSON.parse(r.items) });
    const [pending, done] = await Promise.all([
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('pendiente', 'confirmado', 'encamino') ORDER BY created").all(),
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('entregado', 'cancelado') ORDER BY done_at DESC LIMIT 500").all(),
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
    if (!Number.isSafeInteger(id) || (status === undefined ? typeof paid !== 'boolean' : !['pendiente', 'confirmado', 'encamino', 'entregado', 'cancelado'].includes(status))) fail(400, 'Datos inválidos.');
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
      await env.DB.prepare('UPDATE orders SET status = ?, done_at = ? WHERE id = ?').bind(status, ['pendiente', 'encamino'].includes(status) ? null : now(), id).run();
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
    const { current, next } = await body(req);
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // Dirección vieja → nueva, conservando la página y los parámetros (?de=nico, ?club=...).
    if (url.pathname === OLD_PREFIX || url.pathname.startsWith(OLD_PREFIX + '/')) {
      const rest = url.pathname.slice(OLD_PREFIX.length).replace(/^\/panel(\/|$)/, '/admin/') || '/';
      return Response.redirect(url.origin + PREFIX + rest + url.search + url.hash, 301);
    }
    // Bajo zenix.com.ar/dlupita/ se quita el prefijo y se atiende igual que en la raíz.
    let prefix = '', path = url.pathname;
    if (path === PREFIX) return Response.redirect(url.origin + PREFIX + '/' + url.search + url.hash, 301);
    if (path.startsWith(PREFIX + '/')) { prefix = PREFIX; path = path.slice(PREFIX.length) || '/'; url.pathname = path; }
    if (path.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
      try { return await api(req, env, url); }
      catch (e) {
        if (e instanceof HttpError || e instanceof ClubError) return json(req, { error: e.message }, e.status);
        console.error(e);
        return json(req, { error: 'Error del servidor. Probá de nuevo.' }, 500);
      }
    }
    const asset = (p, init) => env.ASSETS.fetch(new Request(url.origin + p + url.search, init || req));
    // /admin/: app.html (el panel de Brasero) abierta en #admin, con su propio manifiesto para instalarla como app.
    if (path === '/admin' || path === '/panel' || path === '/panel/') return Response.redirect(url.origin + prefix + '/admin/' + url.search + url.hash, 301);
    if (path === '/admin/' || path === '/admin/index.html') {
      const page = await asset('/app.html', { headers: req.headers });
      let html = await page.text();
      html = html.replace('<head>', `<head><base href="${prefix}/"><script>if(location.hash!=='#admin')history.replaceState(null,'',location.pathname+location.search+'#admin')</script>`)
        .replace('href="manifest.webmanifest"', `href="${prefix}/manifest-panel.webmanifest"`);
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }
    if (path === '/manifest-panel.webmanifest') {
      const r = await asset(path);
      const txt = (await r.text()).replace(/"\/(?!\/)/g, `"${prefix}/`);
      return new Response(txt, { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }
    // La app.html es solo el panel: a los clientes se los manda a la web.
    if (path === '/app.html') return Response.redirect(url.origin + prefix + '/admin/', 302);
    if (path.endsWith('/')) path += 'index.html';
    // direcciones sin .html (zenix.com.ar/dlupita/productos) → productos.html
    else if (!/\.[a-z0-9]+$/i.test(path)) path += '.html';
    let r = await asset(path);
    if (r.status === 404 && /\.html$/.test(path)) return Response.redirect(url.origin + prefix + '/' + url.search, 302);
    // páginas y scripts: siempre la última versión (las fotos sí se guardan en caché)
    if (/\.(html|js|css)$/.test(path) && r.ok) { const h = new Headers(r.headers); h.set('Cache-Control', path === '/index.html' ? 'no-store' : 'no-cache');   // portada sin caché de ida y vuelta (el video quedaba congelado)
 return new Response(r.body, { status: r.status, headers: h }); }
    return r;
  },
};

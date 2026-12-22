// Tadeo Minimarket · tienda + API + panel en un solo Cloudflare Worker con D1.
// Assets: la carpeta tadeo/ (la tienda y admin.js). Binding D1: DB → base "tadeo".
//
// Públicas:  GET  /api/catalog            productos activos + ajustes del negocio
//            GET  /api/img/:key           foto subida desde el panel (caché larga)
//            POST /api/order              {name,phone,mode,address,notes,items:[{id,qty}]} → {id,total,delivery,whatsapp,phone}
// Sesión:    POST /api/login              {password} → {token}
//            POST /api/logout
// Dueño:     GET  /api/admin/catalog      todos los productos (también pausados) + ajustes
//            PUT  /api/admin/product      {product}  crea o actualiza (image puede ser data:image/...;base64)
//            DELETE /api/admin/product/:id
//            PUT  /api/admin/settings     {settings} horario, estado, aviso, promociones, contacto, envío
//            GET  /api/admin/orders       {pending:[...], done:[...]}
//            PUT  /api/admin/order/:id    {status: pendiente|confirmado|entregado|cancelado, delivery?, eta?}
//            POST /api/admin/password     {current,next}
//            GET  /api/admin/push/key · POST /api/admin/push/subscribe|unsubscribe|test   avisos al celular

const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 8;           // intentos de login fallidos por IP cada 15 minutos
const MAX_ORDERS = 12;            // pedidos por IP cada 15 minutos
const MAX_IMAGE = 1_500_000;      // bytes
const ORDER_DAYS = 90;            // los pedidos se borran solos después de estos días (privacidad)
const ALLOWED_ORIGINS = [/^https:\/\/tadeo\.zenix\.com\.ar$/, /^https:\/\/josenunezapps\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/tadeo\.[a-z0-9-]+\.workers\.dev$/];
const CATEGORIES = ['Combos familiares', 'Pollo', 'Carne y hamburguesas', 'Milanesas', 'Fiestas', 'Kiosco y bebidas', 'Almacén'];
const BUILTIN_IMAGES = ['combo1', 'combo2', 'combo3', 'combo4', 'combo5', 'combo6', 'combo7', 'combo8', 'patamuslo', 'alitas', 'pechugas', 'carne', 'hambcarne', 'hambpollo', 'milpollo', 'milcarne', 'pandulce', 'bebidas', 'snacks', 'golosinas', 'hielo', 'almacen', 'promopan'];

import { PUSH_SCHEMA, publicKey, notifyAll, saveSub } from './push.js';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS images (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS attempts_ip ON attempts (ip, at)',
  "CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pendiente', name TEXT NOT NULL, phone TEXT NOT NULL, mode TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', items TEXT NOT NULL, total INTEGER NOT NULL, delivery INTEGER, eta TEXT NOT NULL DEFAULT '', confirmed_at INTEGER, done_at INTEGER)",
  'CREATE INDEX IF NOT EXISTS orders_status ON orders (status, created)',
  'CREATE TABLE IF NOT EXISTS sales (day TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS visits (at INTEGER NOT NULL, page TEXT NOT NULL, mine INTEGER NOT NULL DEFAULT 0, city TEXT, region TEXT, country TEXT, device TEXT, browser TEXT)',
  'CREATE INDEX IF NOT EXISTS visits_at ON visits (at)',
  'CREATE TABLE IF NOT EXISTS club (phone TEXT PRIMARY KEY, stamps INTEGER NOT NULL DEFAULT 0)',
  ...PUSH_SCHEMA,
];

// Datos iniciales (ejemplo). Se cargan una sola vez, cuando todavía no existen ajustes.
const SEED_SETTINGS = {
  phone: '5492901612689', address: 'Puerto Español 1746, Ushuaia, Tierra del Fuego, Argentina', instagram: '',
  hours: [[600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320]],   // 0=Dom … 6=Sáb · minutos desde 00:00 · cierre > 1440 = pasada la medianoche
  transfer: { alias: '', cbu: '', holder: '', bank: '' }, zones: [], freeShip: false, coupons: [], club: { enabled: false, goal: 8, reward: '' }, hoursConfirmed: false, status: 'auto', notice: '', offers: [{"title": "Promo fiestas: pan dulce + 2 kg de milanesas", "text": "Armá tu mesa de Navidad y Año Nuevo con pan dulce Delipan de 400 g y 2 kg de milanesas de pollo.", "price": 26500, "until": "2026-12-31", "image": "promopan"}, {"title": "Hamburguesas: 1 kg de carne + 1 kg de pollo", "text": "Llevá 2 kg de hamburguesas a precio promo.", "price": 22500, "until": "2026-12-31", "image": "hambcarne"}], deliveryFee: 0, delivery: true, whatsappOrders: true,
  banners: [{"title": "Combos familiares", "text": "Más compras, menos pagás."}, {"title": "Envíos sin cargo", "text": "De 18 a 20 hs. Todos los medios de pago."}],
};
const SEED_PRODUCTS = [
  ["P01", "Combo 1", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas y 2 kg de milanesas de pollo.", 40000, "combo1", 1],
  ["P02", "Combo 2", "Combos familiares", "2 kg de milanesas de pollo y 2 kg de milanesas de carne.", 50000, "combo2", 1],
  ["P03", "Combo 3", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas, 2 kg de milanesas de pollo y 1 kg de hamburguesas de pollo.", 55000, "combo3", 1],
  ["P04", "Combo 4", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas y 2 kg de pechugas.", 44000, "combo4", 1],
  ["P05", "Combo 5", "Combos familiares", "2 kg de pechugas y 2 kg de milanesas de pollo.", 45000, "combo5", 1],
  ["P06", "Combo 6", "Combos familiares", "1 kg de milanesas de pollo, 1 kg de milanesas de carne, 1 kg de hamburguesas de pollo y 1 kg de hamburguesas de carne.", 53000, "combo6", 1],
  ["P07", "Combo 7", "Combos familiares", "1 kg de milanesas de pollo y 1 kg de hamburguesas de carne.", 25000, "combo7", 1],
  ["P08", "Combo 8", "Combos familiares", "1 kg de milanesas de pollo y 1 kg de milanesas de carne.", 28000, "combo8", 1],
  ["P09", "Pata muslo (kg)", "Pollo", "Pata muslo fresca, por kilo.", 5800, "patamuslo", 0],
  ["P10", "Alitas (kg)", "Pollo", "Alitas frescas, por kilo.", 6500, "alitas", 0],
  ["P11", "Pechugas (kg)", "Pollo", "Pechugas frescas, por kilo.", 9800, "pechugas", 0],
  ["P12", "Carne fresca de novillo (kg)", "Carne y hamburguesas", "Consultá el corte disponible.", 14900, "carne", 0],
  ["P13", "Hamburguesas de carne (kg)", "Carne y hamburguesas", "Hamburguesas de carne, por kilo.", 13500, "hambcarne", 0],
  ["P14", "Hamburguesas de pollo (kg)", "Carne y hamburguesas", "Hamburguesas de pollo, por kilo.", 10500, "hambpollo", 0],
  ["P15", "Milanesas de pollo (kg)", "Milanesas", "Milanesas de pollo, por kilo.", 11500, "milpollo", 0],
  ["P16", "Milanesas de carne (kg)", "Milanesas", "Milanesas de carne, por kilo.", 16500, "milcarne", 0],
  ["P17", "Pan dulce con frutas 400 g", "Fiestas", "Pan dulce Delipan, para la mesa de fiestas.", 4900, "pandulce", 0],
  ["P18", "Gaseosa en lata", "Kiosco y bebidas", "Lata bien fría, variedad de marcas.", 1900, "bebidas", 0],
  ["P19", "Papas fritas", "Kiosco y bebidas", "Bolsa clásica para compartir.", 1800, "snacks", 0],
  ["P20", "Chocolate", "Kiosco y bebidas", "Variedad de presentaciones.", 2900, "golosinas", 0],
  ["P21", "Bolsa de hielo", "Kiosco y bebidas", "Bolsa de 3 kg.", 2500, "hielo", 0],
  ["P22", "Fideos 500 g", "Almacén", "Mostachol, para resolver la comida.", 1400, "almacen", 0],
].map(([id, name, category, description, price, image, featured]) => ({ id, name, category, description, price, image, featured: !!featured, active: true }));

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const token = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/[+/=]/g, '').slice(0, n);
const now = () => Date.now();
const dayOf = ts => new Date(ts - 3 * 3600000).toISOString().slice(0, 10);   // día en Ushuaia (UTC-3)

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

let ready = null;
function ensureReady(env) {
  // Crea las tablas y carga los datos de ejemplo una sola vez por instancia del Worker.
  return ready ??= (async () => {
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    for (const col of ["pay TEXT NOT NULL DEFAULT 'efectivo'", "discount INTEGER NOT NULL DEFAULT 0", "coupon TEXT NOT NULL DEFAULT ''", "token TEXT NOT NULL DEFAULT ''", "zone TEXT NOT NULL DEFAULT ''", "stamped INTEGER NOT NULL DEFAULT 0"]) {
      try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN ' + col).run(); } catch (e) { /* la columna ya existe */ }
    }
    // Libro de ventas: suma lo entregado por día y NO se borra con los pedidos viejos. Se arma una vez con lo ya entregado.
    if (!(await env.DB.prepare("SELECT 1 AS x FROM kv WHERE k = 'sales_bf'").first())) {
      await env.DB.batch([
        env.DB.prepare("INSERT OR REPLACE INTO sales (day, n, total) SELECT strftime('%Y-%m-%d', (done_at / 1000) - 10800, 'unixepoch'), COUNT(*), SUM(total) FROM orders WHERE status = 'entregado' AND done_at IS NOT NULL GROUP BY 1"),
        env.DB.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('sales_bf', '1')"),
      ]);
    }
    const has = await env.DB.prepare('SELECT 1 AS x FROM settings WHERE id = 1').first();
    if (!has) {
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO settings (id, data) VALUES (1, ?)').bind(JSON.stringify(SEED_SETTINGS)),
        ...SEED_PRODUCTS.map((p, i) => env.DB.prepare('INSERT OR IGNORE INTO products (id, data, active, position) VALUES (?, ?, 1, ?)').bind(p.id, JSON.stringify(p), i)),
      ]);
    }
  })().catch(e => { ready = null; throw e; });
}

// Descuenta (sign -1) o devuelve (sign +1) stock de los productos que lo controlan; al llegar a 0 queda “sin stock”.
async function stockStatements(env, items, sign) {
  const out = [];
  for (const it of items) {
    if (!it || String(it.id).startsWith('offer-')) continue;
    const row = await env.DB.prepare('SELECT data FROM products WHERE id = ?').bind(it.id).first();
    if (!row) continue;
    const d = JSON.parse(row.data);
    if (d.stock === null || d.stock === undefined) continue;
    const n = Math.max(0, d.stock + sign * it.qty);
    out.push(env.DB.prepare('UPDATE products SET data = ? WHERE id = ?').bind(JSON.stringify({ ...d, stock: n, soldOut: n <= 0 ? true : (sign > 0 && d.stock <= 0 ? false : d.soldOut) }), it.id));
  }
  return out;
}
const clubKey = phone => String(phone || '').replace(/\D/g, '').slice(-10);

async function requireOwner(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) fail(401, 'Iniciá sesión de nuevo.');
  const row = await env.DB.prepare('SELECT expires FROM sessions WHERE token = ?').bind(t).first();
  if (!row || row.expires < now()) fail(401, 'La sesión venció. Iniciá sesión de nuevo.');
  return t;
}

const getSettings = async env => ({ ...SEED_SETTINGS, ...JSON.parse((await env.DB.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}') });

async function catalog(env, admin) {
  const [rows, settings] = await Promise.all([
    env.DB.prepare(`SELECT id, data, active FROM products ${admin ? '' : 'WHERE active = 1'} ORDER BY position, id`).all(),
    getSettings(env),
  ]);
  if (!admin) { settings.coupons = []; }   // los códigos de cupón no se publican
  return { products: rows.results.map(r => ({ ...JSON.parse(r.data), id: r.id, active: !!r.active })), settings };
}

function cleanProduct(p) {
  if (!p || typeof p !== 'object') fail(400, 'Producto inválido.');
  const id = str(p.id, 100) || crypto.randomUUID();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, 'Identificador inválido.');
  const name = str(p.name, 80); if (!name) fail(400, 'Escribí un nombre.');
  const category = CATEGORIES.includes(p.category) ? p.category : fail(400, 'Elegí una categoría.');
  const price = Math.round(Number(p.price));
  if (!Number.isSafeInteger(price) || price <= 0 || price > 100000000) fail(400, 'Revisá el precio.');
  return { id, name, category, description: str(p.description, 300), price, image: String(p.image || 'combo1'), featured: !!p.featured, active: p.active !== false, soldOut: !!p.soldOut, stock: (p.stock === null || p.stock === undefined || p.stock === '') ? null : (Number.isSafeInteger(Math.round(Number(p.stock))) && Number(p.stock) >= 0 && Number(p.stock) <= 100000 ? Math.round(Number(p.stock)) : fail(400, 'Revisá la cantidad en stock.')) };
}

async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) {
    if (BUILTIN_IMAGES.includes(image) || /^\/api\/img\/[A-Za-z0-9_-]+$/.test(image)) return image;
    fail(400, 'Foto inválida.');
  }
  const bytes = unb64(m[2]);
  if (bytes.length > MAX_IMAGE) fail(413, 'La foto es demasiado grande.');
  const key = `${id}-${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await env.DB.prepare('INSERT INTO images (key, type, data, created) VALUES (?, ?, ?, ?)').bind(key, m[1], bytes, now()).run();
  return `/api/img/${key}`;
}

async function oldImageKey(env, id) {
  const row = await env.DB.prepare('SELECT data FROM products WHERE id = ?').bind(id).first();
  const img = row ? JSON.parse(row.data).image || '' : '';
  return (/^\/api\/img\/([A-Za-z0-9_-]+)$/.exec(img) || [])[1] || null;
}

function cleanSettings(s, cur) {
  s = s && typeof s === 'object' ? s : {};
  const phone = String(s.phone ?? cur.phone).replace(/\D/g, '');
  if (!/^[0-9]{10,15}$/.test(phone)) fail(400, 'El WhatsApp tiene que tener entre 10 y 15 números (con código de país, ej. 5492901618284).');
  const hours = s.hours === undefined ? cur.hours : s.hours;
  if (!Array.isArray(hours) || hours.length !== 7 || hours.some(h => h !== null && !(Array.isArray(h) && h.length === 2 && Number.isInteger(h[0]) && Number.isInteger(h[1]) && h[0] >= 0 && h[0] < 1440 && h[1] > h[0] && h[1] <= h[0] + 1440))) fail(400, 'Revisá el horario: cada día necesita una hora de apertura y una de cierre.');
  const status = ['auto', 'open', 'closed'].includes(s.status) ? s.status : (s.status === undefined ? cur.status : fail(400, 'Estado inválido.'));
  let deliveryFee = s.deliveryFee === undefined ? cur.deliveryFee : s.deliveryFee;
  if (deliveryFee === '' || deliveryFee === null) deliveryFee = null;
  else { deliveryFee = Math.round(Number(deliveryFee)); if (!Number.isSafeInteger(deliveryFee) || deliveryFee < 0 || deliveryFee > 1000000) fail(400, 'Revisá el costo de envío.'); }
  const banners = (s.banners === undefined ? cur.banners : s.banners);
  if (!Array.isArray(banners) || banners.length !== 2) fail(400, 'Promociones inválidas.');
  let offers = s.offers === undefined ? (cur.offers || []) : s.offers;
  if (!Array.isArray(offers) || offers.length > 6) fail(400, 'Podés cargar hasta 6 ofertas.');
  offers = offers.map(o => {
    const title = str(o?.title, 60); if (!title) fail(400, 'Cada oferta necesita un título.');
    const until = str(o?.until, 10);
    if (until && !(/^\d{4}-\d{2}-\d{2}$/.test(until) && !Number.isNaN(Date.parse(until)))) fail(400, 'Revisá la fecha de vencimiento de “' + title + '”.');
    let price = o?.price; if (price === '' || price === null || price === undefined) price = null;
    else { price = Math.round(Number(price)); if (!Number.isSafeInteger(price) || price <= 0 || price > 100000000) fail(400, 'Revisá el precio de “' + title + '”.'); }
    const image = str(o?.image, 160);
    if (image && !BUILTIN_IMAGES.includes(image) && !/^\/api\/img\/[A-Za-z0-9_-]{1,140}$/.test(image)) fail(400, 'Foto inválida en “' + title + '”.');
    return { title, text: str(o?.text, 140), price, until, image };
  });
  return {
    offers, phone, address: str(s.address ?? cur.address, 150), instagram: str(s.instagram ?? cur.instagram, 40).replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, ''),
    hours, hoursConfirmed: s.hoursConfirmed === undefined ? !!cur.hoursConfirmed : !!s.hoursConfirmed, status,
    notice: str(s.notice ?? cur.notice, 140), deliveryFee, delivery: s.delivery === undefined ? cur.delivery !== false : s.delivery !== false, whatsappOrders: s.whatsappOrders === undefined ? cur.whatsappOrders !== false : s.whatsappOrders !== false,
    transfer: (() => {
      const t = s.transfer && typeof s.transfer === 'object' ? s.transfer : (cur.transfer || {});
      const alias = str(t.alias, 40).replace(/\s/g, '').replace(/[^A-Za-z0-9._-]/g, ''), cbu = String(t.cbu ?? '').replace(/\D/g, '');
      if (cbu && cbu.length !== 22) fail(400, 'El CBU o CVU tiene que tener 22 números.');
      return { alias, cbu, holder: str(t.holder, 80), bank: str(t.bank, 60) };
    })(),
    freeShip: s.freeShip === undefined ? !!cur.freeShip : !!s.freeShip,
    zones: (s.zones === undefined ? (cur.zones || []) : (Array.isArray(s.zones) ? s.zones : [])).slice(0, 12).map(z => {
      const name = str(z?.name, 40); if (!name) return null;
      const f = z?.fee === '' || z?.fee === null || z?.fee === undefined ? null : Math.round(Number(z.fee));
      if (f !== null && (!Number.isSafeInteger(f) || f < 0 || f > 1000000)) fail(400, 'Revisá el costo de la zona “' + name + '”.');
      return { name, fee: f };
    }).filter(Boolean),
    coupons: (s.coupons === undefined ? (cur.coupons || []) : (Array.isArray(s.coupons) ? s.coupons : [])).slice(0, 10).map(c => {
      const code = str(c?.code, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (!code) return null;
      const percent = Math.round(Number(c?.percent));
      if (!(percent >= 1 && percent <= 90)) fail(400, 'El descuento del cupón ' + code + ' tiene que ser entre 1 y 90.');
      return { code, percent };
    }).filter(Boolean),
    club: (() => { const c = s.club && typeof s.club === 'object' ? s.club : (cur.club || {}); const goal = Math.round(Number(c.goal ?? 8)); return { enabled: !!c.enabled, goal: goal >= 2 && goal <= 30 ? goal : 8, reward: str(c.reward, 100) }; })(),
    banners: banners.map(b => ({ title: str(b?.title, 40), text: str(b?.text, 120) })),
  };
}


async function stats(env) {
  const t = now(), today = dayOf(t), from7 = dayOf(t - 6 * 86400000), month = today.slice(0, 7);
  const { results } = await env.DB.prepare('SELECT day, n, total FROM sales').all();
  const sum = f => results.filter(f).reduce((a, r) => ({ n: a.n + r.n, total: a.total + r.total }), { n: 0, total: 0 });
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = dayOf(t - i * 86400000), r = results.find(x => x.day === d); days.push({ day: d, n: r ? r.n : 0, total: r ? r.total : 0 }); }
  const tc = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM orders WHERE status = 'confirmado'").first();
  return { today: sum(r => r.day === today), week: sum(r => r.day >= from7), month: sum(r => r.day.startsWith(month)), all: sum(() => true), days, toCollect: { n: tc.n, total: tc.total } };
}

// Límite por IP para rutas públicas (anti abuso). Usa la tabla attempts con un prefijo por tipo de ruta.
async function limit(req, env, kind, max, windowMs = 15 * 60 * 1000) {
  const ip = kind + ':' + (req.headers.get('CF-Connecting-IP') || 'local');
  const since = now() - windowMs;
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n >= max) fail(429, 'Demasiados intentos seguidos. Probá de nuevo en unos minutos.');
  await env.DB.batch([env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since)]);
}

// Cabeceras de seguridad para todo lo que sale del Worker (tienda, panel y API).
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
function secure(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  return r;
}

async function api(req, env, url, ctx) {
  const path = url.pathname.replace(/^\/api\//, '');
  const m = req.method;
  await ensureReady(env);

  if (m === 'GET' && path === 'catalog') return json(req, await catalog(env, false));

  if (m === 'GET' && path === 'coupon') {
    await limit(req, env, 'c', 30);
    const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
    const c = ((await getSettings(env)).coupons || []).find(c => c.code === code);
    if (!c) fail(404, 'Ese cupón no existe o ya no está vigente.');
    return json(req, { code: c.code, percent: c.percent });
  }
  if (m === 'GET' && path.startsWith('order/')) {
    await limit(req, env, 't', 120);
    const id = Number(path.slice(6));
    const o = await env.DB.prepare('SELECT status, eta, mode, total, delivery, token, pay FROM orders WHERE id = ?').bind(id).first();
    if (!o || !o.token || o.token !== url.searchParams.get('t')) fail(404, 'No encontramos ese pedido.');
    return json(req, { status: o.status, eta: o.eta, mode: o.mode, total: o.total, delivery: o.delivery, pay: o.pay });
  }
  if (m === 'GET' && path === 'club') {
    await limit(req, env, 'k', 30);
    const c = (await getSettings(env)).club || {};
    if (!c.enabled) return json(req, { enabled: false });
    const k = clubKey(url.searchParams.get('phone'));
    if (k.length < 8) fail(400, 'Escribí tu número de WhatsApp.');
    const row = await env.DB.prepare('SELECT stamps FROM club WHERE phone = ?').bind(k).first();
    return json(req, { enabled: true, goal: c.goal, reward: c.reward, stamps: row ? row.stamps : 0 });
  }

  if (m === 'GET' && path.startsWith('img/')) {
    const key = path.slice(4);
    if (!/^[A-Za-z0-9_-]{1,140}$/.test(key)) fail(404, 'No encontrada.');
    const row = await env.DB.prepare('SELECT type, data FROM images WHERE key = ?').bind(key).first();
    if (!row) fail(404, 'No encontrada.');
    return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': row.type, 'Cache-Control': 'public, max-age=31536000, immutable', ...cors(req) } });
  }

  if (m === 'POST' && path === 'visit') {
    await limit(req, env, 'v', 60);          // registro anónimo de visitas (sin IP)
    const v = await body(req);
    const page = v.page === 'panel' ? 'panel' : 'tienda';
    const ua = req.headers.get('User-Agent') || '';
    const device = /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro';
    const browser = /Instagram/i.test(ua) ? 'Instagram' : /FBAN|FBAV/i.test(ua) ? 'Facebook' : /WhatsApp/i.test(ua) ? 'WhatsApp' : /Edg\//i.test(ua) ? 'Edge' : /SamsungBrowser/i.test(ua) ? 'Samsung' : /Chrome|CriOS/i.test(ua) ? 'Chrome' : /Firefox|FxiOS/i.test(ua) ? 'Firefox' : /Safari/i.test(ua) ? 'Safari' : 'Otro';
    const cf = req.cf || {};
    await env.DB.batch([
      env.DB.prepare('INSERT INTO visits (at, page, mine, city, region, country, device, browser) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(now(), page, v.me ? 1 : 0, str(cf.city, 60), str(cf.region, 60), str(cf.country, 4), device, browser),
      env.DB.prepare('DELETE FROM visits WHERE at < ?').bind(now() - ORDER_DAYS * 86400000),
    ]);
    return json(req, { ok: true });
  }

  if (m === 'POST' && path === 'order') {
    const ip = 'o:' + (req.headers.get('CF-Connecting-IP') || 'local');
    const since = now() - 15 * 60 * 1000;
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
    if (n >= MAX_ORDERS) fail(429, 'Hiciste muchos pedidos seguidos. Esperá unos minutos o escribí al local por WhatsApp.');
    const o = await body(req);
    const name = str(o.name, 80), mode = o.mode === 'envio' ? 'envio' : 'retiro', address = str(o.address, 150), notes = str(o.notes, 300);
    const phone = String(o.phone || '').replace(/\D/g, '').slice(0, 15);
    if (!name) fail(400, 'Escribí tu nombre.');
    if (phone.length < 8) fail(400, 'Escribí tu número de WhatsApp para que el local te confirme el pedido.');
    if (mode === 'envio' && !address) fail(400, 'Escribí la dirección de entrega.');
    const wanted = (Array.isArray(o.items) ? o.items : []).slice(0, 40);
    if (!wanted.length) fail(400, 'El pedido está vacío.');
    const { products } = await catalog(env, false);
    const settings = await getSettings(env);
    const items = wanted.map(w => {
      const om = /^offer-(\d{1,2})$/.exec(String(w?.id || ''));
      if (om) {   // oferta del cartel: se valida contra las ofertas vigentes
        const of = (settings.offers || [])[Number(om[1])], q = Math.round(Number(w?.qty));
        if (!of || (of.until && of.until < dayOf(now()))) fail(409, 'Una oferta de tu pedido ya no está vigente. Revisá el carrito.');
        if (!(q >= 1 && q <= 50)) fail(400, 'Revisá las cantidades.');
        return { id: 'offer-' + om[1], name: 'Oferta: ' + of.title, price: Number.isSafeInteger(of.price) ? of.price : null, qty: q };
      }
      const p = products.find(p => p.id === w?.id);
      const qty = Math.round(Number(w?.qty));
      if (!p) fail(409, 'Un producto de tu pedido cambió o ya no está disponible. Revisá el carrito.');
      if (p.soldOut) fail(409, `“${p.name}” está sin stock por ahora. Sacalo del carrito para continuar.`);
      if (!(qty >= 1 && qty <= 50)) fail(400, 'Revisá las cantidades.');
      if (p.stock != null && qty > p.stock) fail(409, p.stock > 0 ? `Quedan solo ${p.stock} de “${p.name}”. Bajá la cantidad.` : `“${p.name}” está sin stock por ahora. Sacalo del carrito para continuar.`);
      return { id: p.id, name: p.name, price: p.price, qty };
    });
    if (mode === 'envio' && settings.delivery === false) fail(400, 'Este local no hace envíos. Elegí retiro en el local.');
    const tr = settings.transfer || {}, pay = o.pay === 'transferencia' && (tr.alias || tr.cbu) ? 'transferencia' : 'efectivo';
    const zones = settings.freeShip ? [] : (settings.zones || []);
    let zone = '', delivery;
    if (mode === 'envio' && zones.length) {
      const z = zones.find(z => z.name === str(o.zone, 40)); if (!z) fail(400, 'Elegí tu zona de entrega.');
      zone = z.name; delivery = Number.isSafeInteger(z.fee) ? z.fee : null;   // null = a confirmar
    } else delivery = mode === 'envio' ? (settings.freeShip ? 0 : Number.isSafeInteger(settings.deliveryFee) ? settings.deliveryFee : null) : 0;
    const sub = items.reduce((a, x) => a + x.price * x.qty, 0);
    let coupon = '', discount = 0;
    const code = String(o.coupon || '').trim().toUpperCase();
    if (code) { const c = (settings.coupons || []).find(c => c.code === code); if (!c) fail(400, 'El cupón no es válido.'); coupon = c.code; discount = Math.floor(sub * c.percent / 100); }
    const total = sub - discount + (delivery || 0);
    const token = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
    const res = await env.DB.prepare('INSERT INTO orders (created, name, phone, mode, address, notes, items, total, delivery, pay, discount, coupon, token, zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(now(), name, phone, mode, mode === 'envio' ? address : '', notes, JSON.stringify(items), total, delivery, pay, discount, coupon, token, zone).first();
    const sts = await stockStatements(env, items, -1);
    if (sts.length) await env.DB.batch(sts);
    await env.DB.batch([env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now()), env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(since), env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000)]);
    const aviso = notifyAll(env, { title: `Nuevo pedido #${res.id}`, body: `${name} · ${mode === 'envio' ? 'Envío' : 'Retiro'} · ${pay === 'transferencia' ? 'Transferencia' : 'Efectivo'} · $${total.toLocaleString('es-AR')}${delivery === null ? ' + envío' : ''}`, url: './#admin', tag: 'pedido-' + res.id }).catch(e => console.error('push', e));
    ctx?.waitUntil?.(aviso);
    return json(req, { id: res.id, token, discount, coupon, zone, total, delivery, pay, whatsapp: settings.whatsappOrders !== false, phone: settings.phone });
  }

  if (m === 'POST' && path === 'login') {
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    const since = now() - 15 * 60 * 1000;
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, since).first();
    if (n >= MAX_ATTEMPTS) fail(429, 'Demasiados intentos. Probá de nuevo en 15 minutos.');
    const { password } = await body(req);
    const auth = await env.DB.prepare('SELECT salt, hash FROM auth WHERE id = 1').first();
    if (!auth || !same(await hashPassword(String(password || ''), unb64(auth.salt)), auth.hash)) {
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
    const cur = await getSettings(env);
    const raw = (await body(req)).settings;
    if (raw && Array.isArray(raw.offers) && raw.offers.length <= 6) {
      raw.offers = await Promise.all(raw.offers.map(async o => (o && typeof o.image === 'string' && o.image.startsWith('data:') ? { ...o, image: await saveImage(env, 'offer', o.image) } : o)));
    }
    const next = cleanSettings(raw, cur);
    await env.DB.prepare('INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').bind(JSON.stringify(next)).run();
    const keep = new Set(next.offers.map(o => o.image));     // borra las fotos de ofertas que ya no se usan
    const gone = (cur.offers || []).map(o => (/^\/api\/img\/([A-Za-z0-9_-]+)$/.exec(o.image || '') || [])[1] && o.image).filter(i => i && !keep.has(i));
    if (gone.length) await env.DB.batch(gone.map(i => env.DB.prepare('DELETE FROM images WHERE key = ?').bind(i.slice('/api/img/'.length))));
    return json(req, await catalog(env, true));
  }

  if (m === 'GET' && path === 'admin/club') {
    const k = clubKey(url.searchParams.get('phone'));
    if (k.length < 8) fail(400, 'Escribí el WhatsApp del cliente.');
    const row = await env.DB.prepare('SELECT stamps FROM club WHERE phone = ?').bind(k).first();
    return json(req, { stamps: row ? row.stamps : 0, goal: ((await getSettings(env)).club || {}).goal || 8 });
  }
  if (m === 'POST' && path === 'admin/club/redeem') {
    const k = clubKey((await body(req)).phone);
    const goal = ((await getSettings(env)).club || {}).goal || 8;
    const row = await env.DB.prepare('SELECT stamps FROM club WHERE phone = ?').bind(k).first();
    if (!row || row.stamps < goal) fail(409, 'Todavía no completó la tarjeta.');
    await env.DB.prepare('UPDATE club SET stamps = stamps - ? WHERE phone = ?').bind(goal, k).run();
    return json(req, { stamps: row.stamps - goal, goal });
  }

  if (m === 'GET' && path === 'admin/orders') {
    await env.DB.prepare('DELETE FROM orders WHERE created < ?').bind(now() - ORDER_DAYS * 86400000).run();
    const row = r => ({ ...r, items: JSON.parse(r.items) });
    const [pending, done] = await Promise.all([
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('pendiente', 'confirmado') ORDER BY created").all(),
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('entregado', 'cancelado') ORDER BY done_at DESC LIMIT 150").all(),
    ]);
    return json(req, { pending: pending.results.map(row), done: done.results.map(row), stats: await stats(env) });
  }

  if (m === 'PUT' && path.startsWith('admin/order/')) {
    const id = Number(path.slice('admin/order/'.length));
    const { status, delivery, eta } = await body(req);
    if (!Number.isSafeInteger(id) || !['pendiente', 'confirmado', 'entregado', 'cancelado'].includes(status)) fail(400, 'Datos inválidos.');
    const o = await env.DB.prepare('SELECT items, mode, delivery, status, total, done_at, discount, phone, stamped FROM orders WHERE id = ?').bind(id).first();
    if (!o) fail(404, 'Pedido no encontrado.');
    const ledger = [];     // libro de ventas: lo entregado suma; si se revierte, resta
    if (o.status === 'entregado' && status !== 'entregado' && o.done_at) ledger.push(env.DB.prepare('UPDATE sales SET n = n - 1, total = total - ? WHERE day = ?').bind(o.total, dayOf(o.done_at)));
    if (status === 'entregado' && o.status !== 'entregado') ledger.push(env.DB.prepare('INSERT INTO sales (day, n, total) VALUES (?, 1, ?) ON CONFLICT(day) DO UPDATE SET n = n + 1, total = total + excluded.total').bind(dayOf(now()), o.total));
    const its = JSON.parse(o.items);
    if (status === 'cancelado' && o.status !== 'cancelado') ledger.push(...await stockStatements(env, its, +1));
    if (o.status === 'cancelado' && status !== 'cancelado') ledger.push(...await stockStatements(env, its, -1));
    const club = (await getSettings(env)).club || {};
    if (status === 'entregado' && o.status !== 'entregado' && !o.stamped && club.enabled && clubKey(o.phone).length >= 8) {
      ledger.push(env.DB.prepare('INSERT INTO club (phone, stamps) VALUES (?, 1) ON CONFLICT(phone) DO UPDATE SET stamps = stamps + 1').bind(clubKey(o.phone)), env.DB.prepare('UPDATE orders SET stamped = 1 WHERE id = ?').bind(id));
    }
    if (o.status === 'entregado' && status !== 'entregado' && o.stamped) {
      ledger.push(env.DB.prepare('UPDATE club SET stamps = MAX(stamps - 1, 0) WHERE phone = ?').bind(clubKey(o.phone)), env.DB.prepare('UPDATE orders SET stamped = 0 WHERE id = ?').bind(id));
    }
    if (status === 'confirmado') {
      let d = o.mode === 'envio' ? o.delivery : 0;
      if (o.mode === 'envio' && delivery !== undefined && delivery !== null && delivery !== '') {
        d = Math.round(Number(delivery)); if (!Number.isSafeInteger(d) || d < 0 || d > 1000000) fail(400, 'Revisá el costo de envío.');
      }
      const total = its.reduce((a, x) => a + x.price * x.qty, 0) - (o.discount || 0) + (d || 0);
      await env.DB.batch([...ledger, env.DB.prepare('UPDATE orders SET status = ?, delivery = ?, total = ?, eta = ?, confirmed_at = ?, done_at = NULL WHERE id = ?').bind(status, d, total, str(eta, 60), now(), id)]);
    } else {
      await env.DB.batch([...ledger, env.DB.prepare('UPDATE orders SET status = ?, done_at = ? WHERE id = ?').bind(status, status === 'pendiente' ? null : now(), id)]);
    }
    return json(req, { ok: true });
  }

  if (m === 'GET' && path === 'admin/push/key') return json(req, { key: await publicKey(env) });
  if (m === 'POST' && path === 'admin/push/subscribe') {
    if (!(await saveSub(env, (await body(req)).subscription))) fail(400, 'Suscripción inválida.');
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/unsubscribe') {
    await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(str((await body(req)).endpoint, 600)).run();
    return json(req, { ok: true });
  }
  if (m === 'POST' && path === 'admin/push/test') {
    const sent = await notifyAll(env, { title: 'Tadeo Minimarket', body: 'Las notificaciones funcionan. ¡Te avisaremos de cada pedido!', url: './#admin', tag: 'prueba' });
    return json(req, { sent });
  }

  if (m === 'POST' && path === 'admin/password') {
    const { current, next } = await body(req);
    const auth = await env.DB.prepare('SELECT salt, hash FROM auth WHERE id = 1').first();
    if (!auth || !same(await hashPassword(String(current || ''), unb64(auth.salt)), auth.hash)) fail(401, 'La contraseña actual no es correcta.');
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
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
      try { return secure(await api(req, env, url, ctx)); }
      catch (e) {
        if (e instanceof HttpError) return secure(json(req, { error: e.message }, e.status));
        console.error(e);
        return secure(json(req, { error: 'Error del servidor. Probá de nuevo.' }, 500));
      }
    }
    return secure(await env.ASSETS.fetch(req));
  },
};

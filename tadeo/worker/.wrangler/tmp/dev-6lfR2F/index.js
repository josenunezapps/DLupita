var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/push.js
var enc = new TextEncoder();
var b64u = /* @__PURE__ */ __name((buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), "b64u");
var unb64u = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - String(s).length % 4) % 4)), (c) => c.charCodeAt(0)), "unb64u");
var cat = /* @__PURE__ */ __name((...a) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) {
    o.set(x, i);
    i += x.length;
  }
  return o;
}, "cat");
var SUBJECT = "https://tadeo.zenix.com.ar";
var PUSH_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER NOT NULL)"
];
var vapidCache = null;
async function vapid(env) {
  if (vapidCache) return vapidCache;
  let row = await env.DB.prepare("SELECT v FROM kv WHERE k = 'vapid'").first();
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const v = JSON.stringify({ priv: await crypto.subtle.exportKey("jwk", kp.privateKey), pub: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)) });
    await env.DB.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('vapid', ?)").bind(v).run();
    row = await env.DB.prepare("SELECT v FROM kv WHERE k = 'vapid'").first();
  }
  const { priv, pub } = JSON.parse(row.v);
  return vapidCache = { pub, key: await crypto.subtle.importKey("jwk", priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]) };
}
__name(vapid, "vapid");
async function publicKey(env) {
  return (await vapid(env)).pub;
}
__name(publicKey, "publicKey");
async function authHeader(env, endpoint) {
  const { pub, key } = await vapid(env);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1e3) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + claims));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${pub}`;
}
__name(authHeader, "authHeader");
async function encrypt(sub, text) {
  const ua = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  if (ua.length !== 65 || authSecret.length !== 16) throw new Error("suscripci\xF3n inv\xE1lida");
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256);
  const hkdf = /* @__PURE__ */ __name(async (ikm2, salt2, info, bits) => crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt2, info }, await crypto.subtle.importKey("raw", ikm2, "HKDF", false, ["deriveBits"]), bits), "hkdf");
  const ikm = new Uint8Array(await hkdf(secret, authSecret, cat(enc.encode("WebPush: info\0"), ua, asPub), 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(ikm, salt, enc.encode("Content-Encoding: nonce\0"), 96);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, data);
}
__name(encrypt, "encrypt");
async function notifyAll(env, payload) {
  const { results } = await env.DB.prepare("SELECT endpoint, p256dh, auth FROM push_subs").all();
  if (!results.length) return 0;
  const text = JSON.stringify(payload);
  const log = [];
  const res = await Promise.allSettled(results.map(async (s) => {
    const host = new URL(s.endpoint).host;
    try {
      const r = await fetch(s.endpoint, {
        method: "POST",
        body: await encrypt(s, text),
        headers: { Authorization: await authHeader(env, s.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high" }
      });
      if (r.status === 404 || r.status === 410) await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(s.endpoint).run();
      const detail = r.ok ? "" : (await r.text().catch(() => "")).slice(0, 160);
      log.push({ host, id: s.endpoint.slice(-8), status: r.status, detail });
      if (!r.ok) throw new Error("push " + r.status);
    } catch (e) {
      if (!log.find((x) => x.id === s.endpoint.slice(-8))) log.push({ host, id: s.endpoint.slice(-8), status: 0, detail: String(e && e.message || e).slice(0, 160) });
      throw e;
    }
  }));
  try {
    await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('lastpush', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify({ at: (/* @__PURE__ */ new Date()).toISOString(), tag: payload.tag, log })).run();
  } catch (e) {
  }
  return res.filter((x) => x.status === "fulfilled").length;
}
__name(notifyAll, "notifyAll");
async function saveSub(env, sub) {
  const ep = String(sub?.endpoint || ""), k = sub?.keys || {};
  let u;
  try {
    u = new URL(ep);
  } catch {
    u = null;
  }
  if (!u || u.protocol !== "https:" || ep.length > 600) return false;
  try {
    if (unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length !== 16) return false;
  } catch {
    return false;
  }
  await env.DB.prepare("INSERT INTO push_subs (endpoint, p256dh, auth, created) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth").bind(ep, k.p256dh, k.auth, Date.now()).run();
  await env.DB.prepare("DELETE FROM push_subs WHERE endpoint NOT IN (SELECT endpoint FROM push_subs ORDER BY created DESC LIMIT 10)").run();
  return true;
}
__name(saveSub, "saveSub");

// src/index.js
var SESSION_DAYS = 30;
var MAX_ATTEMPTS = 8;
var MAX_ORDERS = 12;
var MAX_IMAGE = 15e5;
var ORDER_DAYS = 90;
var ALLOWED_ORIGINS = [/^https:\/\/tadeo\.zenix\.com\.ar$/, /^https:\/\/josenunezapps\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/[a-z0-9-]+\.workers\.dev$/];
var CATEGORIES = ["Combos familiares", "Pollo", "Carne y hamburguesas", "Milanesas", "Fiestas", "Kiosco y bebidas", "Almac\xE9n"];
var BUILTIN_IMAGES = ["combo1", "combo2", "combo3", "combo4", "combo5", "combo6", "combo7", "combo8", "patamuslo", "alitas", "pechugas", "carne", "hambcarne", "hambpollo", "milpollo", "milcarne", "pandulce", "bebidas", "snacks", "golosinas", "hielo", "almacen", "promopan"];
var SCHEMA = [
  "CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS images (key TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS attempts_ip ON attempts (ip, at)",
  "CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pendiente', name TEXT NOT NULL, phone TEXT NOT NULL, mode TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', items TEXT NOT NULL, total INTEGER NOT NULL, delivery INTEGER, eta TEXT NOT NULL DEFAULT '', confirmed_at INTEGER, done_at INTEGER)",
  "CREATE INDEX IF NOT EXISTS orders_status ON orders (status, created)",
  "CREATE TABLE IF NOT EXISTS sales (day TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS visits (at INTEGER NOT NULL, page TEXT NOT NULL, mine INTEGER NOT NULL DEFAULT 0, city TEXT, region TEXT, country TEXT, device TEXT, browser TEXT)",
  "CREATE INDEX IF NOT EXISTS visits_at ON visits (at)",
  "CREATE TABLE IF NOT EXISTS club (phone TEXT PRIMARY KEY, stamps INTEGER NOT NULL DEFAULT 0)",
  ...PUSH_SCHEMA
];
var SEED_SETTINGS = {
  phone: "5492901612689",
  address: "Puerto Espa\xF1ol 1746, Ushuaia, Tierra del Fuego, Argentina",
  instagram: "",
  hours: [[600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320], [600, 1320]],
  // 0=Dom … 6=Sáb · minutos desde 00:00 · cierre > 1440 = pasada la medianoche
  transfer: { alias: "", cbu: "", holder: "", bank: "" },
  zones: [],
  freeShip: false,
  coupons: [],
  club: { enabled: false, goal: 8, reward: "" },
  hoursConfirmed: false,
  status: "auto",
  notice: "",
  offers: [{ "title": "Promo fiestas: pan dulce + 2 kg de milanesas", "text": "Arm\xE1 tu mesa de Navidad y A\xF1o Nuevo con pan dulce Delipan de 400 g y 2 kg de milanesas de pollo.", "price": 26500, "until": "2026-12-31", "image": "promopan" }, { "title": "Hamburguesas: 1 kg de carne + 1 kg de pollo", "text": "Llev\xE1 2 kg de hamburguesas a precio promo.", "price": 22500, "until": "2026-12-31", "image": "hambcarne" }],
  deliveryFee: 0,
  delivery: true,
  whatsappOrders: true,
  banners: [{ "title": "Combos familiares", "text": "M\xE1s compras, menos pag\xE1s." }, { "title": "Env\xEDos sin cargo", "text": "De 18 a 20 hs. Todos los medios de pago." }]
};
var SEED_PRODUCTS = [
  ["P01", "Combo 1", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas y 2 kg de milanesas de pollo.", 4e4, "combo1", 1],
  ["P02", "Combo 2", "Combos familiares", "2 kg de milanesas de pollo y 2 kg de milanesas de carne.", 5e4, "combo2", 1],
  ["P03", "Combo 3", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas, 2 kg de milanesas de pollo y 1 kg de hamburguesas de pollo.", 55e3, "combo3", 1],
  ["P04", "Combo 4", "Combos familiares", "2 kg de pata muslo, 2 kg de alitas y 2 kg de pechugas.", 44e3, "combo4", 1],
  ["P05", "Combo 5", "Combos familiares", "2 kg de pechugas y 2 kg de milanesas de pollo.", 45e3, "combo5", 1],
  ["P06", "Combo 6", "Combos familiares", "1 kg de milanesas de pollo, 1 kg de milanesas de carne, 1 kg de hamburguesas de pollo y 1 kg de hamburguesas de carne.", 53e3, "combo6", 1],
  ["P07", "Combo 7", "Combos familiares", "1 kg de milanesas de pollo y 1 kg de hamburguesas de carne.", 25e3, "combo7", 1],
  ["P08", "Combo 8", "Combos familiares", "1 kg de milanesas de pollo y 1 kg de milanesas de carne.", 28e3, "combo8", 1],
  ["P09", "Pata muslo (kg)", "Pollo", "Pata muslo fresca, por kilo.", 5800, "patamuslo", 0],
  ["P10", "Alitas (kg)", "Pollo", "Alitas frescas, por kilo.", 6500, "alitas", 0],
  ["P11", "Pechugas (kg)", "Pollo", "Pechugas frescas, por kilo.", 9800, "pechugas", 0],
  ["P12", "Carne fresca de novillo (kg)", "Carne y hamburguesas", "Consult\xE1 el corte disponible.", 14900, "carne", 0],
  ["P13", "Hamburguesas de carne (kg)", "Carne y hamburguesas", "Hamburguesas de carne, por kilo.", 13500, "hambcarne", 0],
  ["P14", "Hamburguesas de pollo (kg)", "Carne y hamburguesas", "Hamburguesas de pollo, por kilo.", 10500, "hambpollo", 0],
  ["P15", "Milanesas de pollo (kg)", "Milanesas", "Milanesas de pollo, por kilo.", 11500, "milpollo", 0],
  ["P16", "Milanesas de carne (kg)", "Milanesas", "Milanesas de carne, por kilo.", 16500, "milcarne", 0],
  ["P17", "Pan dulce con frutas 400 g", "Fiestas", "Pan dulce Delipan, para la mesa de fiestas.", 4900, "pandulce", 0],
  ["P18", "Gaseosa en lata", "Kiosco y bebidas", "Lata bien fr\xEDa, variedad de marcas.", 1900, "bebidas", 0],
  ["P19", "Papas fritas", "Kiosco y bebidas", "Bolsa cl\xE1sica para compartir.", 1800, "snacks", 0],
  ["P20", "Chocolate", "Kiosco y bebidas", "Variedad de presentaciones.", 2900, "golosinas", 0],
  ["P21", "Bolsa de hielo", "Kiosco y bebidas", "Bolsa de 3 kg.", 2500, "hielo", 0],
  ["P22", "Fideos 500 g", "Almac\xE9n", "Mostachol, para resolver la comida.", 1400, "almacen", 0]
].map(([id, name, category, description, price, image, featured]) => ({ id, name, category, description, price, image, featured: !!featured, active: true }));
var HttpError = class extends Error {
  static {
    __name(this, "HttpError");
  }
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
};
var fail = /* @__PURE__ */ __name((status, msg) => {
  throw new HttpError(status, msg);
}, "fail");
var str = /* @__PURE__ */ __name((v, max) => String(v ?? "").trim().slice(0, max), "str");
var b64 = /* @__PURE__ */ __name((buf) => btoa(String.fromCharCode(...new Uint8Array(buf))), "b64");
var unb64 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), "unb64");
var token = /* @__PURE__ */ __name((n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/[+/=]/g, "").slice(0, n), "token");
var now = /* @__PURE__ */ __name(() => Date.now(), "now");
var dayOf = /* @__PURE__ */ __name((ts) => new Date(ts - 3 * 36e5).toISOString().slice(0, 10), "dayOf");
function cors(req) {
  const o = req.headers.get("Origin") || "";
  if (!ALLOWED_ORIGINS.some((r) => r.test(o))) return {};
  return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type,Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}
__name(cors, "cors");
var json = /* @__PURE__ */ __name((req, data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req), ...extra } }), "json");
async function body(req) {
  if (Number(req.headers.get("Content-Length") || 0) > 25e5) fail(413, "La foto es demasiado grande.");
  try {
    return await req.json();
  } catch {
    fail(400, "Datos inv\xE1lidos.");
  }
}
__name(body, "body");
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 1e5 }, key, 256));
}
__name(hashPassword, "hashPassword");
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
__name(same, "same");
var ready = null;
function ensureReady(env) {
  return ready ??= (async () => {
    await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
    for (const col of ["pay TEXT NOT NULL DEFAULT 'efectivo'", "discount INTEGER NOT NULL DEFAULT 0", "coupon TEXT NOT NULL DEFAULT ''", "token TEXT NOT NULL DEFAULT ''", "zone TEXT NOT NULL DEFAULT ''", "stamped INTEGER NOT NULL DEFAULT 0"]) {
      try {
        await env.DB.prepare("ALTER TABLE orders ADD COLUMN " + col).run();
      } catch (e) {
      }
    }
    if (!await env.DB.prepare("SELECT 1 AS x FROM kv WHERE k = 'sales_bf'").first()) {
      await env.DB.batch([
        env.DB.prepare("INSERT OR REPLACE INTO sales (day, n, total) SELECT strftime('%Y-%m-%d', (done_at / 1000) - 10800, 'unixepoch'), COUNT(*), SUM(total) FROM orders WHERE status = 'entregado' AND done_at IS NOT NULL GROUP BY 1"),
        env.DB.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('sales_bf', '1')")
      ]);
    }
    const has = await env.DB.prepare("SELECT 1 AS x FROM settings WHERE id = 1").first();
    if (!has) {
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO settings (id, data) VALUES (1, ?)").bind(JSON.stringify(SEED_SETTINGS)),
        ...SEED_PRODUCTS.map((p, i) => env.DB.prepare("INSERT OR IGNORE INTO products (id, data, active, position) VALUES (?, ?, 1, ?)").bind(p.id, JSON.stringify(p), i))
      ]);
    }
  })().catch((e) => {
    ready = null;
    throw e;
  });
}
__name(ensureReady, "ensureReady");
async function stockStatements(env, items, sign) {
  const out = [];
  for (const it of items) {
    if (!it || String(it.id).startsWith("offer-")) continue;
    const row = await env.DB.prepare("SELECT data FROM products WHERE id = ?").bind(it.id).first();
    if (!row) continue;
    const d = JSON.parse(row.data);
    if (d.stock === null || d.stock === void 0) continue;
    const n = Math.max(0, d.stock + sign * it.qty);
    out.push(env.DB.prepare("UPDATE products SET data = ? WHERE id = ?").bind(JSON.stringify({ ...d, stock: n, soldOut: n <= 0 ? true : sign > 0 && d.stock <= 0 ? false : d.soldOut }), it.id));
  }
  return out;
}
__name(stockStatements, "stockStatements");
var clubKey = /* @__PURE__ */ __name((phone) => String(phone || "").replace(/\D/g, "").slice(-10), "clubKey");
async function requireOwner(req, env) {
  const t = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) fail(401, "Inici\xE1 sesi\xF3n de nuevo.");
  const row = await env.DB.prepare("SELECT expires FROM sessions WHERE token = ?").bind(t).first();
  if (!row || row.expires < now()) fail(401, "La sesi\xF3n venci\xF3. Inici\xE1 sesi\xF3n de nuevo.");
  return t;
}
__name(requireOwner, "requireOwner");
var getSettings = /* @__PURE__ */ __name(async (env) => ({ ...SEED_SETTINGS, ...JSON.parse((await env.DB.prepare("SELECT data FROM settings WHERE id = 1").first())?.data || "{}") }), "getSettings");
async function catalog(env, admin) {
  const [rows, settings] = await Promise.all([
    env.DB.prepare(`SELECT id, data, active FROM products ${admin ? "" : "WHERE active = 1"} ORDER BY position, id`).all(),
    getSettings(env)
  ]);
  if (!admin) {
    settings.coupons = [];
  }
  return { products: rows.results.map((r) => ({ ...JSON.parse(r.data), id: r.id, active: !!r.active })), settings };
}
__name(catalog, "catalog");
function cleanProduct(p) {
  if (!p || typeof p !== "object") fail(400, "Producto inv\xE1lido.");
  const id = str(p.id, 100) || crypto.randomUUID();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, "Identificador inv\xE1lido.");
  const name = str(p.name, 80);
  if (!name) fail(400, "Escrib\xED un nombre.");
  const category = CATEGORIES.includes(p.category) ? p.category : fail(400, "Eleg\xED una categor\xEDa.");
  const price = Math.round(Number(p.price));
  if (!Number.isSafeInteger(price) || price <= 0 || price > 1e8) fail(400, "Revis\xE1 el precio.");
  return { id, name, category, description: str(p.description, 300), price, image: String(p.image || "combo1"), featured: !!p.featured, active: p.active !== false, soldOut: !!p.soldOut, stock: p.stock === null || p.stock === void 0 || p.stock === "" ? null : Number.isSafeInteger(Math.round(Number(p.stock))) && Number(p.stock) >= 0 && Number(p.stock) <= 1e5 ? Math.round(Number(p.stock)) : fail(400, "Revis\xE1 la cantidad en stock.") };
}
__name(cleanProduct, "cleanProduct");
async function saveImage(env, id, image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) {
    if (BUILTIN_IMAGES.includes(image) || /^\/api\/img\/[A-Za-z0-9_-]+$/.test(image)) return image;
    fail(400, "Foto inv\xE1lida.");
  }
  const bytes = unb64(m[2]);
  if (bytes.length > MAX_IMAGE) fail(413, "La foto es demasiado grande.");
  const key = `${id}-${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await env.DB.prepare("INSERT INTO images (key, type, data, created) VALUES (?, ?, ?, ?)").bind(key, m[1], bytes, now()).run();
  return `/api/img/${key}`;
}
__name(saveImage, "saveImage");
async function oldImageKey(env, id) {
  const row = await env.DB.prepare("SELECT data FROM products WHERE id = ?").bind(id).first();
  const img = row ? JSON.parse(row.data).image || "" : "";
  return (/^\/api\/img\/([A-Za-z0-9_-]+)$/.exec(img) || [])[1] || null;
}
__name(oldImageKey, "oldImageKey");
function cleanSettings(s, cur) {
  s = s && typeof s === "object" ? s : {};
  const phone = String(s.phone ?? cur.phone).replace(/\D/g, "");
  if (!/^[0-9]{10,15}$/.test(phone)) fail(400, "El WhatsApp tiene que tener entre 10 y 15 n\xFAmeros (con c\xF3digo de pa\xEDs, ej. 5492901618284).");
  const hours = s.hours === void 0 ? cur.hours : s.hours;
  if (!Array.isArray(hours) || hours.length !== 7 || hours.some((h) => h !== null && !(Array.isArray(h) && h.length === 2 && Number.isInteger(h[0]) && Number.isInteger(h[1]) && h[0] >= 0 && h[0] < 1440 && h[1] > h[0] && h[1] <= h[0] + 1440))) fail(400, "Revis\xE1 el horario: cada d\xEDa necesita una hora de apertura y una de cierre.");
  const status = ["auto", "open", "closed"].includes(s.status) ? s.status : s.status === void 0 ? cur.status : fail(400, "Estado inv\xE1lido.");
  let deliveryFee = s.deliveryFee === void 0 ? cur.deliveryFee : s.deliveryFee;
  if (deliveryFee === "" || deliveryFee === null) deliveryFee = null;
  else {
    deliveryFee = Math.round(Number(deliveryFee));
    if (!Number.isSafeInteger(deliveryFee) || deliveryFee < 0 || deliveryFee > 1e6) fail(400, "Revis\xE1 el costo de env\xEDo.");
  }
  const banners = s.banners === void 0 ? cur.banners : s.banners;
  if (!Array.isArray(banners) || banners.length !== 2) fail(400, "Promociones inv\xE1lidas.");
  let offers = s.offers === void 0 ? cur.offers || [] : s.offers;
  if (!Array.isArray(offers) || offers.length > 6) fail(400, "Pod\xE9s cargar hasta 6 ofertas.");
  offers = offers.map((o) => {
    const title = str(o?.title, 60);
    if (!title) fail(400, "Cada oferta necesita un t\xEDtulo.");
    const until = str(o?.until, 10);
    if (until && !(/^\d{4}-\d{2}-\d{2}$/.test(until) && !Number.isNaN(Date.parse(until)))) fail(400, "Revis\xE1 la fecha de vencimiento de \u201C" + title + "\u201D.");
    let price = o?.price;
    if (price === "" || price === null || price === void 0) price = null;
    else {
      price = Math.round(Number(price));
      if (!Number.isSafeInteger(price) || price <= 0 || price > 1e8) fail(400, "Revis\xE1 el precio de \u201C" + title + "\u201D.");
    }
    const image = str(o?.image, 160);
    if (image && !BUILTIN_IMAGES.includes(image) && !/^\/api\/img\/[A-Za-z0-9_-]{1,140}$/.test(image)) fail(400, "Foto inv\xE1lida en \u201C" + title + "\u201D.");
    return { title, text: str(o?.text, 140), price, until, image };
  });
  return {
    offers,
    phone,
    address: str(s.address ?? cur.address, 150),
    instagram: str(s.instagram ?? cur.instagram, 40).replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, ""),
    hours,
    hoursConfirmed: s.hoursConfirmed === void 0 ? !!cur.hoursConfirmed : !!s.hoursConfirmed,
    status,
    notice: str(s.notice ?? cur.notice, 140),
    deliveryFee,
    delivery: s.delivery === void 0 ? cur.delivery !== false : s.delivery !== false,
    whatsappOrders: s.whatsappOrders === void 0 ? cur.whatsappOrders !== false : s.whatsappOrders !== false,
    transfer: (() => {
      const t = s.transfer && typeof s.transfer === "object" ? s.transfer : cur.transfer || {};
      const alias = str(t.alias, 40).replace(/\s/g, "").replace(/[^A-Za-z0-9._-]/g, ""), cbu = String(t.cbu ?? "").replace(/\D/g, "");
      if (cbu && cbu.length !== 22) fail(400, "El CBU o CVU tiene que tener 22 n\xFAmeros.");
      return { alias, cbu, holder: str(t.holder, 80), bank: str(t.bank, 60) };
    })(),
    freeShip: s.freeShip === void 0 ? !!cur.freeShip : !!s.freeShip,
    zones: (s.zones === void 0 ? cur.zones || [] : Array.isArray(s.zones) ? s.zones : []).slice(0, 12).map((z) => {
      const name = str(z?.name, 40);
      if (!name) return null;
      const f = z?.fee === "" || z?.fee === null || z?.fee === void 0 ? null : Math.round(Number(z.fee));
      if (f !== null && (!Number.isSafeInteger(f) || f < 0 || f > 1e6)) fail(400, "Revis\xE1 el costo de la zona \u201C" + name + "\u201D.");
      return { name, fee: f };
    }).filter(Boolean),
    coupons: (s.coupons === void 0 ? cur.coupons || [] : Array.isArray(s.coupons) ? s.coupons : []).slice(0, 10).map((c) => {
      const code = str(c?.code, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      if (!code) return null;
      const percent = Math.round(Number(c?.percent));
      if (!(percent >= 1 && percent <= 90)) fail(400, "El descuento del cup\xF3n " + code + " tiene que ser entre 1 y 90.");
      return { code, percent };
    }).filter(Boolean),
    club: (() => {
      const c = s.club && typeof s.club === "object" ? s.club : cur.club || {};
      const goal = Math.round(Number(c.goal ?? 8));
      return { enabled: !!c.enabled, goal: goal >= 2 && goal <= 30 ? goal : 8, reward: str(c.reward, 100) };
    })(),
    banners: banners.map((b) => ({ title: str(b?.title, 40), text: str(b?.text, 120) }))
  };
}
__name(cleanSettings, "cleanSettings");
async function stats(env) {
  const t = now(), today = dayOf(t), from7 = dayOf(t - 6 * 864e5), month = today.slice(0, 7);
  const { results } = await env.DB.prepare("SELECT day, n, total FROM sales").all();
  const sum = /* @__PURE__ */ __name((f) => results.filter(f).reduce((a, r) => ({ n: a.n + r.n, total: a.total + r.total }), { n: 0, total: 0 }), "sum");
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = dayOf(t - i * 864e5), r = results.find((x) => x.day === d);
    days.push({ day: d, n: r ? r.n : 0, total: r ? r.total : 0 });
  }
  const tc = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM orders WHERE status = 'confirmado'").first();
  return { today: sum((r) => r.day === today), week: sum((r) => r.day >= from7), month: sum((r) => r.day.startsWith(month)), all: sum(() => true), days, toCollect: { n: tc.n, total: tc.total } };
}
__name(stats, "stats");
async function api(req, env, url, ctx) {
  const path = url.pathname.replace(/^\/api\//, "");
  const m = req.method;
  await ensureReady(env);
  if (m === "GET" && path === "catalog") return json(req, await catalog(env, false));
  if (m === "GET" && path === "coupon") {
    const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
    const c = ((await getSettings(env)).coupons || []).find((c2) => c2.code === code);
    if (!c) fail(404, "Ese cup\xF3n no existe o ya no est\xE1 vigente.");
    return json(req, { code: c.code, percent: c.percent });
  }
  if (m === "GET" && path.startsWith("order/")) {
    const id = Number(path.slice(6));
    const o = await env.DB.prepare("SELECT status, eta, mode, total, delivery, token, pay FROM orders WHERE id = ?").bind(id).first();
    if (!o || !o.token || o.token !== url.searchParams.get("t")) fail(404, "No encontramos ese pedido.");
    return json(req, { status: o.status, eta: o.eta, mode: o.mode, total: o.total, delivery: o.delivery, pay: o.pay });
  }
  if (m === "GET" && path === "club") {
    const c = (await getSettings(env)).club || {};
    if (!c.enabled) return json(req, { enabled: false });
    const k = clubKey(url.searchParams.get("phone"));
    if (k.length < 8) fail(400, "Escrib\xED tu n\xFAmero de WhatsApp.");
    const row = await env.DB.prepare("SELECT stamps FROM club WHERE phone = ?").bind(k).first();
    return json(req, { enabled: true, goal: c.goal, reward: c.reward, stamps: row ? row.stamps : 0 });
  }
  if (m === "GET" && path.startsWith("img/")) {
    const key = path.slice(4);
    if (!/^[A-Za-z0-9_-]{1,140}$/.test(key)) fail(404, "No encontrada.");
    const row = await env.DB.prepare("SELECT type, data FROM images WHERE key = ?").bind(key).first();
    if (!row) fail(404, "No encontrada.");
    return new Response(new Uint8Array(row.data), { headers: { "Content-Type": row.type, "Cache-Control": "public, max-age=31536000, immutable", ...cors(req) } });
  }
  if (m === "POST" && path === "visit") {
    const v = await body(req);
    const page = v.page === "panel" ? "panel" : "tienda";
    const ua = req.headers.get("User-Agent") || "";
    const device = /iPhone|iPad/i.test(ua) ? "iPhone/iPad" : /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : /Macintosh/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Otro";
    const browser = /Instagram/i.test(ua) ? "Instagram" : /FBAN|FBAV/i.test(ua) ? "Facebook" : /WhatsApp/i.test(ua) ? "WhatsApp" : /Edg\//i.test(ua) ? "Edge" : /SamsungBrowser/i.test(ua) ? "Samsung" : /Chrome|CriOS/i.test(ua) ? "Chrome" : /Firefox|FxiOS/i.test(ua) ? "Firefox" : /Safari/i.test(ua) ? "Safari" : "Otro";
    const cf = req.cf || {};
    await env.DB.batch([
      env.DB.prepare("INSERT INTO visits (at, page, mine, city, region, country, device, browser) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(now(), page, v.me ? 1 : 0, str(cf.city, 60), str(cf.region, 60), str(cf.country, 4), device, browser),
      env.DB.prepare("DELETE FROM visits WHERE at < ?").bind(now() - ORDER_DAYS * 864e5)
    ]);
    return json(req, { ok: true });
  }
  if (m === "POST" && path === "order") {
    const ip = "o:" + (req.headers.get("CF-Connecting-IP") || "local");
    const since = now() - 15 * 60 * 1e3;
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?").bind(ip, since).first();
    if (n >= MAX_ORDERS) fail(429, "Hiciste muchos pedidos seguidos. Esper\xE1 unos minutos o escrib\xED al local por WhatsApp.");
    const o = await body(req);
    const name = str(o.name, 80), mode = o.mode === "envio" ? "envio" : "retiro", address = str(o.address, 150), notes = str(o.notes, 300);
    const phone = String(o.phone || "").replace(/\D/g, "").slice(0, 15);
    if (!name) fail(400, "Escrib\xED tu nombre.");
    if (phone.length < 8) fail(400, "Escrib\xED tu n\xFAmero de WhatsApp para que el local te confirme el pedido.");
    if (mode === "envio" && !address) fail(400, "Escrib\xED la direcci\xF3n de entrega.");
    const wanted = (Array.isArray(o.items) ? o.items : []).slice(0, 40);
    if (!wanted.length) fail(400, "El pedido est\xE1 vac\xEDo.");
    const { products } = await catalog(env, false);
    const settings = await getSettings(env);
    const items = wanted.map((w) => {
      const om = /^offer-(\d{1,2})$/.exec(String(w?.id || ""));
      if (om) {
        const of = (settings.offers || [])[Number(om[1])], q = Math.round(Number(w?.qty));
        if (!of || of.until && of.until < dayOf(now())) fail(409, "Una oferta de tu pedido ya no est\xE1 vigente. Revis\xE1 el carrito.");
        if (!(q >= 1 && q <= 50)) fail(400, "Revis\xE1 las cantidades.");
        return { id: "offer-" + om[1], name: "Oferta: " + of.title, price: Number.isSafeInteger(of.price) ? of.price : null, qty: q };
      }
      const p = products.find((p2) => p2.id === w?.id);
      const qty = Math.round(Number(w?.qty));
      if (!p) fail(409, "Un producto de tu pedido cambi\xF3 o ya no est\xE1 disponible. Revis\xE1 el carrito.");
      if (p.soldOut) fail(409, `\u201C${p.name}\u201D est\xE1 sin stock por ahora. Sacalo del carrito para continuar.`);
      if (!(qty >= 1 && qty <= 50)) fail(400, "Revis\xE1 las cantidades.");
      if (p.stock != null && qty > p.stock) fail(409, p.stock > 0 ? `Quedan solo ${p.stock} de \u201C${p.name}\u201D. Baj\xE1 la cantidad.` : `\u201C${p.name}\u201D est\xE1 sin stock por ahora. Sacalo del carrito para continuar.`);
      return { id: p.id, name: p.name, price: p.price, qty };
    });
    if (mode === "envio" && settings.delivery === false) fail(400, "Este local no hace env\xEDos. Eleg\xED retiro en el local.");
    const tr = settings.transfer || {}, pay = o.pay === "transferencia" && (tr.alias || tr.cbu) ? "transferencia" : "efectivo";
    const zones = settings.freeShip ? [] : settings.zones || [];
    let zone = "", delivery;
    if (mode === "envio" && zones.length) {
      const z = zones.find((z2) => z2.name === str(o.zone, 40));
      if (!z) fail(400, "Eleg\xED tu zona de entrega.");
      zone = z.name;
      delivery = Number.isSafeInteger(z.fee) ? z.fee : null;
    } else delivery = mode === "envio" ? settings.freeShip ? 0 : Number.isSafeInteger(settings.deliveryFee) ? settings.deliveryFee : null : 0;
    const sub = items.reduce((a, x) => a + x.price * x.qty, 0);
    let coupon = "", discount = 0;
    const code = String(o.coupon || "").trim().toUpperCase();
    if (code) {
      const c = (settings.coupons || []).find((c2) => c2.code === code);
      if (!c) fail(400, "El cup\xF3n no es v\xE1lido.");
      coupon = c.code;
      discount = Math.floor(sub * c.percent / 100);
    }
    const total = sub - discount + (delivery || 0);
    const token2 = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const res = await env.DB.prepare("INSERT INTO orders (created, name, phone, mode, address, notes, items, total, delivery, pay, discount, coupon, token, zone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id").bind(now(), name, phone, mode, mode === "envio" ? address : "", notes, JSON.stringify(items), total, delivery, pay, discount, coupon, token2, zone).first();
    const sts = await stockStatements(env, items, -1);
    if (sts.length) await env.DB.batch(sts);
    await env.DB.batch([env.DB.prepare("INSERT INTO attempts (ip, at) VALUES (?, ?)").bind(ip, now()), env.DB.prepare("DELETE FROM attempts WHERE at < ?").bind(since), env.DB.prepare("DELETE FROM orders WHERE created < ?").bind(now() - ORDER_DAYS * 864e5)]);
    const aviso = notifyAll(env, { title: `Nuevo pedido #${res.id}`, body: `${name} \xB7 ${mode === "envio" ? "Env\xEDo" : "Retiro"} \xB7 ${pay === "transferencia" ? "Transferencia" : "Efectivo"} \xB7 $${total.toLocaleString("es-AR")}${delivery === null ? " + env\xEDo" : ""}`, url: "./#admin", tag: "pedido-" + res.id }).catch((e) => console.error("push", e));
    ctx?.waitUntil?.(aviso);
    return json(req, { id: res.id, token: token2, discount, coupon, zone, total, delivery, pay, whatsapp: settings.whatsappOrders !== false, phone: settings.phone });
  }
  if (m === "POST" && path === "login") {
    const ip = req.headers.get("CF-Connecting-IP") || "local";
    const since = now() - 15 * 60 * 1e3;
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?").bind(ip, since).first();
    if (n >= MAX_ATTEMPTS) fail(429, "Demasiados intentos. Prob\xE1 de nuevo en 15 minutos.");
    const { password } = await body(req);
    const auth = await env.DB.prepare("SELECT salt, hash FROM auth WHERE id = 1").first();
    if (!auth || !same(await hashPassword(String(password || ""), unb64(auth.salt)), auth.hash)) {
      await env.DB.batch([env.DB.prepare("INSERT INTO attempts (ip, at) VALUES (?, ?)").bind(ip, now()), env.DB.prepare("DELETE FROM attempts WHERE at < ?").bind(since)]);
      fail(401, "Contrase\xF1a incorrecta.");
    }
    const t = token();
    await env.DB.batch([env.DB.prepare("INSERT INTO sessions (token, expires) VALUES (?, ?)").bind(t, now() + SESSION_DAYS * 864e5), env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(now())]);
    return json(req, { token: t });
  }
  if (m === "POST" && path === "logout") {
    const t = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (t) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(t).run();
    return json(req, { ok: true });
  }
  if (!path.startsWith("admin/")) fail(404, "No encontrado.");
  const session = await requireOwner(req, env);
  if (m === "GET" && path === "admin/catalog") return json(req, await catalog(env, true));
  if (m === "PUT" && path === "admin/product") {
    const p = cleanProduct((await body(req)).product);
    const old = await oldImageKey(env, p.id);
    p.image = await saveImage(env, p.id, p.image);
    const exists = await env.DB.prepare("SELECT position FROM products WHERE id = ?").bind(p.id).first();
    const position = exists ? exists.position : (await env.DB.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM products").first()).p;
    const stmts = [env.DB.prepare("INSERT INTO products (id, data, active, position) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, active = excluded.active").bind(p.id, JSON.stringify(p), p.active ? 1 : 0, position)];
    if (old && p.image !== `/api/img/${old}`) stmts.push(env.DB.prepare("DELETE FROM images WHERE key = ?").bind(old));
    await env.DB.batch(stmts);
    return json(req, await catalog(env, true));
  }
  if (m === "DELETE" && path.startsWith("admin/product/")) {
    const id = decodeURIComponent(path.slice("admin/product/".length));
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) fail(400, "Identificador inv\xE1lido.");
    const old = await oldImageKey(env, id);
    const stmts = [env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id)];
    if (old) stmts.push(env.DB.prepare("DELETE FROM images WHERE key = ?").bind(old));
    await env.DB.batch(stmts);
    return json(req, await catalog(env, true));
  }
  if (m === "PUT" && path === "admin/settings") {
    const cur = await getSettings(env);
    const raw = (await body(req)).settings;
    if (raw && Array.isArray(raw.offers) && raw.offers.length <= 6) {
      raw.offers = await Promise.all(raw.offers.map(async (o) => o && typeof o.image === "string" && o.image.startsWith("data:") ? { ...o, image: await saveImage(env, "offer", o.image) } : o));
    }
    const next = cleanSettings(raw, cur);
    await env.DB.prepare("INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data").bind(JSON.stringify(next)).run();
    const keep = new Set(next.offers.map((o) => o.image));
    const gone = (cur.offers || []).map((o) => (/^\/api\/img\/([A-Za-z0-9_-]+)$/.exec(o.image || "") || [])[1] && o.image).filter((i) => i && !keep.has(i));
    if (gone.length) await env.DB.batch(gone.map((i) => env.DB.prepare("DELETE FROM images WHERE key = ?").bind(i.slice("/api/img/".length))));
    return json(req, await catalog(env, true));
  }
  if (m === "GET" && path === "admin/club") {
    const k = clubKey(url.searchParams.get("phone"));
    if (k.length < 8) fail(400, "Escrib\xED el WhatsApp del cliente.");
    const row = await env.DB.prepare("SELECT stamps FROM club WHERE phone = ?").bind(k).first();
    return json(req, { stamps: row ? row.stamps : 0, goal: ((await getSettings(env)).club || {}).goal || 8 });
  }
  if (m === "POST" && path === "admin/club/redeem") {
    const k = clubKey((await body(req)).phone);
    const goal = ((await getSettings(env)).club || {}).goal || 8;
    const row = await env.DB.prepare("SELECT stamps FROM club WHERE phone = ?").bind(k).first();
    if (!row || row.stamps < goal) fail(409, "Todav\xEDa no complet\xF3 la tarjeta.");
    await env.DB.prepare("UPDATE club SET stamps = stamps - ? WHERE phone = ?").bind(goal, k).run();
    return json(req, { stamps: row.stamps - goal, goal });
  }
  if (m === "GET" && path === "admin/orders") {
    await env.DB.prepare("DELETE FROM orders WHERE created < ?").bind(now() - ORDER_DAYS * 864e5).run();
    const row = /* @__PURE__ */ __name((r) => ({ ...r, items: JSON.parse(r.items) }), "row");
    const [pending, done] = await Promise.all([
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('pendiente', 'confirmado') ORDER BY created").all(),
      env.DB.prepare("SELECT * FROM orders WHERE status IN ('entregado', 'cancelado') ORDER BY done_at DESC LIMIT 150").all()
    ]);
    return json(req, { pending: pending.results.map(row), done: done.results.map(row), stats: await stats(env) });
  }
  if (m === "PUT" && path.startsWith("admin/order/")) {
    const id = Number(path.slice("admin/order/".length));
    const { status, delivery, eta } = await body(req);
    if (!Number.isSafeInteger(id) || !["pendiente", "confirmado", "entregado", "cancelado"].includes(status)) fail(400, "Datos inv\xE1lidos.");
    const o = await env.DB.prepare("SELECT items, mode, delivery, status, total, done_at, discount, phone, stamped FROM orders WHERE id = ?").bind(id).first();
    if (!o) fail(404, "Pedido no encontrado.");
    const ledger = [];
    if (o.status === "entregado" && status !== "entregado" && o.done_at) ledger.push(env.DB.prepare("UPDATE sales SET n = n - 1, total = total - ? WHERE day = ?").bind(o.total, dayOf(o.done_at)));
    if (status === "entregado" && o.status !== "entregado") ledger.push(env.DB.prepare("INSERT INTO sales (day, n, total) VALUES (?, 1, ?) ON CONFLICT(day) DO UPDATE SET n = n + 1, total = total + excluded.total").bind(dayOf(now()), o.total));
    const its = JSON.parse(o.items);
    if (status === "cancelado" && o.status !== "cancelado") ledger.push(...await stockStatements(env, its, 1));
    if (o.status === "cancelado" && status !== "cancelado") ledger.push(...await stockStatements(env, its, -1));
    const club = (await getSettings(env)).club || {};
    if (status === "entregado" && o.status !== "entregado" && !o.stamped && club.enabled && clubKey(o.phone).length >= 8) {
      ledger.push(env.DB.prepare("INSERT INTO club (phone, stamps) VALUES (?, 1) ON CONFLICT(phone) DO UPDATE SET stamps = stamps + 1").bind(clubKey(o.phone)), env.DB.prepare("UPDATE orders SET stamped = 1 WHERE id = ?").bind(id));
    }
    if (o.status === "entregado" && status !== "entregado" && o.stamped) {
      ledger.push(env.DB.prepare("UPDATE club SET stamps = MAX(stamps - 1, 0) WHERE phone = ?").bind(clubKey(o.phone)), env.DB.prepare("UPDATE orders SET stamped = 0 WHERE id = ?").bind(id));
    }
    if (status === "confirmado") {
      let d = o.mode === "envio" ? o.delivery : 0;
      if (o.mode === "envio" && delivery !== void 0 && delivery !== null && delivery !== "") {
        d = Math.round(Number(delivery));
        if (!Number.isSafeInteger(d) || d < 0 || d > 1e6) fail(400, "Revis\xE1 el costo de env\xEDo.");
      }
      const total = its.reduce((a, x) => a + x.price * x.qty, 0) - (o.discount || 0) + (d || 0);
      await env.DB.batch([...ledger, env.DB.prepare("UPDATE orders SET status = ?, delivery = ?, total = ?, eta = ?, confirmed_at = ?, done_at = NULL WHERE id = ?").bind(status, d, total, str(eta, 60), now(), id)]);
    } else {
      await env.DB.batch([...ledger, env.DB.prepare("UPDATE orders SET status = ?, done_at = ? WHERE id = ?").bind(status, status === "pendiente" ? null : now(), id)]);
    }
    return json(req, { ok: true });
  }
  if (m === "GET" && path === "admin/push/key") return json(req, { key: await publicKey(env) });
  if (m === "POST" && path === "admin/push/subscribe") {
    if (!await saveSub(env, (await body(req)).subscription)) fail(400, "Suscripci\xF3n inv\xE1lida.");
    return json(req, { ok: true });
  }
  if (m === "POST" && path === "admin/push/unsubscribe") {
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(str((await body(req)).endpoint, 600)).run();
    return json(req, { ok: true });
  }
  if (m === "POST" && path === "admin/push/test") {
    const sent = await notifyAll(env, { title: "Tadeo Minimarket", body: "Las notificaciones funcionan. \xA1Te avisaremos de cada pedido!", url: "./#admin", tag: "prueba" });
    return json(req, { sent });
  }
  if (m === "POST" && path === "admin/password") {
    const { current, next } = await body(req);
    const auth = await env.DB.prepare("SELECT salt, hash FROM auth WHERE id = 1").first();
    if (!auth || !same(await hashPassword(String(current || ""), unb64(auth.salt)), auth.hash)) fail(401, "La contrase\xF1a actual no es correcta.");
    if (String(next || "").length < 8) fail(400, "La nueva contrase\xF1a tiene que tener al menos 8 caracteres.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await env.DB.batch([
      env.DB.prepare("UPDATE auth SET salt = ?, hash = ? WHERE id = 1").bind(b64(salt), await hashPassword(String(next), salt)),
      env.DB.prepare("DELETE FROM sessions WHERE token <> ?").bind(session)
    ]);
    return json(req, { ok: true });
  }
  fail(404, "No encontrado.");
}
__name(api, "api");
var src_default = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
      try {
        return await api(req, env, url, ctx);
      } catch (e) {
        if (e instanceof HttpError) return json(req, { error: e.message }, e.status);
        console.error(e);
        return json(req, { error: "Error del servidor. Prob\xE1 de nuevo." }, 500);
      }
    }
    return env.ASSETS.fetch(req);
  }
};

// ../../../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body2 = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body2);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body2, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-dAzzG6/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// ../../../../../tmp/wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-dAzzG6/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map

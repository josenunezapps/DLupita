// Feria Abierta · API (rutas /feria-api/*) dentro del Worker zenix-club.
// Usa la misma D1 (binding DB); todas las tablas llevan el prefijo feria_ (ver feria.sql).
// La interfaz está en la carpeta feria/ y se sirve como asset en /feria/.
//
// Públicas:  GET catalog · img/:id · me · health      POST checkout · track · login · logout
// Feriante:  GET vendor · PUT vendor/settings · PUT password
//            POST vendor/products · PUT|DELETE vendor/products/:id · PATCH vendor/orders/:id
// Admin:     GET admin · POST admin/stalls · PATCH admin/stalls/:id

const SESSION_MS = 7 * 86400000;
const COOKIE = 'feria_session';
const COOKIE_PATH = '/feria-api';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

// ---------- validaciones ----------
function str(v, max = 200, required = false) {
  v = typeof v === 'string' ? v.trim() : '';
  if (v.length > max || (required && !v)) fail(400, 'Revisá los campos obligatorios y sus longitudes.');
  return v;
}
function int(v, min = 0, max = 100000000) {
  if (!Number.isSafeInteger(v) || v < min || v > max) fail(400, 'Valor numérico inválido.');
  return v;
}
function email(v) {
  v = str(v, 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(400, 'Correo inválido.');
  return v;
}
function pass(v) {
  if (typeof v !== 'string' || v.length < 10 || v.length > 128) fail(400, 'La contraseña debe tener entre 10 y 128 caracteres.');
  return v;
}
function slug(v) {
  v = str(v, 80, true).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) fail(400, 'Usá una dirección con letras, números y guiones.');
  return v;
}
function img(v) {
  if (!v) return '';
  if (typeof v !== 'string' || v.length > 1700000 || !/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v)) fail(400, 'Imagen inválida (JPG, PNG o WebP, hasta 1,2 MB).');
  return v;
}
const IMG_URL = /^\/feria-api\/img\/\d+(?:\?v=\d+)?$/;
const tail = v => String(v ?? '').replace(/\D/g, '').slice(-8);

// ---------- contraseñas y tokens ----------
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], h => parseInt(h, 16));
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function pbkdf2(secret, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
export async function hashPassword(secret, iter = 100000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iter}$${hex(salt)}$${await pbkdf2(secret, salt, iter)}`;
}
async function checkPassword(secret, stored) {
  const [kind, iter, salt, h] = String(stored).split('$');
  if (kind !== 'pbkdf2' || !h) return false;
  const got = await pbkdf2(secret, unhex(salt), Number(iter));
  let diff = got.length ^ h.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}
let dummy;
const dummyHash = () => (dummy ??= hashPassword('contraseña-falsa-para-igualar-tiempos'));

// ---------- acceso a la base ----------
const first = (db, sql, ...a) => db.prepare(sql).bind(...a).first();
const all = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
const run = (db, sql, ...a) => db.prepare(sql).bind(...a).run();
const stmt = (db, sql, ...a) => db.prepare(sql).bind(...a);
const imageUrl = (alias = '') => `CASE WHEN ${alias}image<>'' THEN '/feria-api/img/'||${alias}id||'?v='||length(${alias}image) ELSE '' END`;

async function limit(db, key, max, ms) {
  const now = Date.now();
  const r = await first(db, 'SELECT count,reset FROM feria_attempts WHERE key=?', key);
  if (r && r.reset > now) {
    if (r.count >= max) fail(429, 'Demasiados intentos. Probá más tarde.');
    await run(db, 'UPDATE feria_attempts SET count=count+1 WHERE key=?', key);
  } else await run(db, 'INSERT OR REPLACE INTO feria_attempts(key,count,reset) VALUES(?,1,?)', key, now + ms);
}

// ---------- sesión ----------
const cookieOf = req => ((req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})')) || [])[1] || '';
async function user(req, db) {
  const t = cookieOf(req);
  if (!t) return null;
  return await first(db, 'SELECT u.id,u.email,u.role,u.stall_id FROM feria_sessions s JOIN feria_users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', await sha256(t), Date.now());
}
async function need(req, db, role) {
  const u = await user(req, db);
  if (!u) fail(401, 'Iniciá sesión.');
  if (role && u.role !== role) fail(403, 'Acceso no autorizado.');
  return u;
}
const setCookie = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=${maxAge}`;

// ---------- campos ----------
const stallFields = b => [str(b.name, 100, true), slug(b.slug), str(b.description, 1000), str(b.category, 100), str(b.location, 120), str(b.phone, 60)];
function productFields(b, oldImage) {
  const image = oldImage !== undefined && typeof b.image === 'string' && IMG_URL.test(b.image) ? oldImage : img(b.image);
  return [str(b.name, 100, true), str(b.description, 1500), str(b.category, 100), int(b.price, 0, 10000000000), int(b.stock, 0, 1000000), image, b.active === false ? 0 : 1];
}
const publicStalls = db => all(db, 'SELECT id,name,slug,description,category,location FROM feria_stalls WHERE active=1 ORDER BY name');
const publicProducts = db => all(db, `SELECT p.id,p.stall_id,p.name,p.description,p.category,p.price,p.stock,${imageUrl('p.')} image,s.name stall_name,s.slug stall_slug FROM feria_products p JOIN feria_stalls s ON s.id=p.stall_id WHERE p.active=1 AND s.active=1 ORDER BY p.id DESC`);
async function orderDetails(db, stall) {
  const orders = await all(db, 'SELECT * FROM feria_orders WHERE stall_id=? ORDER BY id DESC LIMIT 500', stall);
  const items = await all(db, 'SELECT i.order_id,i.name,i.price,i.quantity FROM feria_order_items i JOIN feria_orders o ON o.id=i.order_id WHERE o.stall_id=?', stall);
  return orders.map(o => ({ ...o, items: items.filter(i => i.order_id === o.id).map(({ order_id, ...i }) => i) }));
}

// ---------- pedidos ----------
async function checkout(db, b) {
  const customer = str(b.customer, 100, true), phone = str(b.phone, 60, true), delivery = str(b.delivery, 30, true), note = str(b.note, 500);
  if (!['pickup', 'arrange'].includes(delivery)) fail(400, 'Seleccioná una modalidad de entrega.');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) fail(400, 'El carrito está vacío o tiene demasiados artículos.');
  const quantities = new Map();
  for (const i of b.items) {
    if (!i || typeof i !== 'object') fail(400, 'Artículo inválido.');
    const id = int(i.id, 1), qty = int(i.quantity, 1, 1000);
    quantities.set(id, (quantities.get(id) || 0) + qty);
  }
  const grouped = new Map();
  for (const [id, quantity] of quantities) {
    const p = await first(db, 'SELECT p.id,p.stall_id,p.name,p.price,p.stock,p.active,s.active stall_active,s.name stall_name,s.phone stall_phone FROM feria_products p JOIN feria_stalls s ON s.id=p.stall_id WHERE p.id=?', id);
    if (!p || !p.active || !p.stall_active || p.stock < quantity) fail(409, 'Stock insuficiente o producto no disponible: ' + (p?.name || id));
    if (!grouped.has(p.stall_id)) grouped.set(p.stall_id, []);
    grouped.get(p.stall_id).push({ ...p, quantity });
  }
  // Todo en un solo batch (transacción): si el stock ya no alcanza, el CHECK(stock>=0) falla y se revierte todo.
  const statements = [], result = [];
  for (const items of grouped.values()) {
    const total = items.reduce((v, p) => v + p.price * p.quantity, 0), code = 'F-' + randHex(8).toUpperCase();
    for (const p of items) statements.push(stmt(db, 'UPDATE feria_products SET stock=stock-? WHERE id=?', p.quantity, p.id));
    statements.push(stmt(db, 'INSERT INTO feria_orders(code,stall_id,customer,phone,delivery,note,total) VALUES(?,?,?,?,?,?,?)', code, items[0].stall_id, customer, phone, delivery, note, total));
    for (const p of items) {
      statements.push(stmt(db, 'INSERT INTO feria_order_items(order_id,product_id,name,price,quantity) SELECT id,?,?,?,? FROM feria_orders WHERE code=?', p.id, p.name, p.price, p.quantity, code));
      statements.push(stmt(db, 'INSERT INTO feria_movements(product_id,delta,reason) VALUES(?,?,?)', p.id, -p.quantity, 'Pedido ' + code));
    }
    result.push({ code, total, stall: items[0].stall_name, phone: items[0].stall_phone });
  }
  try { await db.batch(statements); }
  catch (e) { if (/constraint|check/i.test(String(e.message))) fail(409, 'El stock cambió mientras comprabas. Revisá el carrito.'); throw e; }
  return result;
}

const TRANSITIONS = { pending: ['confirmed', 'cancelled'], confirmed: ['ready', 'cancelled'], ready: ['completed', 'cancelled'], completed: [], cancelled: [] };
async function changeOrder(db, stall, id, status) {
  const o = await first(db, 'SELECT * FROM feria_orders WHERE id=? AND stall_id=?', id, stall);
  if (!o) fail(404, 'Pedido inexistente.');
  if (!(TRANSITIONS[o.status] || []).includes(status)) fail(409, 'Cambio de estado no permitido.');
  const statements = [];
  if (status === 'cancelled') {
    // El stock solo se devuelve si el pedido sigue en el estado leído (evita devolver dos veces).
    statements.push(stmt(db, 'UPDATE feria_products SET stock=stock+coalesce((SELECT sum(quantity) FROM feria_order_items WHERE order_id=? AND product_id=feria_products.id),0) WHERE id IN (SELECT product_id FROM feria_order_items WHERE order_id=?) AND (SELECT status FROM feria_orders WHERE id=?)=?', id, id, id, o.status));
    statements.push(stmt(db, 'INSERT INTO feria_movements(product_id,delta,reason) SELECT product_id,quantity,? FROM feria_order_items WHERE order_id=? AND (SELECT status FROM feria_orders WHERE id=?)=?', 'Cancelación ' + o.code, id, id, o.status));
  }
  statements.push(stmt(db, 'UPDATE feria_orders SET status=? WHERE id=? AND status=?', status, id, o.status));
  const res = await db.batch(statements);
  if (!res[res.length - 1].meta.changes) fail(409, 'El pedido ya cambió de estado. Actualizá la página.');
}

// ---------- rutas ----------
async function route(req, env, url, path) {
  const db = env.DB, m = req.method;
  let b;
  if (!['GET', 'HEAD'].includes(m)) {
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) fail(403, 'Origen no autorizado.');
    if (Number(req.headers.get('Content-Length') || 0) > 2_000_000) fail(413, 'Solicitud demasiado grande.');
    const text = await req.text();
    if (text.length > 2_000_000) fail(413, 'Solicitud demasiado grande.');
    try { b = text ? JSON.parse(text) : {}; } catch { fail(400, 'Datos inválidos.'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'Datos inválidos.');
  }
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  let mt;

  if ((mt = path.match(/^img\/(\d+)$/)) && m === 'GET') return serveImage(req, db, Number(mt[1]));
  if (path === 'catalog' && m === 'GET') return { stalls: await publicStalls(db), products: await publicProducts(db) };
  if (path === 'health' && m === 'GET') { await first(db, 'SELECT 1'); return { ok: true }; }
  if (path === 'me' && m === 'GET') return { user: await user(req, db) };

  if (path === 'login' && m === 'POST') {
    const e = email(b.email);
    await limit(db, 'login-ip:' + ip, 40, 600000);
    await limit(db, 'login-email:' + e, 12, 600000);
    const u = await first(db, 'SELECT * FROM feria_users WHERE email=?', e);
    const okFormat = typeof b.password === 'string' && b.password.length <= 128;
    const good = okFormat && await checkPassword(b.password, u ? u.password : await dummyHash());
    if (!u || !good) fail(401, 'Correo o contraseña incorrectos.');
    await run(db, 'DELETE FROM feria_attempts WHERE key=?', 'login-email:' + e);
    await run(db, 'DELETE FROM feria_sessions WHERE expires<?', Date.now());
    await run(db, 'DELETE FROM feria_attempts WHERE reset<?', Date.now());
    const token = randHex(32);
    await run(db, 'INSERT INTO feria_sessions(token,user_id,expires) VALUES(?,?,?)', await sha256(token), u.id, Date.now() + SESSION_MS);
    return { body: { role: u.role }, headers: { 'Set-Cookie': setCookie(token, SESSION_MS / 1000) } };
  }
  if (path === 'logout' && m === 'POST') {
    if (cookieOf(req)) await run(db, 'DELETE FROM feria_sessions WHERE token=?', await sha256(cookieOf(req)));
    return { body: { ok: true }, headers: { 'Set-Cookie': setCookie('', 0) } };
  }
  if (path === 'checkout' && m === 'POST') { await limit(db, 'checkout:' + ip, 30, 600000); return { status: 201, body: { orders: await checkout(db, b) } }; }
  if (path === 'track' && m === 'POST') {
    await limit(db, 'track:' + ip, 60, 600000);
    const code = str(b.code, 40, true).toUpperCase(), phone = str(b.phone, 60, true);
    const row = await first(db, 'SELECT o.id,o.code,o.status,o.total,o.created,o.phone cphone,s.name stall,s.phone FROM feria_orders o JOIN feria_stalls s ON s.id=o.stall_id WHERE o.code=?', code);
    if (!row || tail(phone).length < 6 || tail(phone) !== tail(row.cphone)) fail(404, 'Pedido no encontrado. Revisá el código y el teléfono.');
    const { cphone, ...o } = row;
    return { order: { ...o, items: await all(db, 'SELECT name,price,quantity FROM feria_order_items WHERE order_id=?', o.id) } };
  }

  // administración general
  if (path === 'admin' && m === 'GET') {
    await need(req, db, 'admin');
    return { stalls: await all(db, "SELECT s.*,u.email,(SELECT count(*) FROM feria_products p WHERE p.stall_id=s.id) products,(SELECT count(*) FROM feria_orders o WHERE o.stall_id=s.id) orders,(SELECT coalesce(sum(total),0) FROM feria_orders o WHERE o.stall_id=s.id AND status='completed') sales FROM feria_stalls s LEFT JOIN feria_users u ON u.stall_id=s.id ORDER BY s.id DESC") };
  }
  if (path === 'admin/stalls' && m === 'POST') {
    await need(req, db, 'admin');
    const f = stallFields(b), e = email(b.email), h = await hashPassword(pass(b.password));
    const res = await db.batch([
      stmt(db, 'INSERT INTO feria_stalls(name,slug,description,category,location,phone) VALUES(?,?,?,?,?,?)', ...f),
      stmt(db, "INSERT INTO feria_users(email,password,role,stall_id) VALUES(?,?,'vendor',last_insert_rowid())", e, h),
    ]);
    return { status: 201, body: { id: res[0].meta.last_row_id } };
  }
  if ((mt = path.match(/^admin\/stalls\/(\d+)$/)) && m === 'PATCH') {
    await need(req, db, 'admin');
    const id = Number(mt[1]);
    if (!await first(db, 'SELECT id FROM feria_stalls WHERE id=?', id)) fail(404, 'Puesto inexistente.');
    const st = [];
    if (typeof b.active === 'boolean') st.push(stmt(db, 'UPDATE feria_stalls SET active=? WHERE id=?', b.active ? 1 : 0, id));
    if (b.password) {
      st.push(stmt(db, 'UPDATE feria_users SET password=? WHERE stall_id=?', await hashPassword(pass(b.password)), id));
      st.push(stmt(db, 'DELETE FROM feria_sessions WHERE user_id IN (SELECT id FROM feria_users WHERE stall_id=?)', id));
    }
    if (b.name !== undefined) st.push(stmt(db, 'UPDATE feria_stalls SET name=?,slug=?,description=?,category=?,location=?,phone=? WHERE id=?', ...stallFields(b), id));
    if (b.email !== undefined) st.push(stmt(db, 'UPDATE feria_users SET email=? WHERE stall_id=?', email(b.email), id));
    if (st.length) await db.batch(st);
    return { ok: true };
  }

  // panel del feriante
  if (path === 'vendor' && m === 'GET') {
    const s = (await need(req, db, 'vendor')).stall_id;
    return {
      stall: await first(db, 'SELECT * FROM feria_stalls WHERE id=?', s),
      products: await all(db, `SELECT id,stall_id,name,description,category,price,stock,active,created,${imageUrl()} image FROM feria_products WHERE stall_id=? ORDER BY id DESC`, s),
      orders: await orderDetails(db, s),
      movements: await all(db, 'SELECT m.*,p.name FROM feria_movements m JOIN feria_products p ON p.id=m.product_id WHERE p.stall_id=? ORDER BY m.id DESC LIMIT 150', s),
    };
  }
  if (path === 'vendor/settings' && m === 'PUT') {
    const u = await need(req, db, 'vendor');
    await run(db, 'UPDATE feria_stalls SET name=?,slug=?,description=?,category=?,location=?,phone=? WHERE id=?', ...stallFields(b), u.stall_id);
    return { ok: true };
  }
  if (path === 'password' && m === 'PUT') {
    const u = await need(req, db);
    const old = await first(db, 'SELECT password FROM feria_users WHERE id=?', u.id);
    if (!await checkPassword(str(b.current, 128, true), old.password)) fail(400, 'Contraseña actual incorrecta.');
    await db.batch([
      stmt(db, 'UPDATE feria_users SET password=? WHERE id=?', await hashPassword(pass(b.password)), u.id),
      stmt(db, 'DELETE FROM feria_sessions WHERE user_id=? AND token<>?', u.id, await sha256(cookieOf(req))),
    ]);
    return { ok: true };
  }
  if (path === 'vendor/products' && m === 'POST') {
    const u = await need(req, db, 'vendor'), f = productFields(b);
    const res = await db.batch([
      stmt(db, 'INSERT INTO feria_products(stall_id,name,description,category,price,stock,image,active) VALUES(?,?,?,?,?,?,?,?)', u.stall_id, ...f),
      stmt(db, "INSERT INTO feria_movements(product_id,delta,reason) SELECT last_insert_rowid(),?,'Stock inicial' WHERE ?>0", f[4], f[4]),
    ]);
    return { status: 201, body: { id: res[0].meta.last_row_id } };
  }
  if ((mt = path.match(/^vendor\/products\/(\d+)$/)) && ['PUT', 'DELETE'].includes(m)) {
    const u = await need(req, db, 'vendor'), id = Number(mt[1]);
    const old = await first(db, 'SELECT * FROM feria_products WHERE id=? AND stall_id=?', id, u.stall_id);
    if (!old) fail(404, 'Producto inexistente.');
    if (m === 'DELETE') { await run(db, 'UPDATE feria_products SET active=0 WHERE id=?', id); return { ok: true }; }
    const f = productFields(b, old.image);
    if (b.expectedStock !== old.stock) fail(409, 'El stock cambió. Actualizá la página antes de editar.');
    const res = await db.batch([
      stmt(db, 'UPDATE feria_products SET name=?,description=?,category=?,price=?,stock=?,image=?,active=? WHERE id=? AND stall_id=? AND stock=?', ...f, id, u.stall_id, old.stock),
      stmt(db, "INSERT INTO feria_movements(product_id,delta,reason) SELECT ?,?,'Ajuste manual' WHERE changes()>0 AND ?<>0", id, f[4] - old.stock, f[4] - old.stock),
    ]);
    if (!res[0].meta.changes) fail(409, 'El stock cambió. Actualizá la página antes de editar.');
    return { ok: true };
  }
  if ((mt = path.match(/^vendor\/orders\/(\d+)$/)) && m === 'PATCH') {
    const u = await need(req, db, 'vendor');
    await changeOrder(db, u.stall_id, Number(mt[1]), b.status);
    return { ok: true };
  }
  fail(404, 'Ruta no encontrada.');
}

async function serveImage(req, db, id) {
  const r = await first(db, 'SELECT p.image,p.active,s.active sa,p.stall_id FROM feria_products p JOIN feria_stalls s ON s.id=p.stall_id WHERE p.id=?', id);
  const x = r && r.image.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/=]+)$/);
  if (!x) fail(404, 'Imagen inexistente.');
  let cache = 'public, max-age=3600';
  if (!(r.active && r.sa)) {
    const u = await user(req, db);
    if (!u || (u.role !== 'admin' && u.stall_id !== r.stall_id)) fail(404, 'Imagen inexistente.');
    cache = 'private, no-store';
  }
  const bin = atob(x[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { raw: new Response(bytes, { headers: { 'Content-Type': x[1], 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } }) };
}

// Punto de entrada: devuelve siempre una Response.
export async function feriaApi(request, env, url) {
  const base = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };
  try {
    const out = await route(request, env, url, url.pathname.slice('/feria-api/'.length).replace(/\/$/, ''));
    if (out.raw) return out.raw;
    const wrapped = 'body' in out;
    return new Response(JSON.stringify(wrapped ? out.body : out), { status: out.status || 200, headers: { ...base, ...(out.headers || {}) } });
  } catch (e) {
    const unique = /UNIQUE/i.test(String(e.message));
    if (!(e instanceof HttpError) && !unique) console.error(e);
    const status = e instanceof HttpError ? e.status : unique ? 409 : 500;
    const error = e instanceof HttpError ? e.message : unique ? 'El correo o la dirección ya están en uso.' : 'Ocurrió un error interno.';
    return new Response(JSON.stringify({ error }), { status, headers: base });
  }
}

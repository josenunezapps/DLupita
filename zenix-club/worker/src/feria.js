// Feria Abierta v2 · API (rutas /feria-api/*) dentro del Worker zenix-club. Tablas feria_* (ver feria.sql).
// La interfaz está en ../feria/ y se sirve como asset en /feria/.
//
// Públicas:  GET catalog · img/:id · me     POST login · logout · invite · activate · checkout · orders · orders/cancel · join
// Feriante:  GET vendor · vendor/pulse      PUT vendor/stall · vendor/products/:id · password
//            POST vendor/products · vendor/list · vendor/stock · vendor/prices · vendor/sales · vendor/sales/:id/void
//                 vendor/close · vendor/read      PATCH vendor/orders/:id      DELETE vendor/products/:id
// Admin:     GET admin   POST admin/stalls · admin/stalls/:id/invite · admin/fees · admin/notices
//            PATCH admin/stalls/:id · admin/products/:id   DELETE admin/notices/:id   PUT admin/config
// El administrador NO tiene acceso a la caja ni a los teléfonos de los clientes de cada feriante.

const SESSION_MS = 60 * 86400000, INVITE_MS = 30 * 86400000;
const COOKIE = 'feria_session', COOKIE_PATH = '/feria-api';
const PAYS = ['Efectivo', 'Transferencia', 'QR'];
export const DEFAULTS = {
  name: 'Feria Abierta', days: '', hours: '', place: '', fee: 0, showSales: false, spots: 100,
  categories: ['Miel y dulces', 'Quesos y fiambres', 'Panadería', 'Verduras y huevos', 'Cerámica', 'Tejidos', 'Madera y cuero', 'Velas y jabones', 'Joyería', 'Plantas', 'Otros'],
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

// ---------- validaciones ----------
function str(v, max, label = '') {
  v = typeof v === 'string' ? v.trim() : '';
  if (label && !v) fail(400, `Falta completar: ${label}.`);
  if (v.length > max) fail(400, `Texto demasiado largo${label ? ' en ' + label : ''} (máximo ${max}).`);
  return v;
}
function int(v, min, max, label = 'el número') {
  if (!Number.isSafeInteger(v) || v < min || v > max) fail(400, `Revisá ${label}.`);
  return v;
}
const oneOf = (v, list, msg) => (list.includes(v) ? v : fail(400, msg));
// Se guardan los últimos 10 dígitos (código de área + número) para que dé igual escribir +54 9, 0 o espacios.
const digits = v => String(v ?? '').replace(/\D/g, '').slice(-10);
function phone(v) { const d = digits(v); if (d.length < 8) fail(400, 'Revisá el teléfono: poné código de área y número.'); return d; }
function photo(v) {
  if (typeof v !== 'string' || v.length > 700000 || !/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v)) fail(400, 'No se pudo usar esa foto.');
  return v;
}
function newKey(v) { if (typeof v !== 'string' || !/^[a-zA-Z0-9-]{16,64}$/.test(v)) fail(400, 'Datos inválidos.'); return v; }
function secret(v, role) {
  if (role === 'admin') { if (typeof v !== 'string' || v.length < 10 || v.length > 128) fail(400, 'La contraseña tiene que tener al menos 10 caracteres.'); return v; }
  if (typeof v !== 'string' || !/^\d{6}$/.test(v)) fail(400, 'La clave tiene que ser de 6 números.');
  if (/^(\d)\1{5}$/.test(v) || '01234567890'.includes(v) || '09876543210'.includes(v)) fail(400, 'Esa clave es muy fácil de adivinar. Elegí otra.');
  return v;
}

// ---------- claves y tokens ----------
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], h => parseInt(h, 16));
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const shortCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map(x => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join('');
async function pbkdf2(pw, salt, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
export async function hashPassword(pw, iter = 100000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iter}$${hex(salt)}$${await pbkdf2(pw, salt, iter)}`;
}
async function checkPassword(pw, stored) {
  const [kind, iter, salt, h] = String(stored).split('$');
  if (kind !== 'pbkdf2' || !h) return false;
  const got = await pbkdf2(pw, unhex(salt), Number(iter));
  let diff = got.length ^ h.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ h.charCodeAt(i);
  return diff === 0;
}
let dummy;
const dummyHash = () => (dummy ??= hashPassword('clave-falsa-para-igualar-tiempos'));

// ---------- base ----------
const q = (db, sql, ...a) => db.prepare(sql).bind(...a);
const first = (db, sql, ...a) => q(db, sql, ...a).first();
const all = async (db, sql, ...a) => (await q(db, sql, ...a).all()).results;
const run = (db, sql, ...a) => q(db, sql, ...a).run();
const isStock = e => /CHECK/i.test(String(e.message));

async function limit(db, key, max, ms) {
  const now = Date.now();
  const r = await first(db, 'INSERT INTO feria_attempts(key,count,reset) VALUES(?1,1,?2) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset<?3 THEN 1 ELSE count+1 END,reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING count', key, now + ms, now);
  if (r.count > max) fail(429, 'Demasiados intentos. Probá de nuevo en un rato.');
}
async function config(db) {
  const r = await first(db, "SELECT value FROM feria_config WHERE key='feria'");
  return { ...DEFAULTS, ...(r ? JSON.parse(r.value) : {}) };
}
const month = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7); // hora argentina

// ---------- sesión ----------
const cookieOf = req => ((req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})')) || [])[1] || '';
async function user(req, db) {
  const t = cookieOf(req);
  return t ? first(db, 'SELECT u.id,u.login,u.role,u.stall_id FROM feria_sessions s JOIN feria_users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', await sha256(t), Date.now()) : null;
}
async function need(req, db, role) {
  const u = await user(req, db);
  if (!u) fail(401, 'Tenés que ingresar.');
  if (role && u.role !== role) fail(403, 'No tenés permiso para eso.');
  return u;
}
const setCookie = (value, age) => `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=${age}`;
async function openSession(db, u) {
  const token = randHex(32);
  await run(db, 'INSERT INTO feria_sessions(token,user_id,expires) VALUES(?,?,?)', await sha256(token), u.id, Date.now() + SESSION_MS);
  return { body: { user: { role: u.role } }, headers: { 'Set-Cookie': setCookie(token, SESSION_MS / 1000) } };
}
async function invite(db, userId) {
  const token = randHex(16);
  await run(db, 'INSERT INTO feria_invites(token,user_id,expires) VALUES(?1,?2,?3) ON CONFLICT(user_id) DO UPDATE SET token=?1,expires=?3', await sha256(token), userId, Date.now() + INVITE_MS);
  return token;
}
const findInvite = async (db, token) => (await first(db, 'SELECT u.id,u.role,u.login,s.name FROM feria_invites i JOIN feria_users u ON u.id=i.user_id LEFT JOIN feria_stalls s ON s.id=u.stall_id WHERE i.token=? AND i.expires>?', await sha256(str(token, 64, 'enlace')), Date.now()))
  || fail(404, 'Este enlace ya se usó o venció. Pedile uno nuevo a la organización.');

// ---------- cuentas ----------
const promoPrice = p => (p.promo ? Math.round(p.price * (100 - p.promo) / 1000) * 10 : p.price);
const lineTotal = (price, qty, unit) => (unit === 'kg' ? Math.round(price * qty / 1000) : price * qty);

// Lee los renglones pedidos, valida pertenencia y arma los datos definitivos (los precios siempre salen de la base).
async function lines(db, items, { stall, open } = {}) {
  if (!Array.isArray(items) || !items.length || items.length > 40) fail(400, 'No hay productos cargados.');
  const want = new Map();
  for (const i of items) {
    const v = int(i?.v, 1, 1e12), n = int(i?.q, 1, 1e6, 'las cantidades');
    want.set(v, (want.get(v) || 0) + n);
  }
  const ids = [...want.keys()];
  const rows = await all(db, `SELECT v.id v,v.name variant,v.stock,v.active,p.id p,p.stall_id,p.name,p.price,p.cost,p.unit,p.promo,p.visible,p.blocked,p.deleted,s.status,s.mode,s.name stall,s.number FROM feria_variants v JOIN feria_products p ON p.id=v.product_id JOIN feria_stalls s ON s.id=p.stall_id WHERE v.id IN (${ids.map(() => '?').join()})`, ...ids);
  return ids.map(id => {
    const r = rows.find(x => x.v === id), n = want.get(id);
    if (!r || r.deleted || !r.active || (stall && r.stall_id !== stall) || (open && (!r.visible || r.blocked || r.status !== 'active' || r.mode === 'show'))) fail(409, `${r?.name || 'Un producto'} ya no está disponible.`);
    if (r.stock < n) fail(409, r.stock ? `Queda menos stock de ${r.name}. Revisá la cantidad.` : `${r.name} se agotó.`);
    const price = promoPrice(r);
    return { ...r, q: n, price, total: lineTotal(price, n, r.unit) };
  });
}
const label = l => l.name + (l.variant ? ` (${l.variant})` : '');
const takeStock = (db, l, stall, reason, now) => [
  q(db, 'UPDATE feria_variants SET stock=stock-? WHERE id=?', l.q, l.v),
  q(db, 'INSERT INTO feria_movements(stall_id,variant_id,name,unit,delta,reason,created) VALUES(?,?,?,?,?,?,?)', stall, l.v, label(l), l.unit, -l.q, reason, now),
];

async function checkout(db, b) {
  const customer = str(b.customer, 80, 'tu nombre'), tel = phone(b.phone), note = str(b.note, 300), key = newKey(b.key);
  const show = sql => all(db, `SELECT o.token,o.code,o.total,o.transfer,s.name stall,s.number,CASE WHEN o.transfer=1 THEN s.alias ELSE '' END alias FROM feria_orders o JOIN feria_stalls s ON s.id=o.stall_id WHERE o.key LIKE ?`, sql);
  const again = await show(key + ':%');
  if (again.length) return again; // reintento del mismo pedido: no se duplica
  const groups = new Map();
  for (const l of await lines(db, b.items, { open: true })) groups.set(l.stall_id, [...(groups.get(l.stall_id) || []), l]);
  const st = [], now = Date.now();
  for (const [stall, ls] of groups) {
    const code = shortCode(), k = `${key}:${stall}`;
    st.push(q(db, 'INSERT INTO feria_orders(code,token,key,stall_id,customer,phone,note,total,transfer,created) VALUES(?,?,?,?,?,?,?,?,?,?)', code, randHex(16), k, stall, customer, tel, note, ls.reduce((t, l) => t + l.total, 0), ls[0].mode === 'transfer' ? 1 : 0, now));
    for (const l of ls) st.push(
      q(db, 'INSERT INTO feria_order_items(order_id,product_id,variant_id,name,variant,unit,price,cost,qty,total) SELECT id,?,?,?,?,?,?,?,?,? FROM feria_orders WHERE key=?', l.p, l.v, l.name, l.variant, l.unit, l.price, l.cost, l.q, l.total, k),
      ...takeStock(db, l, stall, 'Pedido ' + code, now));
  }
  try { await db.batch(st); } catch (e) { if (isStock(e)) fail(409, 'Alguien compró justo antes. Revisá las cantidades.'); throw e; }
  return show(key + ':%');
}

async function sell(db, stall, b) {
  const key = newKey(b.key), pay = oneOf(b.pay, PAYS, 'Elegí cómo te pagan.'), disc = int(b.discount ?? 0, 0, 90, 'el descuento');
  if (await first(db, 'SELECT id FROM feria_sales WHERE key=?', key)) return { ok: true };
  const ls = b.items?.length ? await lines(db, b.items, { stall }) : [], extra = int(b.extra ?? 0, 0, 1e9, 'el monto suelto');
  if (!ls.length && !extra) fail(400, 'No hay productos cargados.');
  const cut = n => Math.round(n * (100 - disc) / 100), total = cut(ls.reduce((t, l) => t + l.total, 0) + extra), now = Date.now();
  const st = [q(db, 'INSERT INTO feria_sales(key,stall_id,total,discount,pay,created) VALUES(?,?,?,?,?,?)', key, stall, total, disc, pay, now)];
  const item = (...a) => q(db, 'INSERT INTO feria_sale_items(sale_id,product_id,variant_id,name,variant,unit,price,cost,qty,total) SELECT id,?,?,?,?,?,?,?,?,? FROM feria_sales WHERE key=?', ...a, key);
  for (const l of ls) st.push(item(l.p, l.v, l.name, l.variant, l.unit, l.price, l.cost, l.q, cut(l.total)), ...takeStock(db, l, stall, 'Venta en el puesto', now));
  if (extra) st.push(item(null, null, 'Monto suelto', '', 'u', extra, 0, 1, cut(extra)));
  try { await db.batch(st); } catch (e) { if (isStock(e)) fail(409, 'El stock cambió. Revisá las cantidades.'); throw e; }
  return { ok: true, total };
}

// Devuelve al stock los renglones de una venta o pedido, solo si se cumple la condición (evita devolver dos veces).
const giveBack = (db, table, col, id, cond, stall, reason, now) => [
  q(db, `UPDATE feria_variants SET stock=stock+(SELECT sum(qty) FROM ${table} WHERE ${col}=?1 AND variant_id=feria_variants.id) WHERE id IN(SELECT variant_id FROM ${table} WHERE ${col}=?1) AND ${cond}`, id),
  q(db, `INSERT INTO feria_movements(stall_id,variant_id,name,unit,delta,reason,created) SELECT ?2,variant_id,name||CASE WHEN variant<>'' THEN ' ('||variant||')' ELSE '' END,unit,qty,?3,?4 FROM ${table} WHERE ${col}=?1 AND variant_id IS NOT NULL AND ${cond}`, id, stall, reason, now),
];
async function cancelOrder(db, o, by) {
  const cond = "(SELECT status FROM feria_orders WHERE id=?1) IN('new','ready')";
  const r = await db.batch([...giveBack(db, 'feria_order_items', 'order_id', o.id, cond, o.stall_id, `Pedido ${o.code} cancelado${by}`, Date.now()), q(db, "UPDATE feria_orders SET status='cancelled' WHERE id=? AND status IN('new','ready')", o.id)]);
  if (!r.at(-1).meta.changes) fail(409, 'Ese pedido ya cambió de estado.');
}
async function patchOrder(db, stall, id, b) {
  const o = await first(db, 'SELECT * FROM feria_orders WHERE id=? AND stall_id=?', id, stall) || fail(404, 'No encontramos ese pedido.');
  if (typeof b.paid === 'boolean') { await run(db, 'UPDATE feria_orders SET paid=? WHERE id=?', b.paid ? 1 : 0, id); return; }
  if (b.status === 'cancelled') return cancelOrder(db, o, '');
  if (b.status === 'ready') {
    const r = await run(db, "UPDATE feria_orders SET status='ready' WHERE id=? AND status='new'", id);
    if (!r.meta.changes) fail(409, 'Ese pedido ya cambió de estado.');
    return;
  }
  if (b.status !== 'done') fail(400, 'Estado inválido.');
  const pay = oneOf(b.pay, PAYS, 'Elegí cómo te pagan.'), key = 'order-' + id;
  const r = await db.batch([
    q(db, "INSERT INTO feria_sales(key,stall_id,order_id,total,pay,created) SELECT ?,stall_id,id,total,?,? FROM feria_orders WHERE id=? AND status IN('new','ready')", key, pay, Date.now(), id),
    q(db, "INSERT INTO feria_sale_items(sale_id,product_id,variant_id,name,variant,unit,price,cost,qty,total) SELECT s.id,i.product_id,i.variant_id,i.name,i.variant,i.unit,i.price,i.cost,i.qty,i.total FROM feria_order_items i JOIN feria_sales s ON s.key=? JOIN feria_orders o ON o.id=i.order_id WHERE i.order_id=? AND o.status IN('new','ready')", key, id),
    q(db, "UPDATE feria_orders SET status='done',paid=1 WHERE id=? AND status IN('new','ready')", id),
  ]);
  if (!r.at(-1).meta.changes) fail(409, 'Ese pedido ya cambió de estado.');
}

// ---------- productos ----------
function product(b) {
  const unit = oneOf(b.unit ?? 'u', ['u', 'kg'], 'Unidad inválida.');
  const raw = Array.isArray(b.variants) && b.variants.length ? b.variants : fail(400, 'Falta el stock.');
  if (raw.length > 12) fail(400, 'Hasta 12 talles o colores por producto.');
  const seen = new Set();
  const variants = raw.map(v => {
    const name = str(v?.name, 30);
    if (raw.length > 1 && !name) fail(400, 'Ponele nombre a cada talle o color.');
    if (seen.has(name.toLowerCase())) fail(400, `“${name}” está repetido.`);
    seen.add(name.toLowerCase());
    return { id: v.id ? int(v.id, 1, 1e12) : 0, name, stock: int(v.stock, 0, 1e6, 'el stock'), was: int(v.was ?? 0, 0, 1e6) };
  });
  return {
    f: [str(b.name, 80, 'nombre'), str(b.description, 500), int(b.price, 0, 1e9, 'el precio'), int(b.cost ?? 0, 0, 1e9, 'el costo'), unit, b.single ? 1 : 0, int(b.low ?? 3, 0, 1e6, 'el aviso de stock'), int(b.promo ?? 0, 0, 90, 'la promo (de 0 a 90)'), b.visible === false ? 0 : 1],
    unit, variants, image: b.image === undefined ? undefined : b.image ? photo(b.image) : '',
  };
}
async function addProduct(db, stall, b) {
  const p = product(b), now = Date.now();
  const { n } = await first(db, 'SELECT count(*) n FROM feria_products WHERE stall_id=? AND deleted=0', stall);
  if (n >= 300) fail(409, 'Llegaste al máximo de 300 productos.');
  const r = await db.batch([q(db, 'INSERT INTO feria_products(stall_id,name,description,price,cost,unit,single,low,promo,visible,img,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', stall, ...p.f, p.image ? now : 0, now)]);
  const id = r[0].meta.last_row_id;
  const st = p.variants.map(v => q(db, 'INSERT INTO feria_variants(product_id,name,stock) VALUES(?,?,?)', id, v.name, v.stock));
  if (p.image) st.push(q(db, 'INSERT INTO feria_images(product_id,data) VALUES(?,?)', id, p.image));
  await db.batch(st);
  return id;
}
async function saveProduct(db, stall, id, b) {
  const p = product(b), now = Date.now();
  const old = await first(db, 'SELECT unit FROM feria_products WHERE id=? AND stall_id=? AND deleted=0', id, stall) || fail(404, 'No encontramos ese producto.');
  const had = await all(db, 'SELECT id FROM feria_variants WHERE product_id=? AND active=1', id);
  const st = [q(db, 'UPDATE feria_products SET name=?,description=?,price=?,cost=?,unit=?,single=?,low=?,promo=?,visible=? WHERE id=?', ...p.f, id)];
  const mv = (vid, name, delta) => q(db, "INSERT INTO feria_movements(stall_id,variant_id,name,unit,delta,reason,created) VALUES(?,?,?,?,?,'Carga de stock',?)", stall, vid, p.f[0] + (name ? ` (${name})` : ''), p.unit, delta, now);
  for (const v of p.variants) {
    if (v.id && had.some(h => h.id === v.id)) {
      // Se guarda la diferencia, no el número: si se vendió algo mientras editaba, no se pisa.
      const d = v.stock - v.was;
      if (old.unit !== p.unit) st.push(q(db, 'UPDATE feria_variants SET name=?,stock=? WHERE id=?', v.name, v.stock, v.id));
      else st.push(q(db, 'UPDATE feria_variants SET name=?,stock=max(0,stock+?) WHERE id=?', v.name, d, v.id));
      if (d) st.push(mv(v.id, v.name, d));
    } else st.push(q(db, 'INSERT INTO feria_variants(product_id,name,stock) VALUES(?,?,?)', id, v.name, v.stock));
  }
  for (const h of had) if (!p.variants.some(v => v.id === h.id)) st.push(q(db, 'UPDATE feria_variants SET active=0 WHERE id=?', h.id));
  if (p.image !== undefined) st.push(q(db, 'DELETE FROM feria_images WHERE product_id=?', id), q(db, 'UPDATE feria_products SET img=? WHERE id=?', p.image ? now : 0, id));
  if (p.image) st.push(q(db, 'INSERT INTO feria_images(product_id,data) VALUES(?,?)', id, p.image));
  await db.batch(st);
}
const joinBy = (rows, kids, key, name) => { const m = new Map(rows.map(r => [r.id, (r[name] = [], r)])); for (const { [key]: k, ...x } of kids) m.get(k)?.[name].push(x); return rows; };

async function vendorData(db, stall) {
  const [products, variants, orders, oi, sales, si, moves, closings, notices, stallRow, cfg, fee] = await Promise.all([
    all(db, 'SELECT id,name,description,price,cost,unit,single,low,promo,visible,blocked,img,(SELECT coalesce(sum(i.qty),0) FROM feria_sale_items i WHERE i.product_id=feria_products.id AND i.sale_id>(SELECT coalesce(max(id),0)-300 FROM feria_sales)) sold FROM feria_products WHERE stall_id=? AND deleted=0 ORDER BY id DESC', stall),
    all(db, 'SELECT v.product_id,v.id,v.name,v.stock FROM feria_variants v JOIN feria_products p ON p.id=v.product_id WHERE p.stall_id=? AND p.deleted=0 AND v.active=1 ORDER BY v.id', stall),
    all(db, 'SELECT id,code,customer,phone,note,total,status,transfer,paid,created FROM feria_orders WHERE stall_id=? ORDER BY id DESC LIMIT 150', stall),
    all(db, 'SELECT i.order_id,i.name,i.variant,i.unit,i.qty,i.total FROM feria_order_items i WHERE i.order_id IN(SELECT id FROM feria_orders WHERE stall_id=? ORDER BY id DESC LIMIT 150)', stall),
    all(db, 'SELECT id,order_id,total,pay,created FROM feria_sales WHERE stall_id=? AND closing_id IS NULL AND voided=0 ORDER BY id DESC LIMIT 400', stall),
    all(db, 'SELECT i.sale_id,i.name,i.variant,i.unit,i.qty,i.cost,i.total FROM feria_sale_items i JOIN feria_sales s ON s.id=i.sale_id WHERE s.stall_id=? AND s.closing_id IS NULL AND s.voided=0', stall),
    all(db, 'SELECT name,unit,delta,reason,created FROM feria_movements WHERE stall_id=? ORDER BY id DESC LIMIT 40', stall),
    all(db, 'SELECT total,profit,count,created FROM feria_closings WHERE stall_id=? ORDER BY id DESC LIMIT 8', stall),
    all(db, 'SELECT id,text FROM feria_notices n WHERE created>? AND NOT EXISTS(SELECT 1 FROM feria_reads r WHERE r.notice_id=n.id AND r.stall_id=?) ORDER BY id DESC LIMIT 5', Date.now() - 30 * 86400000, stall),
    first(db, 'SELECT id,number,name,owner,phone,category,description,mode,alias,status FROM feria_stalls WHERE id=?', stall),
    config(db),
    first(db, 'SELECT 1 ok FROM feria_fees WHERE stall_id=? AND month=?', stall, month()),
  ]);
  joinBy(products, variants, 'product_id', 'variants'); joinBy(orders, oi, 'order_id', 'items'); joinBy(sales, si, 'sale_id', 'items');
  return { stall: stallRow, products, orders, sales, moves, closings, notices, fee: { amount: cfg.fee, paid: !!fee }, cfg };
}

async function catalog(db) {
  const [cfg, stalls, products, variants, notices] = await Promise.all([
    config(db),
    all(db, "SELECT id,number,name,category,description,mode,CASE WHEN mode='show' THEN phone ELSE '' END phone FROM feria_stalls WHERE status='active' ORDER BY number IS NULL,number"),
    all(db, "SELECT p.id,p.stall_id stall,p.name,p.description,p.price,p.unit,p.single,p.promo,p.img FROM feria_products p JOIN feria_stalls s ON s.id=p.stall_id WHERE p.visible=1 AND p.blocked=0 AND p.deleted=0 AND s.status='active' ORDER BY p.id DESC"),
    all(db, "SELECT v.product_id,v.id,v.name,v.stock FROM feria_variants v JOIN feria_products p ON p.id=v.product_id JOIN feria_stalls s ON s.id=p.stall_id WHERE v.active=1 AND p.visible=1 AND p.blocked=0 AND p.deleted=0 AND s.status='active' ORDER BY v.id"),
    all(db, 'SELECT id,text FROM feria_notices WHERE public=1 AND created>? ORDER BY id DESC LIMIT 2', Date.now() - 7 * 86400000),
  ]);
  const { fee, showSales, ...pub } = cfg;
  return { cfg: pub, stalls, products: joinBy(products, variants, 'product_id', 'variants'), notices };
}

// ---------- administración ----------
async function newStall(db, b, cfg, status = 'active') {
  const now = Date.now(), tel = phone(b.phone), number = b.number ? int(b.number, 1, cfg.spots, `el número de puesto (1 a ${cfg.spots})`) : null;
  const cat = cfg.categories.find(c => c.toLowerCase() === str(b.category, 40).toLowerCase()) || 'Otros';
  try {
    const r = await db.batch([
      q(db, 'INSERT INTO feria_stalls(number,name,owner,phone,category,status,created) VALUES(?,?,?,?,?,?,?)', number, str(b.name, 60, 'nombre del puesto'), str(b.owner, 60), tel, cat, status, now),
      q(db, "INSERT INTO feria_users(login,role,stall_id) VALUES(?,'vendor',last_insert_rowid())", tel),
    ]);
    return { stall: r[0].meta.last_row_id, user: r[1].meta.last_row_id };
  } catch (e) { dup(e); }
}
function dup(e) {
  const m = String(e.message);
  if (/UNIQUE.*login/i.test(m)) fail(409, 'Ese teléfono ya está registrado.');
  if (/UNIQUE.*number/i.test(m)) fail(409, 'Ese número de puesto ya está ocupado.');
  throw e;
}

// ---------- rutas ----------
async function route(req, env, url, path) {
  const db = env.DB, m = req.method, is = (method, p) => m === method && path === p;
  let b, mt;
  if (m !== 'GET' && m !== 'HEAD') {
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) fail(403, 'Origen no autorizado.');
    const text = await req.text();
    if (text.length > 900000) fail(413, 'Lo que mandaste es demasiado grande.');
    try { b = text ? JSON.parse(text) : {}; } catch { fail(400, 'Datos inválidos.'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'Datos inválidos.');
  }
  const ip = req.headers.get('CF-Connecting-IP') || 'local';

  // --- públicas ---
  if (m === 'GET' && (mt = path.match(/^img\/(\d+)$/))) return serveImage(req, db, Number(mt[1]));
  if (is('GET', 'catalog')) return { body: await catalog(db), headers: { 'Cache-Control': 'public, max-age=10' } };
  if (is('GET', 'me')) { const u = await user(req, db); return { user: u && { role: u.role } }; }
  if (is('POST', 'login')) {
    const raw = str(b.login, 120, 'teléfono'), login = raw.includes('@') ? raw.toLowerCase() : digits(raw);
    await limit(db, 'login-ip:' + ip, 60, 600000);
    await limit(db, 'login:' + login, 8, 1800000);
    const u = await first(db, 'SELECT * FROM feria_users WHERE login=?', login);
    const good = typeof b.password === 'string' && b.password.length <= 128 && await checkPassword(b.password, u?.password || await dummyHash());
    if (!u?.password || !good) fail(401, 'El teléfono o la clave no coinciden.');
    await db.batch([q(db, 'DELETE FROM feria_attempts WHERE key=? OR reset<?', 'login:' + login, Date.now()), q(db, 'DELETE FROM feria_sessions WHERE expires<?', Date.now())]);
    return openSession(db, u);
  }
  if (is('POST', 'logout')) {
    if (cookieOf(req)) await run(db, 'DELETE FROM feria_sessions WHERE token=?', await sha256(cookieOf(req)));
    return { body: { ok: true }, headers: { 'Set-Cookie': setCookie('', 0) } };
  }
  if (is('POST', 'invite')) { await limit(db, 'invite:' + ip, 60, 600000); const i = await findInvite(db, b.token); return { role: i.role, name: i.name || '', login: i.login }; }
  if (is('POST', 'activate')) {
    await limit(db, 'invite:' + ip, 60, 600000);
    const i = await findInvite(db, b.token), h = await hashPassword(secret(b.password, i.role));
    await db.batch([q(db, 'UPDATE feria_users SET password=? WHERE id=?', h, i.id), q(db, 'DELETE FROM feria_invites WHERE user_id=?', i.id), q(db, 'DELETE FROM feria_sessions WHERE user_id=?', i.id)]);
    return openSession(db, i);
  }
  if (is('POST', 'checkout')) { await limit(db, 'checkout:' + ip, 40, 600000); return { orders: await checkout(db, b) }; }
  if (is('POST', 'orders')) {
    const t = (Array.isArray(b.tokens) ? b.tokens : []).filter(x => /^[a-f0-9]{32}$/.test(x)).slice(0, 30);
    if (!t.length) return { orders: [] };
    const o = await all(db, `SELECT o.id,o.token,o.code,o.total,o.status,o.transfer,o.paid,o.created,s.name stall,s.number,s.phone,CASE WHEN o.transfer=1 THEN s.alias ELSE '' END alias FROM feria_orders o JOIN feria_stalls s ON s.id=o.stall_id WHERE o.token IN(${t.map(() => '?').join()}) ORDER BY o.id DESC`, ...t);
    if (!o.length) return { orders: [] };
    return { orders: joinBy(o, await all(db, `SELECT order_id,name,variant,unit,qty,total FROM feria_order_items WHERE order_id IN(${o.map(() => '?').join()})`, ...o.map(x => x.id)), 'order_id', 'items') };
  }
  if (is('POST', 'orders/cancel')) {
    const o = await first(db, 'SELECT * FROM feria_orders WHERE token=?', str(b.token, 64, 'pedido')) || fail(404, 'No encontramos ese pedido.');
    if (o.status !== 'new' || o.paid) fail(409, 'El puesto ya lo preparó o ya está pago. Hablá con el feriante para cancelarlo.');
    await cancelOrder(db, o, ' por el cliente');
    return { ok: true };
  }
  if (is('POST', 'join')) {
    await limit(db, 'join:' + ip, 5, 3600000);
    await newStall(db, { ...b, number: null, owner: str(b.owner, 60, 'tu nombre') }, await config(db), 'pending');
    return { ok: true };
  }
  if (is('PUT', 'password')) {
    const u = await need(req, db), old = await first(db, 'SELECT password FROM feria_users WHERE id=?', u.id);
    await limit(db, 'password:' + u.id, 10, 1800000);
    if (!await checkPassword(str(b.current, 128, 'clave actual'), old.password)) fail(400, 'La clave actual no es correcta.');
    await db.batch([q(db, 'UPDATE feria_users SET password=? WHERE id=?', await hashPassword(secret(b.password, u.role)), u.id), q(db, 'DELETE FROM feria_sessions WHERE user_id=? AND token<>?', u.id, await sha256(cookieOf(req)))]);
    return { ok: true };
  }

  // --- feriante ---
  if (path === 'vendor' || path.startsWith('vendor/')) {
    const s = (await need(req, db, 'vendor')).stall_id;
    if (is('GET', 'vendor')) return vendorData(db, s);
    if (is('GET', 'vendor/pulse')) return first(db, "SELECT coalesce(max(id),0) last,coalesce(sum(status='new'),0) fresh,coalesce(sum(status='cancelled'),0) off FROM feria_orders WHERE stall_id=?", s);
    if (is('PUT', 'vendor/stall')) {
      const alias = str(b.alias, 60), mode = oneOf(b.mode, ['show', 'reserve', 'transfer'], 'Elegí cómo querés vender.');
      if (mode === 'transfer' && !/^[A-Za-z0-9.-]{6,22}$/.test(alias)) fail(400, 'Para cobrar por transferencia poné tu alias o CVU (sin espacios).');
      await run(db, 'UPDATE feria_stalls SET name=?,description=?,mode=?,alias=? WHERE id=?', str(b.name, 60, 'nombre del puesto'), str(b.description, 300), mode, alias, s);
      return { ok: true };
    }
    if (is('POST', 'vendor/products')) return { id: await addProduct(db, s, b) };
    if (is('POST', 'vendor/list')) {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 60) fail(400, 'Cargá entre 1 y 60 productos por vez.');
      const list = b.items.map(i => ({ name: i?.name, price: i?.price, unit: i?.unit, variants: [{ name: '', stock: i?.stock }] }));
      list.forEach(product); // valida todo antes de guardar el primero
      for (const i of list) await addProduct(db, s, i);
      return { added: list.length };
    }
    if ((mt = path.match(/^vendor\/products\/(\d+)$/))) {
      if (m === 'PUT') { await saveProduct(db, s, Number(mt[1]), b); return { ok: true }; }
      if (m === 'DELETE') { const r = await run(db, 'UPDATE feria_products SET deleted=1 WHERE id=? AND stall_id=?', Number(mt[1]), s); if (!r.meta.changes) fail(404, 'No encontramos ese producto.'); return { ok: true }; }
    }
    if (is('POST', 'vendor/stock')) {
      const d = int(b.delta, -1e6, 1e6, 'la cantidad');
      const v = await first(db, 'SELECT v.id,v.name variant,p.name,p.unit FROM feria_variants v JOIN feria_products p ON p.id=v.product_id WHERE v.id=? AND p.stall_id=? AND p.deleted=0', int(b.v, 1, 1e12), s) || fail(404, 'No encontramos ese producto.');
      try { await db.batch([q(db, 'UPDATE feria_variants SET stock=stock+? WHERE id=?', d, v.id), q(db, "INSERT INTO feria_movements(stall_id,variant_id,name,unit,delta,reason,created) VALUES(?,?,?,?,?,'Ajuste',?)", s, v.id, label(v), v.unit, d, Date.now())]); }
      catch (e) { if (isStock(e)) fail(409, 'No queda stock para descontar.'); throw e; }
      return { stock: (await first(db, 'SELECT stock FROM feria_variants WHERE id=?', v.id)).stock };
    }
    if (is('POST', 'vendor/prices')) {
      const p = int(b.percent, -80, 300, 'el porcentaje');
      await run(db, 'UPDATE feria_products SET price=max(50,CAST(round(price*(100+?)/5000.0) AS INTEGER)*50) WHERE stall_id=? AND deleted=0 AND price>0', p, s);
      return { ok: true };
    }
    if (is('POST', 'vendor/sales')) return sell(db, s, b);
    if (m === 'POST' && (mt = path.match(/^vendor\/sales\/(\d+)\/void$/))) {
      const id = Number(mt[1]);
      if (!await first(db, 'SELECT id FROM feria_sales WHERE id=? AND stall_id=? AND closing_id IS NULL', id, s)) fail(404, 'Esa venta no se puede anular porque la caja ya se cerró.');
      const cond = '(SELECT voided FROM feria_sales WHERE id=?1)=0';
      const r = await db.batch([...giveBack(db, 'feria_sale_items', 'sale_id', id, cond, s, 'Venta anulada', Date.now()), q(db, "UPDATE feria_orders SET status='cancelled' WHERE id=(SELECT order_id FROM feria_sales WHERE id=?)", id), q(db, 'UPDATE feria_sales SET voided=1 WHERE id=? AND voided=0', id)]);
      if (!r.at(-1).meta.changes) fail(409, 'Esa venta ya estaba anulada.');
      return { ok: true };
    }
    if (is('POST', 'vendor/close')) {
      const r = await db.batch([
        q(db, 'INSERT INTO feria_closings(stall_id,total,profit,count,created) SELECT ?1,sum(total),sum(total)-coalesce((SELECT sum(CASE WHEN i.unit=\'kg\' THEN i.cost*i.qty/1000 ELSE i.cost*i.qty END) FROM feria_sale_items i JOIN feria_sales x ON x.id=i.sale_id WHERE x.stall_id=?1 AND x.closing_id IS NULL AND x.voided=0),0),count(*),?2 FROM feria_sales WHERE stall_id=?1 AND closing_id IS NULL AND voided=0 HAVING count(*)>0', s, Date.now()),
        q(db, 'UPDATE feria_sales SET closing_id=(SELECT max(id) FROM feria_closings WHERE stall_id=?1) WHERE stall_id=?1 AND closing_id IS NULL AND voided=0', s),
      ]);
      if (!r[0].meta.changes) fail(409, 'No hay ventas para cerrar.');
      return { ok: true };
    }
    if (is('POST', 'vendor/read')) { await run(db, 'INSERT OR IGNORE INTO feria_reads(notice_id,stall_id) VALUES(?,?)', int(b.id, 1, 1e12), s); return { ok: true }; }
    if (m === 'PATCH' && (mt = path.match(/^vendor\/orders\/(\d+)$/))) { await patchOrder(db, s, Number(mt[1]), b); return { ok: true }; }
  }

  // --- administración general ---
  if (path === 'admin' || path.startsWith('admin/')) {
    await need(req, db, 'admin');
    const cfg = await config(db);
    if (is('GET', 'admin')) {
      const [stalls, products, orders, notices, days] = await Promise.all([
        all(db, "SELECT s.id,s.number,s.name,s.owner,s.phone,s.category,s.mode,s.status,u.password<>'' ready,(SELECT count(*) FROM feria_products p WHERE p.stall_id=s.id AND p.deleted=0) products,EXISTS(SELECT 1 FROM feria_fees f WHERE f.stall_id=s.id AND f.month=?) paid" + (cfg.showSales ? ',(SELECT coalesce(sum(total),0) FROM feria_sales x WHERE x.stall_id=s.id AND x.closing_id IS NULL AND x.voided=0) sales' : '') + ' FROM feria_stalls s JOIN feria_users u ON u.stall_id=s.id ORDER BY s.number IS NULL DESC,s.number', month()),
        all(db, 'SELECT p.id,p.stall_id stall,p.name,p.price,p.unit,p.visible,p.blocked,p.img,(SELECT coalesce(sum(stock),0) FROM feria_variants v WHERE v.product_id=p.id AND v.active=1) stock FROM feria_products p WHERE p.deleted=0 ORDER BY p.id DESC'),
        all(db, "SELECT code,stall_id stall,status,created FROM feria_orders WHERE status IN('new','ready') ORDER BY id LIMIT 200"),
        all(db, 'SELECT id,text,public,created,(SELECT count(*) FROM feria_reads r WHERE r.notice_id=n.id) reads FROM feria_notices n ORDER BY id DESC LIMIT 20'),
        cfg.showSales ? all(db, "SELECT strftime('%Y-%m-%d',created/1000-10800,'unixepoch') day,sum(total) total FROM feria_sales WHERE voided=0 AND created>? GROUP BY day ORDER BY day", Date.now() - 45 * 86400000) : [],
      ]);
      return { cfg, stalls, products, orders, notices, days };
    }
    if (is('POST', 'admin/stalls')) {
      const list = Array.isArray(b.list) ? b.list : [b];
      if (!list.length || list.length > 40) fail(400, 'Cargá hasta 40 feriantes por vez.');
      const done = [];
      for (const i of list) {
        try { const r = await newStall(db, i, cfg); done.push({ id: r.stall, name: i.name, phone: digits(i.phone), token: await invite(db, r.user) }); }
        catch (e) { if (list.length === 1 || !(e instanceof HttpError)) throw e; done.push({ name: String(i?.name || 'Sin nombre').slice(0, 60), error: e.message }); }
      }
      return { list: done };
    }
    if (m === 'POST' && (mt = path.match(/^admin\/stalls\/(\d+)\/invite$/))) {
      const u = await first(db, 'SELECT u.id,s.name,s.phone FROM feria_users u JOIN feria_stalls s ON s.id=u.stall_id WHERE s.id=?', Number(mt[1])) || fail(404, 'No encontramos ese puesto.');
      return { list: [{ name: u.name, phone: u.phone, token: await invite(db, u.id) }] };
    }
    if (m === 'PATCH' && (mt = path.match(/^admin\/stalls\/(\d+)$/))) {
      const id = Number(mt[1]), tel = phone(b.phone), status = oneOf(b.status, ['pending', 'active', 'paused'], 'Estado inválido.');
      if (!await first(db, 'SELECT id FROM feria_stalls WHERE id=?', id)) fail(404, 'No encontramos ese puesto.');
      try {
        await db.batch([
          q(db, 'UPDATE feria_stalls SET number=?,name=?,owner=?,phone=?,category=?,status=? WHERE id=?', b.number ? int(b.number, 1, cfg.spots, 'el número de puesto') : null, str(b.name, 60, 'nombre del puesto'), str(b.owner, 60), tel, oneOf(b.category, cfg.categories, 'Elegí un rubro.'), status, id),
          q(db, 'UPDATE feria_users SET login=? WHERE stall_id=?', tel, id),
        ]);
      } catch (e) { dup(e); }
      return { ok: true };
    }
    if (is('POST', 'admin/fees')) {
      const id = int(b.stall, 1, 1e12);
      if (b.paid) await run(db, 'INSERT OR IGNORE INTO feria_fees(stall_id,month,amount,created) VALUES(?,?,?,?)', id, month(), cfg.fee, Date.now());
      else await run(db, 'DELETE FROM feria_fees WHERE stall_id=? AND month=?', id, month());
      return { ok: true };
    }
    if (m === 'PATCH' && (mt = path.match(/^admin\/products\/(\d+)$/))) { await run(db, 'UPDATE feria_products SET blocked=? WHERE id=?', b.blocked ? 1 : 0, Number(mt[1])); return { ok: true }; }
    if (is('POST', 'admin/notices')) { await run(db, 'INSERT INTO feria_notices(text,public,created) VALUES(?,?,?)', str(b.text, 300, 'mensaje'), b.public ? 1 : 0, Date.now()); return { ok: true }; }
    if (m === 'DELETE' && (mt = path.match(/^admin\/notices\/(\d+)$/))) { await run(db, 'DELETE FROM feria_notices WHERE id=?', Number(mt[1])); return { ok: true }; }
    if (is('PUT', 'admin/config')) {
      const cats = [...new Set((Array.isArray(b.categories) ? b.categories : []).map(c => str(c, 40)).filter(Boolean))].slice(0, 30);
      if (!cats.includes('Otros')) cats.push('Otros');
      const v = { name: str(b.name, 60, 'nombre de la feria'), days: str(b.days, 60), hours: str(b.hours, 40), place: str(b.place, 80), fee: int(b.fee, 0, 1e9, 'la cuota'), showSales: !!b.showSales, spots: int(b.spots, 1, 500, 'la cantidad de puestos'), categories: cats };
      await db.batch([
        q(db, "INSERT INTO feria_config(key,value) VALUES('feria',?1) ON CONFLICT(key) DO UPDATE SET value=?1", JSON.stringify(v)),
        q(db, `UPDATE feria_stalls SET category='Otros' WHERE category NOT IN(${cats.map(() => '?').join()})`, ...cats),
      ]);
      return { ok: true };
    }
  }
  fail(404, 'Ruta no encontrada.');
}

async function serveImage(req, db, id) {
  const r = await first(db, 'SELECT i.data,p.stall_id,p.visible AND NOT p.blocked AND NOT p.deleted AND s.status=\'active\' open FROM feria_images i JOIN feria_products p ON p.id=i.product_id JOIN feria_stalls s ON s.id=p.stall_id WHERE p.id=?', id);
  const x = r?.data.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!x) fail(404, 'No hay foto.');
  if (!r.open) { const u = await user(req, db); if (!u || (u.role !== 'admin' && u.stall_id !== r.stall_id)) fail(404, 'No hay foto.'); }
  // La URL lleva ?v= con la fecha de la foto: al cambiarla cambia la URL, por eso se puede guardar mucho tiempo.
  return { raw: new Response(Uint8Array.from(atob(x[2]), c => c.charCodeAt(0)), { headers: { 'Content-Type': x[1], 'Cache-Control': r.open ? 'public, max-age=2592000, immutable' : 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } }) };
}

// Punto de entrada: devuelve siempre una Response.
export async function feriaApi(request, env, url) {
  const base = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };
  try {
    const out = await route(request, env, url, url.pathname.slice('/feria-api/'.length).replace(/\/$/, ''));
    if (out.raw) return out.raw;
    return new Response(JSON.stringify(out.body || out), { headers: { ...base, ...(out.headers || {}) } });
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    return new Response(JSON.stringify({ error: known ? e.message : 'Algo falló de nuestro lado. Probá de nuevo.' }), { status: known ? e.status : 500, headers: base });
  }
}

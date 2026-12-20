// Pruebas de agotado, seguimiento, avisos push, Mercado Pago e informe de ventas (D1 simulada con node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
class Stmt { constructor(sql, a = []) { this.sql = sql; this.a = a; } bind(...a) { return new Stmt(this.sql, a); } p() { return sqlite.prepare(this.sql); }
  async first() { return this.p().get(...this.a) ?? null; } async all() { return { results: this.p().all(...this.a) }; } async run() { this.p().run(...this.a); return {}; }
  x() { return /^\s*select/i.test(this.sql) ? { results: this.p().all(...this.a) } : (this.p().run(...this.a), { results: [] }); } }
const DB = { prepare: s => new Stmt(s), async batch(l) { sqlite.exec('BEGIN'); try { const r = l.map(s => s.x()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { DB, ASSETS: { fetch: async () => new Response('') } };
const calls = []; let fetchStub = async () => new Response('', { status: 201 });
globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return fetchStub(String(url), init); };
let tok = '';
let ip = 1;
const call = async (method, path, body, auth = true) => { const r = await worker.fetch(new Request('https://tulocal.zenix.com.ar/api/' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.' + (ip++), ...(auth && tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }), env); return { status: r.status, ...(await r.json()) }; };

// datos base: producto, ajustes, contraseña
DB.prepare('INSERT INTO products (id, data, active, position) VALUES (?, ?, 1, 0)').bind('cheese', JSON.stringify({ name: 'Cheese', category: 'Hamburguesas', description: '', image: '', variants: [{ name: 'Simple', price: 9000 }, { name: 'Doble', price: 12000 }] })).run();
DB.prepare('INSERT INTO settings (id, data) VALUES (1, ?)').bind(JSON.stringify({ phone: '5492901528601', deliveryFee: 1000, club: { enabled: true, goal: 3, minOrder: 8000, refBonus: 1, rewardItem: { id: 'cheese', variant: 'Simple' }, reward: 'Una Cheese simple', reviewUrl: 'https://g.page/r/x', reviewAfter: 2 } })).run();
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('clave1234'), 'PBKDF2', false, ['deriveBits']);
const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256))));
DB.prepare('INSERT INTO auth (id, salt, hash) VALUES (1, ?, ?)').bind(btoa(String.fromCharCode(...salt)), hash).run();
tok = (await call('POST', 'login', { password: 'clave1234' })).token; assert.ok(tok);


const setSettings = patch => { const cur = JSON.parse(sqlite.prepare('SELECT data FROM settings WHERE id = 1').get().data); sqlite.prepare('UPDATE settings SET data = ? WHERE id = 1').run(JSON.stringify({ ...cur, ...patch })); };
const order = (extra = {}) => call('POST', 'order', { name: 'Ana', phone: '2901471000', mode: 'Retiro', items: [{ id: 'cheese', variant: 'Simple', qty: 1 }], ...extra }, false);
const setPaid = (id, paid = true) => call('PUT', 'admin/order/' + id, { paid });
let r;

// ---------- producto agotado ----------
r = await call('PUT', 'admin/stock', { id: 'cheese', soldOut: true }); assert.equal(r.ok, true);
r = await call('GET', 'catalog', null, false); assert.equal(r.products.find(p => p.id === 'cheese').soldOut, true);
r = await order(); assert.equal(r.status, 409); assert.match(r.error, /agot/i, 'no se puede pedir un producto agotado');
r = await call('PUT', 'admin/stock', { id: 'nada', soldOut: true }); assert.equal(r.status, 400);
r = await call('PUT', 'admin/stock', { id: 'cheese', soldOut: 'si' }); assert.equal(r.status, 400);
const prod = (await call('GET', 'admin/catalog')).products.find(p => p.id === 'cheese');
r = await call('PUT', 'admin/product', { product: { ...prod, name: 'Cheese XL' } });   // editar el producto no lo reactiva
assert.equal((await call('GET', 'catalog', null, false)).products.find(p => p.id === 'cheese').soldOut, true, 'guardar el producto conserva el agotado');
await call('PUT', 'admin/stock', { id: 'cheese', soldOut: false });
r = await order(); assert.ok(r.id && r.track, 'reactivado, se vuelve a poder pedir');
const o1 = r;

// ---------- seguimiento del pedido ----------
assert.match(o1.track, /^[a-z0-9]{16}$/);
let t = await call('GET', 'track/' + o1.track, null, false);
assert.equal(t.status, 'pendiente'); assert.equal(t.paid, false); assert.equal(t.items[0].name, 'Cheese XL'); assert.equal(t.id, o1.id);
assert.ok(!JSON.stringify(t).includes('2901471000') && !JSON.stringify(t).includes('"Ana"'), 'el seguimiento no muestra datos personales');
await call('PUT', 'admin/order/' + o1.id, { status: 'confirmado' }); await setPaid(o1.id);
t = await call('GET', 'track/' + o1.track, null, false); assert.equal(t.status, 'confirmado'); assert.equal(t.paid, true);
await call('PUT', 'admin/order/' + o1.id, { status: 'entregado' }); assert.equal((await call('GET', 'track/' + o1.track, null, false)).status, 'entregado');
assert.equal((await call('GET', 'track/abc', null, false)).status, 404);
assert.equal((await call('GET', 'track/zzzzzzzzzzzzzzzz', null, false)).status, 404);
assert.ok(o1.track !== (await order()).track, 'cada pedido tiene su propio código');

// ---------- avisos push ----------
const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)), authSecret = crypto.getRandomValues(new Uint8Array(16));
const b64u = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const subscription = { endpoint: 'https://push.example.test/send/abc123456789', keys: { p256dh: b64u(uaPub), auth: b64u(authSecret) } };
r = await call('GET', 'admin/push/key', null, false); assert.equal(r.status, 401);
r = await call('GET', 'admin/push/key'); assert.ok(/^[A-Za-z0-9_-]{86,90}$/.test(r.key), 'clave pública VAPID'); const vapidKey = r.key;
assert.equal((await call('GET', 'admin/push/key')).key, vapidKey, 'la clave VAPID es siempre la misma');
assert.equal((await call('POST', 'admin/push/subscribe', { subscription: { endpoint: 'http://mal', keys: {} } })).status, 400);
assert.equal((await call('POST', 'admin/push/subscribe', { subscription })).ok, true);
assert.equal((await call('POST', 'admin/push/subscribe', { subscription })).ok, true); assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 1, 'no se duplica la suscripción');

// descifrado del lado del navegador, según el RFC 8291
const hk = async (salt, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
const te = new TextEncoder(), cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function decrypt(body) {
  const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  assert.equal(rs, 4096); assert.equal(idlen, 65);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, ua.privateKey, 256));
  const prk = await hk(authSecret, secret, cat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hk(salt, prk, te.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hk(salt, prk, te.encode('Content-Encoding: nonce\0'), 12);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
  let end = pt.length - 1; while (pt[end] === 0) end--; assert.equal(pt[end], 2, 'delimitador de relleno'); return JSON.parse(new TextDecoder().decode(pt.slice(0, end)));
}
calls.length = 0;
r = await call('POST', 'admin/push/test'); assert.equal(r.sent, 1);
let pc = calls.find(c => c.url === subscription.endpoint); assert.ok(pc, 'se llamó al servicio push');
assert.equal(pc.init.headers['Content-Encoding'], 'aes128gcm'); assert.equal(pc.init.headers.TTL, '86400');
const auth = pc.init.headers.Authorization; assert.ok(auth.startsWith('vapid t='), 'cabecera VAPID'); assert.ok(auth.endsWith('k=' + vapidKey));
// la firma VAPID se verifica con la clave pública
const [jwtH, jwtC, jwtS] = auth.slice(8, auth.indexOf(',')).split('.');
const unb = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
const vpub = await crypto.subtle.importKey('raw', unb(vapidKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vpub, unb(jwtS), te.encode(jwtH + '.' + jwtC)), 'firma VAPID válida');
const claims = JSON.parse(new TextDecoder().decode(unb(jwtC))); assert.equal(claims.aud, 'https://push.example.test'); assert.ok(claims.exp > Date.now() / 1000);
let msg = await decrypt(pc.init.body); assert.match(msg.title, /Avisos activados/);

// un pedido nuevo avisa al celular, con el nombre y el total
calls.length = 0; r = await order(); pc = calls.find(c => c.url === subscription.endpoint);
msg = await decrypt(pc.init.body); assert.equal(msg.title, '🍽 Nuevo pedido #' + r.id); assert.match(msg.body, /Ana/); assert.equal(msg.url, '/panel/#admin');
// el servicio dice que la suscripción venció: se borra
fetchStub = async () => new Response('', { status: 410 }); calls.length = 0;
r = await call('POST', 'admin/push/test'); assert.equal(r.removed, 1); assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0, 'suscripción vencida borrada');
fetchStub = async () => new Response('', { status: 201 });
await call('POST', 'admin/push/subscribe', { subscription }); await call('POST', 'admin/push/unsubscribe', { endpoint: subscription.endpoint }); assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM push_subs').get().n, 0);

// ---------- Mercado Pago (plan Pro) ----------
const TOKEN = 'APP_USR-1234567890123456-120101-abcdef0123456789abcdef0123456789-99999999';
setSettings({ plan: 'base' });
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', mpToken: TOKEN } }); assert.equal(r.status, 403, 'plan base: sin cobro online');
setSettings({ plan: 'pro' });
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', mpToken: 'cualquiera' } }); assert.equal(r.status, 400);
assert.equal((await call('GET', 'catalog', null, false)).mpOnline, false);
r = await order({ pay: 'mp' }); assert.equal(r.status, 400, 'sin token no hay pago online');
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', mpToken: TOKEN } }); assert.equal(r.status, 200, JSON.stringify(r));
r = await call('GET', 'catalog', null, false); assert.equal(r.mpOnline, true); assert.ok(!JSON.stringify(r).includes('APP_USR'), 'el token no sale al público');
r = await call('GET', 'admin/catalog'); assert.equal(r.mpConfigured, true); assert.ok(!JSON.stringify(r).includes('APP_USR'), 'ni vuelve al panel');
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', whatsappOrders: false } }); assert.equal((await call('GET', 'catalog', null, false)).mpOnline, true, 'guardar ajustes no borra el token');
// con el panel abierto de la demo no se guardan claves
r = await worker.fetch(new Request('https://x.zenix.com.ar/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ settings: { phone: '5492901528601', mpToken: TOKEN } }) }), { ...env, OPEN_PANEL: '1' }); assert.equal(r.status, 403);

// crear el pedido con pago online: arma el link de pago y todavía no avisa ni suma sello
fetchStub = async (u, init) => u.endsWith('/checkout/preferences') ? new Response(JSON.stringify({ init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1' }), { status: 201 }) : new Response('{}', { status: 404 });
setSettings({ deliveryFee: 1000 });
await call('POST', 'admin/push/subscribe', { subscription }); calls.length = 0;
r = await order({ pay: 'mp', mode: 'Delivery', address: 'Calle 1', items: [{ id: 'cheese', variant: 'Simple', qty: 2 }] });
assert.equal(r.payUrl, 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1'); assert.equal(r.total, 2 * 9000 + 1000);
const pref = calls.find(c => c.url.endsWith('/checkout/preferences')); assert.equal(pref.init.headers.Authorization, 'Bearer ' + TOKEN);
const pb = JSON.parse(pref.init.body); assert.equal(pb.external_reference, String(r.id)); assert.equal(pb.items.reduce((n, i) => n + i.unit_price * i.quantity, 0), r.total, 'el link cobra el total (con envío)');
assert.match(pb.notification_url, /\/api\/mp\/webhook\?t=[a-z0-9]{18}$/); assert.ok(pb.back_urls.success.endsWith('/?pedido=' + r.track));
assert.ok(!calls.some(c => c.url === subscription.endpoint), 'el pedido sin pagar no avisa todavía');
const mpOrder = r, hook = new URL(pb.notification_url).search;
let row = sqlite.prepare('SELECT paid_at, pay FROM orders WHERE id = ?').get(mpOrder.id); assert.equal(row.paid_at, null); assert.equal(row.pay, 'mp');
t = await call('GET', 'track/' + mpOrder.track, null, false); assert.equal(t.online, true); assert.equal(t.paid, false);

const hookCall = async (payment, qs = hook, bodyObj = { type: 'payment', data: { id: '555' } }) => {
  fetchStub = async u => u.includes('/v1/payments/') ? new Response(JSON.stringify(payment), { status: 200 }) : new Response('', { status: 201 });
  return worker.fetch(new Request('https://x.zenix.com.ar/api/mp/webhook' + qs, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bodyObj) }), env);
};
const approved = { status: 'approved', external_reference: String(mpOrder.id), transaction_amount: mpOrder.total };
assert.equal((await hookCall(approved, '?t=incorrecto')).status, 401, 'aviso con clave equivocada');
await hookCall({ ...approved, status: 'pending' }); assert.equal(sqlite.prepare('SELECT paid_at FROM orders WHERE id = ?').get(mpOrder.id).paid_at, null, 'pago pendiente no cobra');
await hookCall({ ...approved, transaction_amount: 100 }); assert.equal(sqlite.prepare('SELECT paid_at FROM orders WHERE id = ?').get(mpOrder.id).paid_at, null, 'monto menor no cobra');
await hookCall({ ...approved, external_reference: '99999' }); assert.equal(sqlite.prepare('SELECT paid_at FROM orders WHERE id = ?').get(mpOrder.id).paid_at, null);
calls.length = 0; r = await hookCall(approved); assert.equal(r.status, 200);
row = sqlite.prepare('SELECT paid_at, mp_id FROM orders WHERE id = ?').get(mpOrder.id); assert.ok(row.paid_at, 'pago aprobado: pedido cobrado'); assert.equal(row.mp_id, '555');
assert.equal((await call('GET', 'track/' + mpOrder.track, null, false)).paid, true);
const pay = calls.find(c => c.url === subscription.endpoint); assert.match((await decrypt(pay.init.body)).title, /pagado/, 'avisa que se pagó');
const stamps = sqlite.prepare('SELECT stamps FROM club_customers LIMIT 1').get(); assert.ok(stamps.stamps >= 1, 'el cobro suma el sello del club');
const paidAt = row.paid_at; await hookCall(approved); assert.equal(sqlite.prepare('SELECT paid_at FROM orders WHERE id = ?').get(mpOrder.id).paid_at, paidAt, 'el aviso repetido no cobra dos veces');
// el servicio de pagos falla: no queda un pedido huérfano
fetchStub = async () => new Response('{"message":"x"}', { status: 500 }); const before = sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n;
r = await order({ pay: 'mp' }); assert.equal(r.status, 502); assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM orders').get().n, before, 'sin pedido huérfano');
// delivery sin precio fijo no se puede pagar online
setSettings({ deliveryFee: null }); r = await order({ pay: 'mp', mode: 'Delivery', address: 'Calle 2' }); assert.equal(r.status, 400); setSettings({ deliveryFee: 1000 });
// quitar el token apaga el cobro online
assert.equal((await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', mpTokenClear: true } })).status, 200);
assert.equal((await call('GET', 'catalog', null, false)).mpOnline, false);

// ---------- informe de ventas ----------
const D = 864e5, T = Date.now();
sqlite.exec('DELETE FROM orders');
const ins = (daysAgo, total, items, status = 'entregado', paid = true) => sqlite.prepare("INSERT INTO orders (created, status, name, phone, mode, items, total, paid_at) VALUES (?,?,?,?,?,?,?,?)").run(T - daysAgo * D, status, 'X', '2901000000', 'Retiro', JSON.stringify(items), total, paid ? T - daysAgo * D : null);
const it = (name, price, qty) => ({ name, variant: 'Simple', price, qty });
ins(1, 20000, [it('Cheddar', 10000, 2)]); ins(2, 14000, [it('Cheddar', 10000, 1), it('Cola', 2000, 2)]); ins(3, 6000, [it('Cola', 2000, 3)]);
ins(4, 99999, [it('Fantasma', 99999, 1)], 'cancelado'); ins(5, 88888, [it('Fantasma', 88888, 1)], 'pendiente', false);   // no cuentan
ins(40, 10000, [it('Cheddar', 10000, 1)]);                                                                              // período anterior
ins(2, 10000, [it('Cheddar', 10000, 1), { name: 'Premio', variant: 'x', price: 0, qty: 1, reward: true }]);
r = await call('GET', 'admin/report/sales');
assert.equal(r.current.total, 50000); assert.equal(r.current.orders, 4); assert.equal(r.current.avg, 12500);
assert.equal(r.previous.total, 10000); assert.equal(r.change.total, 400, '+400% contra el período anterior'); assert.equal(r.change.orders, 300);
assert.equal(r.top[0].name, 'Cola'); assert.equal(r.top[0].qty, 5); assert.equal(r.top[0].total, 10000); assert.equal(r.top[1].name, 'Cheddar'); assert.equal(r.top[1].qty, 4); assert.equal(r.top[1].total, 40000);
assert.ok(!r.top.some(p => ['Fantasma', 'Premio'].includes(p.name)), 'no cuenta cancelados, sin cobrar ni premios');
assert.equal(r.byDay.length, 30); assert.equal(r.byDay.reduce((n, d) => n + d.total, 0), 50000); assert.equal(r.byDay.reduce((n, d) => n + d.orders, 0), 4);
assert.equal(r.byHour.reduce((a, b) => a + b, 0), 4); assert.equal(r.byWeekday.reduce((a, b) => a + b, 0), 4);
setSettings({ plan: 'base' }); assert.equal((await call('GET', 'admin/report/sales')).status, 403);

// ---------- transferencia al alias ----------
setSettings({ plan: 'base', mpAlias: '' });
r = await order({ pay: 'transfer' }); assert.equal(r.transfer, false, 'sin alias no hay transferencia');
setSettings({ mpAlias: 'brasero.mp' });
r = await order({ pay: 'transfer' }); assert.equal(r.transfer, true); assert.equal(r.alias, 'brasero.mp');
assert.equal(sqlite.prepare('SELECT pay, paid_at FROM orders WHERE id = ?').get(r.id).pay, 'transfer'); assert.equal(sqlite.prepare('SELECT paid_at FROM orders WHERE id = ?').get(r.id).paid_at, null, 'no queda cobrado hasta que el local lo marque');
t = await call('GET', 'track/' + r.track, null, false); assert.equal(t.transfer, true); assert.equal(t.alias, 'brasero.mp');
setSettings({ payCbu: '0000003100012345678901', payHolder: 'Brasero SRL' });
r = await order({ pay: 'transfer' }); assert.equal(r.cbu, '0000003100012345678901'); assert.equal(r.holder, 'Brasero SRL');
setSettings({ payTransfer: false }); r = await order({ pay: 'transfer' }); assert.equal(r.transfer, false, 'transferencia apagada por el local');
assert.equal((await call('GET', 'catalog', null, false)).transfer, false);
setSettings({ payTransfer: true }); assert.equal((await call('GET', 'catalog', null, false)).transfer, true);
console.log('✓ Agotado, seguimiento, push, Mercado Pago e informe de ventas: pruebas pasaron');

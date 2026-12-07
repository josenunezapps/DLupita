// Prueba de punta a punta de la API de Feria Abierta (/feria-api/*) con una D1 simulada sobre node:sqlite.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { hashPassword } from '../src/feria.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;');
sqlite.exec(readFileSync(new URL('../feria.sql', import.meta.url), 'utf8'));
const exec = (sql, args) => {
  const p = sqlite.prepare(sql);
  if (/^\s*select/i.test(sql)) return { results: p.all(...args), meta: { changes: 0 } };
  const r = p.run(...args);
  return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
};
class Stmt { constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a); }
  async first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return exec(this.sql, this.args); }
  async run() { return exec(this.sql, this.args); } }
const DB = { prepare: s => new Stmt(s), async batch(list) { sqlite.exec('BEGIN'); try { const r = list.map(s => exec(s.sql, s.args)); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { DB, ASSETS: { fetch: async () => new Response('<html></html>') } };
const ORIGIN = 'https://club.zenix.com.ar';

async function req(route, method = 'GET', data, cookie = '', expected = 200) {
  const r = await worker.fetch(new Request(ORIGIN + '/feria-api/' + route, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json', Origin: ORIGIN } : {}) }, body: data ? JSON.stringify(data) : undefined }), env);
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  assert.equal(r.status, expected, route + ' ' + JSON.stringify(j));
  return { j, res: r, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async (email, password) => (await req('login', 'POST', { email, password })).cookie;

// el club existente sigue andando y la ruta vieja de la app no se pisa
assert.equal((await worker.fetch(new Request(ORIGIN + '/feria'), env)).status, 301);

sqlite.prepare("INSERT INTO feria_users(email,password,role) VALUES(?,?,'admin')").run('admin@example.test', await hashPassword('AdminTest1234'));
await req('admin', 'GET', undefined, '', 401);
await req('login', 'POST', { email: 'admin@example.test', password: 'mal-mal-mal' }, '', 401);
await req('login', 'POST', { email: 'nadie@example.test', password: 'mal-mal-mal' }, '', 401);
const admin = await login('admin@example.test', 'AdminTest1234');
assert.match((await req('login', 'POST', { email: 'admin@example.test', password: 'AdminTest1234' })).res.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax; Path=\/feria-api/);

const mk = (name, slug, email) => ({ name, slug, email, password: 'VendorTest1234', description: '', category: 'Arte', location: 'Feria', phone: '2901000000' });
const a = (await req('admin/stalls', 'POST', mk('Puesto A', 'a', 'a@example.test'), admin, 201)).j.id;
const b = (await req('admin/stalls', 'POST', mk('Puesto B', 'b', 'b@example.test'), admin, 201)).j.id;
await req('admin/stalls', 'POST', mk('Repetido', 'a', 'c@example.test'), admin, 409);
assert.equal(sqlite.prepare('SELECT count(*) n FROM feria_users').get().n, 3, 'el alta fallida no deja un usuario huérfano');
const ca = await login('a@example.test', 'VendorTest1234'), cb = await login('b@example.test', 'VendorTest1234');
await req('admin', 'GET', undefined, ca, 403);

const prod = { name: 'Producto', description: '', category: 'Arte', price: 10000, stock: 5, image: '', active: true };
const pa = (await req('vendor/products', 'POST', prod, ca, 201)).j.id, pb = (await req('vendor/products', 'POST', prod, cb, 201)).j.id;
await req('vendor/products/' + pa, 'PUT', { ...prod, expectedStock: 5 }, cb, 404);
const order = (await req('checkout', 'POST', { customer: 'Comprador', phone: '123456', delivery: 'pickup', items: [{ id: pa, quantity: 2 }, { id: pb, quantity: 1 }] }, '', 201)).j.orders;
assert.equal(order.length, 2);
const track = (await req('track', 'POST', { code: order[0].code, phone: '123456' })).j.order;
assert.equal(track.status, 'pending'); assert.equal(track.total, 20000); assert.equal(track.items.length, 1); assert.ok(!('cphone' in track));
await req('track', 'POST', { code: order[0].code, phone: 'incorrecto' }, '', 404);
await req('track', 'POST', { code: order[0].code, phone: '12 34-56' }, '', 200);

// foto: el catálogo trae una URL, no el base64
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pc = (await req('vendor/products', 'POST', { ...prod, name: 'Con foto', image: png }, ca, 201)).j.id;
const cat = (await req('catalog')).j, withPhoto = cat.products.find(p => p.id === pc);
assert.match(withPhoto.image, /^\/feria-api\/img\/\d+\?v=\d+$/); assert.ok(!JSON.stringify(cat).includes('base64'));
const imgRes = await worker.fetch(new Request(ORIGIN + withPhoto.image), env);
assert.equal(imgRes.status, 200); assert.equal(imgRes.headers.get('content-type'), 'image/png');
const stored = (await req('vendor', 'GET', undefined, ca)).j.products.find(p => p.id === pc);
assert.equal(stored.image, withPhoto.image);
await req('vendor/products/' + pc, 'PUT', { ...prod, name: 'Con foto', image: stored.image, active: false, expectedStock: 5 }, ca);
assert.ok(sqlite.prepare('SELECT image FROM feria_products WHERE id=?').get(pc).image.startsWith('data:image/png'), 'la foto se conserva al editar');
const getImg = c => worker.fetch(new Request(ORIGIN + withPhoto.image, { headers: c ? { Cookie: c } : {} }), env);
assert.equal((await getImg('')).status, 404); assert.equal((await getImg(ca)).status, 200); assert.equal((await getImg(cb)).status, 404);

// stock y cancelaciones
let va = (await req('vendor', 'GET', undefined, ca)).j;
assert.equal(va.products.find(p => p.id === pa).stock, 3); assert.equal(va.orders.length, 1); assert.equal(va.orders[0].items.length, 1);
const oa = va.orders[0].id;
await req('vendor/orders/' + oa, 'PATCH', { status: 'cancelled' }, cb, 404);
await req('vendor/orders/' + oa, 'PATCH', { status: 'cancelled' }, ca);
va = (await req('vendor', 'GET', undefined, ca)).j;
assert.equal(va.products.find(p => p.id === pa).stock, 5);
assert.ok(va.movements.some(m => m.reason.startsWith('Cancelación') && m.delta === 2));
await req('vendor/orders/' + oa, 'PATCH', { status: 'cancelled' }, ca, 409);
assert.equal((await req('vendor', 'GET', undefined, ca)).j.products.find(p => p.id === pa).stock, 5, 'una segunda cancelación no devuelve stock otra vez');
await req('vendor/products/' + pa, 'PUT', { ...prod, expectedStock: 3 }, ca, 409);
await req('checkout', 'POST', { customer: 'Comprador', phone: '123456', delivery: 'pickup', items: [{ id: pa, quantity: 99 }] }, '', 409);
// el batch es atómico: si un producto falla por stock, el otro no se descuenta
sqlite.prepare('UPDATE feria_products SET stock=0 WHERE id=?').run(pb);
await req('checkout', 'POST', { customer: 'X', phone: '123456', delivery: 'pickup', items: [{ id: pa, quantity: 1 }, { id: pb, quantity: 1 }] }, '', 409);
assert.equal(sqlite.prepare('SELECT stock FROM feria_products WHERE id=?').get(pa).stock, 5);
sqlite.prepare('UPDATE feria_products SET stock=4 WHERE id=?').run(pb);
const vb = (await req('vendor', 'GET', undefined, cb)).j, ob = vb.orders[0].id;
for (const status of ['confirmed', 'ready', 'completed']) await req('vendor/orders/' + ob, 'PATCH', { status }, cb);
await req('vendor/orders/' + ob, 'PATCH', { status: 'cancelled' }, cb, 409);

await req('admin/stalls/' + b, 'PATCH', { active: false }, admin);
const catalog = (await req('catalog')).j;
assert.equal(catalog.stalls.length, 1); assert.ok(!catalog.products.some(p => p.id === pb));
await req('password', 'PUT', { current: 'VendorTest1234', password: 'NewVendorTest1234' }, ca);
await req('login', 'POST', { email: 'a@example.test', password: 'VendorTest1234' }, '', 401);
await login('a@example.test', 'NewVendorTest1234');
await req('logout', 'POST', {}, ca); await req('vendor', 'GET', undefined, ca, 401);
const adm = (await req('admin', 'GET', undefined, admin)).j;
assert.equal(adm.stalls.find(s => s.id === a).sales, 0); assert.equal(adm.stalls.find(s => s.id === b).sales, 10000);

// origen cruzado rechazado
const bad = await worker.fetch(new Request(ORIGIN + '/feria-api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://malo.example' }, body: '{}' }), env);
assert.equal(bad.status, 403);
// límite de intentos de login
for (let i = 0; i < 12; i++) await worker.fetch(new Request(ORIGIN + '/feria-api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: 'x@example.test', password: 'mal-mal-mal' }) }), env);
await req('login', 'POST', { email: 'x@example.test', password: 'mal-mal-mal' }, '', 429);
console.log('feria: ok');

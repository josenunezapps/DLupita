// Prueba de punta a punta de la API de Feria Abierta v2 (/feria-api/*) con una D1 simulada sobre node:sqlite.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { hashPassword } from '../src/feria.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;');
sqlite.exec(readFileSync(new URL('../feria.sql', import.meta.url), 'utf8'));
const exec = (sql, a) => { const p = sqlite.prepare(sql); if (/^\s*select/i.test(sql)) return { results: p.all(...a), meta: { changes: 0 } }; const r = p.run(...a); return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; };
class Stmt { constructor(s, a = []) { this.sql = s; this.args = a; } bind(...a) { return new Stmt(this.sql, a); } async first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; } async all() { return exec(this.sql, this.args); } async run() { return exec(this.sql, this.args); } }
const DB = { prepare: s => new Stmt(s), async batch(l) { sqlite.exec('BEGIN'); try { const r = l.map(s => exec(s.sql, s.args)); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { DB, ASSETS: { fetch: async () => new Response('<html></html>') } }, ORIGIN = 'https://club.zenix.com.ar';
let ip = 0;
async function req(route, method = 'GET', data, cookie = '', expected = 200, addr) {
  const r = await worker.fetch(new Request(ORIGIN + '/feria-api/' + route, { method, headers: { 'CF-Connecting-IP': addr || 'ip' + ++ip, ...(cookie ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json', Origin: ORIGIN } : {}) }, body: data ? JSON.stringify(data) : undefined }), env);
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  assert.equal(r.status, expected, `${method} ${route} ${JSON.stringify(j)}`);
  return { j, res: r, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
const one = (s, ...a) => sqlite.prepare(s).get(...a), key = () => crypto.randomUUID();

assert.equal((await worker.fetch(new Request(ORIGIN + '/feria'), env)).status, 301);
sqlite.prepare("INSERT INTO feria_users(login,password,role) VALUES('admin@example.test',?,'admin')").run(await hashPassword('AdminTest1234'));

// acceso
await req('admin', 'GET', undefined, '', 401);
await req('login', 'POST', { login: 'admin@example.test', password: 'mal' }, '', 401);
const la = await req('login', 'POST', { login: 'Admin@example.test', password: 'AdminTest1234' }), admin = la.cookie;
assert.match(la.res.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax; Path=\/feria-api/);
await req('admin/config', 'PUT', { name: 'Feria Test', days: 'Sábados', hours: '10 a 18', place: 'Plaza', fee: 20000, spots: 100, showSales: false, categories: ['Tejidos', 'Quesos'] }, admin);

// alta de muchos: los errores no frenan al resto
const bulk = (await req('admin/stalls', 'POST', { list: [{ name: 'Puesto A', owner: 'Ana', phone: '+54 9 2901 55-0001', category: 'tejidos', number: 1 }, { name: 'Puesto B', phone: '2901550002', category: 'Quesos', number: 2 }, { name: 'Repetido', phone: '2901550001', number: 3 }, { name: 'Mal número', phone: '2901550009', number: 2 }] }, admin)).j.list;
assert.deepEqual(bulk.map(x => !!x.token), [true, true, false, false]);
assert.equal(one('SELECT count(*) n FROM feria_stalls').n, 2, 'un alta fallida no deja restos');
const [a, b] = bulk;

// activación: enlace de un solo uso y clave de 6 números
assert.equal((await req('invite', 'POST', { token: a.token })).j.name, 'Puesto A');
await req('login', 'POST', { login: '2901550001', password: '' }, '', 401);
for (const bad of ['123456', '111111', '654321', '12345', 'abcdef']) await req('activate', 'POST', { token: a.token, password: bad }, '', 400);
const ca = (await req('activate', 'POST', { token: a.token, password: '482915' })).cookie;
await req('activate', 'POST', { token: a.token, password: '482915' }, '', 404);
const cb = (await req('activate', 'POST', { token: b.token, password: '730462' })).cookie;
await req('login', 'POST', { login: '02901 55 0001', password: '482915' });
await req('admin', 'GET', undefined, ca, 403); await req('vendor', 'GET', undefined, admin, 403);

// productos: simple, con talles, por kilo y por lista
const png = 'data:image/png;base64,iVBORw0KGgo=';
const simple = (await req('vendor/products', 'POST', { name: 'Bufanda', price: 10000, cost: 4000, promo: 15, variants: [{ name: '', stock: 5 }], image: png }, ca)).j.id;
const talles = (await req('vendor/products', 'POST', { name: 'Gorro', price: 8000, variants: [{ name: 'S', stock: 2 }, { name: 'M', stock: 3 }] }, ca)).j.id;
const queso = (await req('vendor/products', 'POST', { name: 'Queso', price: 20000, cost: 10000, unit: 'kg', variants: [{ name: '', stock: 3000 }] }, cb)).j.id;
await req('vendor/products', 'POST', { name: 'X', price: 1, variants: [{ name: 'S', stock: 1 }, { name: 's', stock: 1 }] }, ca, 400);
assert.equal((await req('vendor/list', 'POST', { items: [{ name: 'Medias', price: 3000, stock: 4 }, { name: 'Guantes', price: 5000, stock: 1 }] }, ca)).j.added, 2);
await req('vendor/list', 'POST', { items: [{ name: 'Bien', price: 3000, stock: 4 }, { name: '', price: 5000, stock: 1 }] }, ca, 400);
let va = (await req('vendor', 'GET', undefined, ca)).j; const P = (d, id) => d.products.find(p => p.id === id);
assert.equal(va.products.length, 4, 'la lista con un error no se guarda a medias');
const vS = P(va, simple).variants[0].id, [gS, gM] = P(va, talles).variants.map(v => v.id), vQ = P((await req('vendor', 'GET', undefined, cb)).j, queso).variants[0].id;
await req('vendor/products/' + simple, 'PUT', { name: 'Robo', price: 1, variants: [{ name: '', stock: 1 }] }, cb, 404);
await req('vendor/stock', 'POST', { v: vS, delta: 5 }, cb, 404);

// foto pública y oculta
const cat = (await req('catalog')).j; assert.ok(P(cat, simple).img > 0); assert.ok(!JSON.stringify(cat).includes('base64')); assert.ok(!('fee' in cat.cfg) && !JSON.stringify(cat).includes('cost'), 'el catálogo no muestra costos ni cuota');
assert.equal((await req('img/' + simple)).res.headers.get('content-type'), 'image/png');
await req('admin/products/' + simple, 'PATCH', { blocked: true }, admin);
await req('img/' + simple, 'GET', undefined, '', 404); await req('img/' + simple, 'GET', undefined, ca); await req('img/' + simple, 'GET', undefined, cb, 404);
await req('admin/products/' + simple, 'PATCH', { blocked: false }, admin);

// pedido con dos puestos; reintento sin duplicar; precios de la base
const k = key(), buy = { key: k, customer: 'Comprador', phone: '2901 44-4444', items: [{ v: vS, q: 2, price: 1 }, { v: vQ, q: 750 }] };
const os = (await req('checkout', 'POST', buy)).j.orders;
assert.deepEqual(os.map(o => o.total).sort((x, y) => x - y), [15000, 17000]);
assert.deepEqual((await req('checkout', 'POST', buy)).j.orders.map(o => o.token).sort(), os.map(o => o.token).sort());
assert.equal(one('SELECT count(*) n FROM feria_orders').n, 2); assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', vS).stock, 3);
assert.equal((await req('orders', 'POST', { tokens: os.map(o => o.token) })).j.orders[0].items.length, 1);
assert.equal((await req('orders', 'POST', { tokens: ["' OR 1=1"] })).j.orders.length, 0);
// atómico: si uno falla, el otro no se descuenta
await req('checkout', 'POST', { ...buy, key: key(), items: [{ v: vS, q: 1 }, { v: vQ, q: 99999 }] }, '', 409); assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', vS).stock, 3);

// editar mientras se vende no pisa el stock: abrió con 5, se vendieron 2, carga 10 más
await req('vendor/products/' + simple, 'PUT', { name: 'Bufanda', price: 10000, cost: 4000, promo: 15, variants: [{ id: vS, name: '', stock: 15, was: 5 }] }, ca);
assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', vS).stock, 13); await req('img/' + simple);

// cancelar (cliente) una sola vez
const oA = os.find(o => o.total === 17000), oB = os.find(o => o.total === 15000);
await req('orders/cancel', 'POST', { token: oA.token }); await req('orders/cancel', 'POST', { token: oA.token }, '', 409);
assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', vS).stock, 15);
// entregar suma a la caja una sola vez
const idB = (await req('vendor', 'GET', undefined, cb)).j.orders[0].id;
await req('vendor/orders/' + idB, 'PATCH', { status: 'done', pay: 'QR' }, ca, 404);
await req('vendor/orders/' + idB, 'PATCH', { status: 'ready' }, cb); await req('orders/cancel', 'POST', { token: oB.token }, '', 409);
await req('vendor/orders/' + idB, 'PATCH', { status: 'done', pay: 'QR' }, cb); await req('vendor/orders/' + idB, 'PATCH', { status: 'done', pay: 'QR' }, cb, 409);
let vb = (await req('vendor', 'GET', undefined, cb)).j; assert.equal(vb.sales.length, 1); assert.equal(vb.sales[0].total, 15000); assert.equal(vb.sales[0].items[0].qty, 750);

// venta en el puesto con descuento, monto suelto, reintento y anulación
const sale = { key: key(), pay: 'Efectivo', discount: 10, extra: 1000, items: [{ v: gM, q: 3 }] };
assert.equal((await req('vendor/sales', 'POST', sale, ca)).j.total, 22500); await req('vendor/sales', 'POST', sale, ca);
assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', gM).stock, 0);
await req('vendor/sales', 'POST', { ...sale, key: key() }, ca, 409); await req('vendor/sales', 'POST', { ...sale, key: key(), items: [{ v: vQ, q: 1 }] }, ca, 409);
const sid = (await req('vendor', 'GET', undefined, ca)).j.sales[0].id;
await req(`vendor/sales/${sid}/void`, 'POST', {}, cb, 404); await req(`vendor/sales/${sid}/void`, 'POST', {}, ca); await req(`vendor/sales/${sid}/void`, 'POST', {}, ca, 409);
assert.equal(one('SELECT stock FROM feria_variants WHERE id=?', gM).stock, 3);
// cierre
await req('vendor/close', 'POST', {}, ca, 409); await req('vendor/close', 'POST', {}, cb);
vb = (await req('vendor', 'GET', undefined, cb)).j; assert.equal(vb.sales.length, 0); assert.deepEqual([vb.closings[0].total, vb.closings[0].profit, vb.closings[0].count], [15000, 7500, 1]);
// precios masivos
await req('vendor/prices', 'POST', { percent: 10 }, ca); va = (await req('vendor', 'GET', undefined, ca)).j; assert.equal(P(va, simple).price, 11000); assert.equal(P(va, talles).price, 8800);

// modos de venta
await req('vendor/stall', 'PUT', { name: 'Puesto A', description: '', mode: 'transfer', alias: '' }, ca, 400);
await req('vendor/stall', 'PUT', { name: 'Puesto A', description: '', mode: 'transfer', alias: 'ana.teje.lana' }, ca);
const ot = (await req('checkout', 'POST', { ...buy, key: key(), items: [{ v: gS, q: 1 }] })).j.orders[0]; assert.equal(ot.alias, 'ana.teje.lana');
await req('vendor/stall', 'PUT', { name: 'Puesto A', description: '', mode: 'show', alias: '' }, ca);
await req('checkout', 'POST', { ...buy, key: key(), items: [{ v: gS, q: 1 }] }, '', 409);

// administración: sin ventas a la vista si está apagado, cuota, avisos, pausa
let adm = (await req('admin', 'GET', undefined, admin)).j; assert.ok(!('sales' in adm.stalls[0]) && !adm.days.length && !JSON.stringify(adm.orders).includes('444444'));
await req('admin/fees', 'POST', { stall: a.id, paid: true }, admin); assert.equal((await req('vendor', 'GET', undefined, ca)).j.fee.paid, true);
await req('admin/notices', 'POST', { text: 'Hola', public: true }, admin); const n = (await req('vendor', 'GET', undefined, ca)).j.notices; assert.equal(n.length, 1);
await req('vendor/read', 'POST', { id: n[0].id }, ca); assert.equal((await req('vendor', 'GET', undefined, ca)).j.notices.length, 0);
const row = adm.stalls.find(s => s.id === b.id); await req('admin/stalls/' + b.id, 'PATCH', { ...row, status: 'paused' }, admin);
assert.ok(!(await req('catalog')).j.products.some(p => p.id === queso));
await req('admin/stalls/' + b.id, 'PATCH', { ...row, number: 1 }, admin, 409);
await req('join', 'POST', { name: 'Nuevo', owner: 'Ema', phone: '2901559999', category: 'Quesos' }); adm = (await req('admin', 'GET', undefined, admin)).j; assert.equal(adm.stalls.filter(s => s.status === 'pending').length, 1);
// clave olvidada: enlace nuevo cierra las sesiones viejas al activarse
const re = (await req(`admin/stalls/${a.id}/invite`, 'POST', {}, admin)).j.list[0]; await req('activate', 'POST', { token: re.token, password: '917364' }); await req('vendor', 'GET', undefined, ca, 401);

// origen cruzado y límite de intentos
assert.equal((await worker.fetch(new Request(ORIGIN + '/feria-api/checkout', { method: 'POST', headers: { Origin: 'https://malo.example' }, body: '{}' }), env)).status, 403);
for (let i = 0; i < 8; i++) await req('login', 'POST', { login: '2901550002', password: '000001' }, '', 401);
await req('login', 'POST', { login: '2901550002', password: '730462' }, '', 429);
console.log('feria: ok');

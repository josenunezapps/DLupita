// Prueba del plan Pro: informe de clientes que vuelven (D1 simulada con node:sqlite).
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

const DAY = 864e5, T = Date.now();
const ins = (name, phone, total, { status = 'entregado', paid = 0 } = {}) => sqlite.prepare("INSERT INTO orders (created, status, name, phone, mode, items, total, paid_at) VALUES (?,?,?,?,?,?,?,?)").run(T - Math.abs(paid || 1) * DAY, status, name, phone, 'Retiro', '[]', total, paid ? T - paid * DAY : null);

// plan base: el informe está bloqueado
let r = await call('GET', 'admin/report/returning'); assert.equal(r.status, 403, 'plan base: sin informe');
r = await call('GET', 'admin/report/returning', null, false); assert.equal(r.status, 401);
r = await call('GET', 'catalog', null, false); assert.equal(r.plan, 'base');
// el comercio no puede subirse de plan desde ajustes
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', plan: 'pro' } });
r = await call('GET', 'admin/report/returning'); assert.equal(r.status, 403, 'el comercio no se cambia el plan');

// el plan lo pone Zenix en la base
const cur = JSON.parse(sqlite.prepare('SELECT data FROM settings WHERE id = 1').get().data);
sqlite.prepare('UPDATE settings SET data = ? WHERE id = 1').run(JSON.stringify({ ...cur, plan: 'pro' }));
r = await call('GET', 'catalog', null, false); assert.equal(r.plan, 'pro');
r = await call('GET', 'admin/report/returning'); assert.equal(r.customers, 0); assert.equal(r.returning, 0); assert.equal(r.pct, 0, 'sin pedidos no divide por cero');
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', whatsappOrders: true } });
r = await call('GET', 'admin/report/returning'); assert.equal(r.status, 200, 'guardar ajustes no pierde el plan');

// Ana: 3 pedidos cobrados (mismo teléfono escrito distinto) → vuelve. Beto: 2 cobrados → vuelve.
ins('Ana', '2901 15 471000', 10000, { paid: 2 }); ins('Ana', '+54 9 2901 471000', 12000, { paid: 5 }); ins('Ana', '2901471000', 8000, { paid: 20 });
ins('Beto', '2901555111', 9000, { paid: 3 }); ins('Beto', '2901555111', 11000, { status: 'pendiente', paid: 7 });
// Caro: 1 cobrado + 1 sin cobrar + 1 cancelado (aunque cobrado) → no vuelve
ins('Caro', '2901444333', 7000, { paid: 4 }); ins('Caro', '2901444333', 7000, { status: 'pendiente' }); ins('Caro', '2901444333', 7000, { status: 'cancelado', paid: 6 });
// Dani: un pedido cobrado y otro cobrado hace 40 días (fuera del período) → no vuelve
ins('Dani', '2901222000', 6000, { paid: 1 }); ins('Dani', '2901222000', 6000, { paid: 40 });
// Eli: un solo pedido cobrado
ins('Eli', '2901333000', 5000, { paid: 8 });

r = await call('GET', 'admin/report/returning');
assert.equal(r.days, 30); assert.equal(r.customers, 5, 'Ana, Beto, Caro, Dani y Eli compraron'); assert.equal(r.returning, 2, 'solo Ana y Beto volvieron');
assert.equal(r.pct, 40); assert.equal(r.orders, 8, 'no cuenta cancelados, sin cobrar ni fuera de período');
assert.equal(r.spentReturning, 10000 + 12000 + 8000 + 9000 + 11000, 'lo que gastaron los que volvieron'); assert.equal(r.spentAll, 50000 + 7000 + 6000 + 5000 + 0);
assert.equal(r.top[0].name, 'Ana'); assert.equal(r.top[0].orders, 3); assert.equal(r.top[0].spent, 30000);
assert.equal(r.avgReturning, 25000);
console.log('✓ Plan Pro: informe de clientes que vuelven, pruebas pasaron');

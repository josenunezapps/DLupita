// El Worker de CHARLIE usa la base compartida con tablas charlie_: se prueba el flujo completo con TABLE_PREFIX (D1 simulada con node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker, { prefixSql } from '../src/index.js';

// la regla de prefijo
assert.equal(prefixSql('SELECT * FROM orders o JOIN club_customers c ON c.id = o.club_cid WHERE x IN (SELECT 1 FROM kv)', 'charlie_'),
  'SELECT * FROM charlie_orders o JOIN charlie_club_customers c ON c.id = o.club_cid WHERE x IN (SELECT 1 FROM charlie_kv)');
assert.equal(prefixSql('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', 'charlie_'), 'INSERT OR REPLACE INTO charlie_kv (k, v) VALUES (?, ?)');
assert.equal(prefixSql('UPDATE orders SET status = ?', ''), 'UPDATE orders SET status = ?');

// el esquema con prefijo (el mismo que se aplica a la base compartida)
const P = 'charlie_', T = ['products', 'settings', 'auth', 'sessions', 'images', 'attempts', 'orders', 'visits', 'club_customers', 'club_events', 'kv', 'push_subs'];
let schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
for (const t of T) schema = schema.replace(new RegExp('\\b(TABLE IF NOT EXISTS|ON)\\s+' + t + '\\b', 'g'), (m, k) => k + ' ' + P + t);
schema = schema.replace(/\b(INDEX IF NOT EXISTS) (\w+)/g, (m, k, n) => k + ' ' + P + n);
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(schema);
sqlite.exec('CREATE TABLE products (id TEXT)'); // una tabla "de Brasero" sin prefijo que no se debe tocar
sqlite.exec(readFileSync(new URL('../seed.sql', import.meta.url), 'utf8'));

class Stmt { constructor(sql, a = []) { this.sql = sql; this.a = a; } bind(...a) { return new Stmt(this.sql, a); } p() { return sqlite.prepare(this.sql); }
  async first() { return this.p().get(...this.a) ?? null; } async all() { return { results: this.p().all(...this.a) }; } async run() { this.p().run(...this.a); return {}; }
  x() { return /^\s*select/i.test(this.sql) ? { results: this.p().all(...this.a) } : (this.p().run(...this.a), { results: [] }); } }
const DB = { prepare: s => new Stmt(s), async batch(l) { sqlite.exec('BEGIN'); try { const r = l.map(s => s.x()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { DB, TABLE_PREFIX: P, ASSETS: { fetch: async () => new Response('') } };
let ip = 1;
const call = async (method, path, body, token) => {
  const r = await worker.fetch(new Request('https://charlie.zenix.com.ar/api/' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.' + (ip++), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
  return { status: r.status, body: await r.json() };
};

// carta con la promo primero en los datos de arranque y sin tocar la tabla "products" ajena
const cat = await call('GET', 'catalog');
assert.equal(cat.status, 200);
assert.equal(cat.body.products[0].category, 'Promos');
assert.equal(cat.body.products.length, 23);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM products').get().n, 0);

// contraseña, sesión y pedido
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('clave-de-prueba-2026'), 'PBKDF2', false, ['deriveBits']);
const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256))));
sqlite.prepare('INSERT INTO charlie_auth (id, salt, hash) VALUES (1, ?, ?)').run(btoa(String.fromCharCode(...salt)), hash);
assert.equal((await call('POST', 'login', { password: 'mala' })).status, 401);
const tok = (await call('POST', 'login', { password: 'clave-de-prueba-2026' })).body.token; assert.ok(tok);
const o = await call('POST', 'order', { name: 'Ana', phone: '2901123456', mode: 'Retiro', address: '', notes: '', items: [{ id: 'clasica', variant: 'Única', qty: 2 }, { id: 'promo-lomito', variant: 'Única', qty: 1 }] });
assert.equal(o.status, 200, JSON.stringify(o.body));
assert.equal(o.body.total, 16000 * 2 + 28000);
const list = await call('GET', 'admin/orders', null, tok);
assert.equal(list.body.pending.length, 1);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM charlie_orders').get().n, 1);
assert.equal((await call('PUT', 'admin/order/' + o.body.id, { paid: true }, tok)).status, 200);
const club = await call('GET', 'admin/club', null, tok);
assert.equal(club.status, 200);
console.log('prefix.test OK');

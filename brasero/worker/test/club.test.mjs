// Prueba de punta a punta del club de clientes con una D1 simulada (node:sqlite).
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

const order = (extra = {}, items = [{ id: 'cheese', variant: 'Simple', qty: 1 }]) => call('POST', 'order', { name: 'Ana', phone: '2901 15 471000', mode: 'Retiro', items, ...extra }, false);
const setStatus = (id, status) => call('PUT', 'admin/order/' + id, { status });
const pay = (id, paid = true) => call('PUT', 'admin/order/' + id, { paid });

let r = await order(); assert.equal(r.status, 200); assert.ok(r.club.token, 'cliente nuevo recibe su link'); const anaTok = r.club.token; assert.equal(r.club.stamps, 0);
const o1 = r.id;
r = await order({}, [{ id: 'cheese', variant: 'Simple', qty: 1 }]); assert.equal(r.club.token, null, 'sin su link no se muestra el token de un cliente existente'); assert.equal(r.club.stamps, null);
const o2 = r.id;
await setStatus(o1, 'entregado'); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 0, 'entregar sin cobrar no suma sello');
await pay(o1); await pay(o1);
r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 1, 'un pedido suma una sola vez');
await pay(o1, false); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 0, 'deshacer el cobro quita el sello');
await pay(o1); await setStatus(o1, 'cancelado'); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 0, 'cancelar un pedido cobrado quita el sello');
await setStatus(o1, 'pendiente'); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 1, 'si vuelve y sigue cobrado, vuelve el sello');
r = await call('PUT', 'admin/order/' + o1, { paid: 'si' }); assert.equal(r.status, 400);
await pay(o2);
// monto mínimo: una gaseosa no suma (pedido de 0 no existe, probamos con minOrder 8000 y pedido 9000 → suma)
r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 2); assert.equal(r.card.review, 'https://g.page/r/x');

// referido: Beto llega con el link de Ana
r = await call('POST', 'order', { name: 'Beto', phone: '2901555111', mode: 'Retiro', ref: anaTok, items: [{ id: 'cheese', variant: 'Doble', qty: 1 }] }, false);
const betoTok = r.club.token, o3 = r.id;
await pay(o3);
r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 3, 'Ana gana por recomendar'); assert.equal(r.card.ready, true);
r = await call('GET', 'club/card/' + betoTok, null, false); assert.equal(r.card.stamps, 2, 'Beto: sello + bonus');

// premio: sin link no se puede, con link sí
r = await order({ useReward: true }); assert.equal(r.status, 403);
r = await call('POST', 'order', { name: 'Ana', phone: '2901471000', mode: 'Retiro', useReward: true, clubToken: betoTok, items: [{ id: 'cheese', variant: 'Simple', qty: 1 }] }, false); assert.equal(r.status, 403, 'token de otro cliente');
r = await order({ useReward: true, clubToken: anaTok }); assert.equal(r.status, 200); assert.equal(r.club.rewardUsed, true); assert.equal(r.club.stamps, 0);
const o4 = r.id;
let ords = await call('GET', 'admin/orders'); const po = ords.pending.find(o => o.id === o4);
assert.ok(po.items.some(i => i.reward && i.price === 0), 'el premio va como ítem sin cargo'); assert.equal(po.total, 9000); assert.equal(po.club.token, anaTok);
r = await order({ useReward: true, clubToken: anaTok }); assert.equal(r.status, 409, 'no puede usar el premio dos veces');
await setStatus(o4, 'cancelado'); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 3, 'cancelar devuelve el premio');
await setStatus(o4, 'pendiente'); r = await call('GET', 'club/card/' + anaTok, null, false); assert.equal(r.card.stamps, 0, 'volver a pendiente lo vuelve a usar');

// panel: acciones manuales
r = await call('GET', 'admin/club'); assert.equal(r.customers.length, 2); assert.equal(r.club.goal, 3);
const beto = r.customers.find(c => c.name === 'Beto');
r = await call('POST', 'admin/club', { action: 'stamp', cid: beto.id }); assert.equal(r.customer.stamps, 3);
r = await call('POST', 'admin/club', { action: 'redeem', cid: beto.id }); assert.equal(r.customer.stamps, 0);
r = await call('POST', 'admin/club', { action: 'undo', cid: beto.id }); assert.equal(r.customer.stamps, 3);
r = await call('POST', 'admin/club', { action: 'add', name: 'Caro', phone: '+54 9 2901 444333' }); assert.equal(r.customer.phone, '2901444333');
r = await call('POST', 'admin/club', { action: 'stamp', cid: 'nope' }); assert.equal(r.status, 404);
r = await call('POST', 'admin/club', { action: 'stamp', cid: beto.id }, false); assert.equal(r.status, 401);
// ajustes
r = await call('PUT', 'admin/settings', { settings: { phone: '5492901528601', club: { enabled: false, goal: 99 } } });
assert.equal(r.settings.club.enabled, false); assert.equal(r.settings.club.goal, 20);
r = await order(); assert.equal(r.club, null, 'club apagado: el pedido funciona igual');
console.log('✓ Club de Brasero Burgers: todas las pruebas pasaron');

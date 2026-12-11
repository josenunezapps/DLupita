// Prueba de punta a punta del club de clientes de Estudio Ámbar con una D1 simulada (node:sqlite).
// Correr: node test/club.test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const sqlite = new DatabaseSync(':memory:');
for (const f of ['../schema.sql', '../club.sql']) sqlite.exec(readFileSync(new URL(f, import.meta.url), 'utf8'));
class Stmt { constructor(sql, a = []) { this.sql = sql; this.a = a; } bind(...a) { return new Stmt(this.sql, a); } p() { return sqlite.prepare(this.sql); }
  async first() { return this.p().get(...this.a) ?? null; } async all() { return { results: this.p().all(...this.a) }; } async run() { this.p().run(...this.a); return {}; }
  x() { return /^\s*select/i.test(this.sql) ? { results: this.p().all(...this.a) } : (this.p().run(...this.a), { results: [] }); } }
const DB = { prepare: s => new Stmt(s), async batch(l) { sqlite.exec('BEGIN'); try { const r = l.map(s => s.x()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { SG_DB: DB, DEMO: '1', ASSETS: { fetch: async () => new Response('') } };
let ip = 1;
const call = async (method, path, body, e = env) => {
  const r = await worker.fetch(new Request('https://ambar.zenix.com.ar/api/' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.' + (ip++) }, body: body ? JSON.stringify(body) : undefined }), e);
  return { status: r.status, ...(await r.json()) };
};

// próximos martes a viernes, a las 10:00 (un día distinto por turno)
const days = [];
for (let d = new Date(Date.now() + 2 * 864e5); days.length < 30; d = new Date(+d + 864e5)) { const w = d.getUTCDay(); if (w >= 2 && w <= 5) days.push(d.toISOString().slice(0, 10)); }
let n = 0;
const book = (extra = {}) => call('POST', 'bookings', { id: 'SG-T' + String(++n).padStart(4, '0'), name: 'Ana Pérez', phone: '011 15 5555-1234', serviceId: 'podoestetica', barberId: 'estetica', date: days[n], time: '10:00', _t: Date.now() - 6000, ...extra });
// el panel guarda el turno completo con el estado nuevo, como hace la pantalla
const setStatus = async (id, status, extra = {}) => {
  const st = await call('GET', 'admin/state'); const b = st.bookings.find(x => x.id === id);
  return call('PUT', 'admin/bookings', [{ ...b, status, ...extra }]);
};
const card = async t => (await call('GET', 'club/card/' + t)).card;
// simula que pasó el tiempo: el turno atendido queda en el pasado (libera el límite de 3 turnos futuros por teléfono)
const toPast = id => DB.prepare("UPDATE bookings SET date='2020-01-07' WHERE id=?").bind(id).run();

// ajustes del club
let r = await call('PUT', 'admin/club-settings', { enabled: true, goal: 3, minOrder: 20000, refBonus: 1, reward: 'Una mascarilla hidratante de regalo', rewardItem: { id: 'mascarilla' }, reviewUrl: 'https://g.page/r/ambar', reviewAfter: 2 });
assert.equal(r.club.goal, 3); assert.equal(r.club.rewardItem.id, 'mascarilla');
r = await call('GET', 'public'); assert.equal(r.club.goal, 3); assert.equal(r.club.enabled, true); assert.equal(r.club.reviewUrl, undefined, 'la página no recibe datos internos');

// 1) primera reserva: entra solo al club y recibe su link
r = await book(); assert.equal(r.status, 200, r.error); assert.ok(r.club.token, 'cliente nuevo recibe su link'); assert.equal(r.club.stamps, 0); assert.equal(r.club.isNew, true);
const anaTok = r.club.token, b1 = r.booking.id;
r = await book(); assert.equal(r.club.token, null, 'sin su link no se muestra el token de un cliente existente'); const b2 = r.booking.id;
r = await call('GET', 'admin/club'); assert.equal(r.customers.length, 1); assert.equal(r.customers[0].phone, '1155551234', 'teléfono normalizado a 10 dígitos');

// 2) sello al marcar Atendido, una sola vez; deshacer y cancelar lo descuentan
await setStatus(b1, 'attended'); await setStatus(b1, 'attended');
assert.equal((await card(anaTok)).stamps, 1, 'un turno suma una sola vez');
await setStatus(b1, 'confirmed'); assert.equal((await card(anaTok)).stamps, 0, 'deshacer Atendido quita el sello');
await setStatus(b1, 'attended'); await setStatus(b1, 'cancelled'); assert.equal((await card(anaTok)).stamps, 0, 'cancelar quita el sello');
await setStatus(b1, 'attended'); await setStatus(b2, 'attended');
let c = await card(anaTok); assert.equal(c.stamps, 2); assert.equal(c.review, 'https://g.page/r/ambar', 'reseña desde la visita 2');
r = await call('GET', 'admin/state'); const sb = r.bookings.find(x => x.id === b2); assert.equal(sb.club.stamps, 2); assert.equal(sb.club.token, anaTok, 'el panel recibe sellos y link para el mensaje');
await toPast(b1); await toPast(b2);

// 3) monto mínimo: un lavado ($7.000) no suma
r = await book({ serviceId: 'consulta' }); const b3 = r.booking.id; await setStatus(b3, 'attended');
assert.equal((await card(anaTok)).stamps, 2, 'debajo del monto mínimo no suma'); await toPast(b3);

// 4) referidos: Beto llega con el link de Ana; al atenderlo ganan los dos
r = await book({ name: 'Beto Gómez', phone: '+54 9 11 4444-0000', ref: anaTok }); const betoTok = r.club.token, b4 = r.booking.id;
await setStatus(b4, 'attended');
c = await card(anaTok); assert.equal(c.stamps, 3, 'Ana gana por recomendar'); assert.equal(c.ready, true);
assert.equal((await card(betoTok)).stamps, 2, 'Beto: sello + bonus');
await setStatus(b4, 'confirmed'); assert.equal((await card(anaTok)).stamps, 2, 'deshacer el primer turno del referido descuenta el bonus');
await setStatus(b4, 'attended'); assert.equal((await card(anaTok)).stamps, 3); await toPast(b4);

// 5) premio: solo con su link y el mismo teléfono
r = await book({ useReward: true }); assert.equal(r.status, 403, 'sin link no puede usar el premio');
r = await book({ useReward: true, clubToken: betoTok }); assert.equal(r.status, 403, 'con el link de otro cliente tampoco');
r = await book({ useReward: true, clubToken: anaTok, serviceId: 'mascarilla' }); assert.equal(r.status, 200, r.error);
assert.equal(r.club.rewardUsed, true); assert.equal(r.club.stamps, 0); assert.equal(r.booking.price, 0, 'el servicio del premio va sin cargo');
const b5 = r.booking.id;
r = await call('GET', 'admin/state'); let p5 = r.bookings.find(x => x.id === b5); assert.equal(p5.reward, true); assert.equal(p5.rewardName, 'Una mascarilla hidratante de regalo');
r = await book({ useReward: true, clubToken: anaTok }); assert.equal(r.status, 409, 'no puede usar el premio dos veces');
// cancelar desde "Mis turnos" devuelve el premio
r = await call('POST', 'cancel', { id: b5, phone: '011 15 5555-1234' }); assert.equal(r.status, 200);
assert.equal((await card(anaTok)).stamps, 3, 'cancelar devuelve el premio');
await setStatus(b5, 'confirmed'); assert.equal((await card(anaTok)).stamps, 0, 'restaurar el turno vuelve a usar el premio');
r = await call('GET', 'admin/state'); p5 = r.bookings.find(x => x.id === b5); assert.equal(p5.rewardName, 'Una mascarilla hidratante de regalo', 'guardar desde el panel conserva el premio');
await setStatus(b5, 'cancelled'); assert.equal((await card(anaTok)).stamps, 3);
// premio con otro servicio: el turno cobra su precio y la mascarilla va sin cargo
r = await book({ useReward: true, clubToken: anaTok, serviceId: 'podoestetica' }); assert.equal(r.status, 200, r.error);
assert.equal(r.booking.price, 30000); assert.equal(r.booking.rewardService, 'mascarilla');
const b6 = r.booking.id;
await setStatus(b6, 'attended'); assert.equal((await card(anaTok)).stamps, 1, 'el turno con premio también suma su sello');

// 6) panel: acciones manuales
r = await call('GET', 'admin/club'); assert.equal(r.customers.length, 2); assert.equal(r.club.goal, 3);
const beto = r.customers.find(x => x.name === 'Beto Gómez');
r = await call('POST', 'admin/club', { action: 'stamp', cid: beto.id }); assert.equal(r.customer.stamps, 3);
r = await call('POST', 'admin/club', { action: 'redeem', cid: beto.id }); assert.equal(r.customer.stamps, 0);
r = await call('POST', 'admin/club', { action: 'undo', cid: beto.id }); assert.equal(r.customer.stamps, 3, 'deshacer el canje');
r = await call('POST', 'admin/club', { action: 'add', name: 'Caro', phone: '+54 9 2901 444333' }); assert.equal(r.customer.phone, '2901444333');
r = await call('POST', 'admin/club', { action: 'stamp', cid: 'nope' }); assert.equal(r.status, 404);
r = await call('GET', 'admin/club'); assert.ok(r.events.some(x => x.type === 'stamp') && r.events.some(x => x.type === 'redeem'), 'movimientos para el resumen del mes');

// 7) sin modo demo el panel pide contraseña
r = await call('POST', 'admin/club', { action: 'stamp', cid: beto.id }, { ...env, DEMO: '0' }); assert.equal(r.status, 401);
r = await call('GET', 'admin/state', null, { ...env, DEMO: '0' }); assert.equal(r.status, 401);

// 8) club apagado: la app funciona igual que antes
r = await call('PUT', 'admin/club-settings', { enabled: false, goal: 99 }); assert.equal(r.club.enabled, false); assert.equal(r.club.goal, 20);
r = await book({ name: 'Dani', phone: '11 3333 2222' }); assert.equal(r.status, 200); assert.equal(r.club, null, 'club apagado: sin datos del club');
const b7 = r.booking.id;
r = await call('GET', 'admin/club'); assert.equal(r.customers.length, 3, 'club apagado: no crea clientes');
await setStatus(b7, 'attended'); r = await call('GET', 'admin/state'); assert.equal(r.bookings.find(x => x.id === b7).status, 'attended');
r = await book({ name: 'Dani', phone: '11 3333 2222', useReward: true }); assert.equal(r.status, 409);
r = await call('GET', 'club/card/' + anaTok); assert.equal(r.status, 404, 'club apagado: no muestra tarjetas');
// ajustes de servicios (pantalla de siempre) no pisan los del club
await call('PUT', 'admin/settings', { services: [{ id: 'podoestetica', price: 32000 }] });
r = await call('GET', 'admin/state'); assert.equal(r.club.enabled, false); assert.equal(r.club.goal, 20);

// 9) cobro en el salón: monto real, forma de pago, "No vino"
await call('PUT', 'admin/club-settings', { enabled: true, goal: 3, minOrder: 20000 });
r = await book({ name: 'Eli', phone: '11 7777 1111', serviceId: 'podoestetica' }); const eliTok = r.club.token, e1 = r.booking.id;
await setStatus(e1, 'attended', { paidAmount: 15000, payMethod: 'transferencia' });
r = await call('GET', 'admin/state'); let eb = r.bookings.find(x => x.id === e1);
assert.equal(eb.paidAmount, 15000); assert.equal(eb.payMethod, 'transferencia'); assert.ok(eb.paidAt);
assert.equal((await card(eliTok)).stamps, 0, 'cobró menos del mínimo: no suma aunque el servicio salga más');
await setStatus(e1, 'confirmed'); r = await call('GET', 'admin/state'); eb = r.bookings.find(x => x.id === e1);
assert.equal(eb.paidAmount, undefined, 'deshacer el cobro borra monto y forma de pago');
await setStatus(e1, 'attended', { paidAmount: 30000, payMethod: 'mercadopago' }); assert.equal((await card(eliTok)).stamps, 1, 'cobrado sobre el mínimo: suma');
r = await call('GET', 'admin/state'); assert.equal(r.bookings.find(x => x.id === e1).payMethod, 'mercadopago');
await setStatus(e1, 'attended', { paidAmount: 30000, payMethod: 'cualquiera' }); r = await call('GET', 'admin/state'); assert.equal(r.bookings.find(x => x.id === e1).payMethod, 'efectivo', 'forma de pago inválida → efectivo');
await toPast(e1);
await call('POST', 'admin/club', { action: 'stamp', cid: (await call('GET', 'admin/club')).customers.find(x => x.name === 'Eli').id });
await call('POST', 'admin/club', { action: 'stamp', cid: (await call('GET', 'admin/club')).customers.find(x => x.name === 'Eli').id });
r = await book({ name: 'Eli', phone: '11 7777 1111', useReward: true, clubToken: eliTok }); assert.equal(r.status, 200, r.error); const e2 = r.booking.id;
assert.equal((await card(eliTok)).stamps, 0);
await setStatus(e2, 'noshow'); assert.equal((await card(eliTok)).stamps, 3, 'no vino: el premio vuelve a la tarjeta');
r = await call('POST', 'cancel', { id: e2, phone: '11 7777 1111' }); assert.equal(r.status, 409, 'un turno marcado "No vino" no se cancela desde la página');
await setStatus(e2, 'confirmed'); assert.equal((await card(eliTok)).stamps, 0, 'deshacer "No vino" vuelve a usar el premio');

console.log('✓ Club de Estudio Ámbar: todas las pruebas pasaron');

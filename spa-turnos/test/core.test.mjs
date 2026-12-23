import assert from 'node:assert/strict'; import { test } from 'node:test';
import { makeDB } from './db.mjs'; import { handle, now, addDays, dow } from '../src/core.js';
const mk = () => { const env = { DB: makeDB(), DEMO: '1' }; let ip = 0;
  const call = async (method, p, body, token) => { const u = new URL('http://x' + p); return handle({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), body, token, ip: 'ip' + ip++ }, env); };
  return { env, call, login: async role => (await call('POST', '/api/demo-login', { role })).session.token }; };
let far = addDays(now().date, 8); while (dow(far) !== 3 || far === '2026-12-25') far = addDays(far, 1); // miércoles sin turnos de ejemplo
const cli = { name: 'Ana', phone: '2901 555555' };
const clash = db => db.raw.prepare("SELECT COUNT(*) c FROM spa_bookings a JOIN spa_bookings b ON a.id<b.id AND a.date=b.date AND a.status!='cancel' AND b.status!='cancel' AND a.s<b.busy AND b.s<a.busy AND (a.room_id=b.room_id OR (a.pro_id!='' AND a.pro_id IN (b.pro_id,b.pro2_id)) OR (a.pro2_id!='' AND a.pro2_id IN (b.pro_id,b.pro2_id)))").get().c;

test('los datos de ejemplo no se pisan', async () => { const { env, call } = mk(); assert.equal((await call('GET', '/api/info')).status, 200); assert.ok(env.DB.raw.prepare('SELECT COUNT(*) c FROM spa_bookings').get().c > 15); assert.equal(clash(env.DB), 0); });
test('sin box libre no hay horario aunque haya terapeuta', async () => {
  const { env, call } = mk(); await call('GET', '/api/info'); const has = async () => (await call('GET', '/api/days?service=facial')).body.days.find(d => d.date === far).slots.includes(720);
  assert.ok(await has()); const t = (await call('POST', '/api/demo-login', { role: 'admin' })).session.token;
  assert.equal((await call('POST', '/api/panel/blocks', { ref: 'r:b3', date: far, s: 720, e: 780 }, t)).status, 200); assert.equal(await has(), false);
});
test('sin terapeuta libre no hay horario aunque haya box', async () => {
  const { call } = mk(); await call('GET', '/api/info'); assert.equal((await call('POST', '/api/bookings', { service: 'facial', date: far, s: 720, ...cli })).status, 200);
  const r = await call('GET', '/api/days?service=hydra&pro=romina'); assert.equal(r.body.days.find(d => d.date === far).slots.includes(720), false);
});
test('40 reservas simultáneas: ningún choque', async () => {
  const { env, call } = mk(); await call('GET', '/api/info');
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => call('POST', '/api/bookings', { service: ['masaje', 'pulido', 'pareja', 'hidro'][i % 4], date: far, s: 840 + (i % 3) * 30, ...cli })));
  assert.ok(rs.some(r => r.status === 200)); assert.ok(rs.every(r => [200, 409].includes(r.status))); assert.equal(clash(env.DB), 0);
});
test('el candado de la base frena un choque aunque falle la lógica', async () => {
  const { env, call } = mk(); await call('GET', '/api/info'); const l = env.DB.raw.prepare('SELECT * FROM spa_locks LIMIT 1').get();
  assert.throws(() => env.DB.raw.prepare('INSERT INTO spa_locks VALUES(?,?,?,?)').run(l.ref, l.date, l.slot, 'otro'));
});
test('pareja usa dos terapeutas distintas y el box doble', async () => {
  const { env, call } = mk(); await call('GET', '/api/info'); const r = await call('POST', '/api/bookings', { service: 'pareja', date: far, s: 840, ...cli }); assert.equal(r.status, 200);
  const b = env.DB.raw.prepare('SELECT * FROM spa_bookings WHERE token=?').get(r.body.booking.token); assert.ok(b.pro2_id && b.pro_id !== b.pro2_id); assert.equal(b.room_id, 'b4');
});
test('cancelar libera el horario; feriado no ofrece nada', async () => {
  const { call } = mk(); await call('GET', '/api/info'); const go = () => call('POST', '/api/bookings', { service: 'facial', date: far, s: 720, ...cli });
  const a = await go(); assert.equal((await go()).status, 409); assert.equal((await call('POST', '/api/booking/cancel', { token: a.body.booking.token })).status, 200); assert.equal((await go()).status, 200);
  const t = (await call('POST', '/api/demo-login', { role: 'admin' })).session.token; await call('POST', '/api/panel/settings', { name: 'X', closed: [far] }, t);
  assert.equal((await call('GET', '/api/days?service=masaje')).body.days.find(d => d.date === far).slots.length, 0);
});
test('cuenta nueva: temporal, cambio obligatorio y panel propio', async () => {
  const { call, login } = mk(); const ad = await login('admin');
  const p = (await call('POST', '/api/panel/pros', { name: 'Vera', email: 'Vera@x.com', services: ['masaje'] }, ad)).body; assert.ok(p.tempPassword.length >= 10);
  assert.equal((await call('POST', '/api/login', { email: 'vera@x.com', password: 'mala' })).status, 401);
  const t = (await call('POST', '/api/login', { email: 'vera@x.com', password: p.tempPassword })).session.token;
  assert.equal((await call('GET', '/api/panel/agenda', {}, t)).status, 403);
  assert.equal((await call('POST', '/api/panel/password', { next: 'nueva-clave-1' }, t)).status, 200);
  await call('POST', '/api/bookings', { service: 'masaje', pro: p.id, date: far, s: 720, ...cli });
  const ag = (await call('GET', '/api/panel/agenda?date=' + far, {}, t)).body; assert.equal(ag.bookings.length, 1); assert.equal(ag.pros.length, 1);
  await call('POST', `/api/panel/pros/${p.id}/active`, { active: false }, ad); assert.equal((await call('GET', '/api/panel/agenda', {}, t)).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'vera@x.com', password: 'nueva-clave-1' })).status, 401);
});
test('la profesional no ve ni toca lo ajeno', async () => {
  const { env, call, login } = mk(); const t = await login('pro'); const x = env.DB.raw.prepare("SELECT id FROM spa_bookings WHERE pro_id NOT IN ('','lucia') AND pro2_id!='lucia' LIMIT 1").get().id;
  assert.equal((await call('POST', `/api/panel/bookings/${x}/status`, { status: 'cancel' }, t)).status, 404); assert.equal((await call('POST', `/api/panel/bookings/${x}/move`, { date: far, s: 720 }, t)).status, 404);
  assert.equal((await call('POST', '/api/panel/hours/carla', { hours: [] }, t)).status, 403);
  for (const p of ['pros', 'services', 'rooms', 'settings', 'reset-demo', 'pros/carla/reset']) assert.equal((await call('POST', '/api/panel/' + p, { name: 'x' }, t)).status, 403, p);
  await call('POST', '/api/panel/blocks', { ref: 'p:carla', date: far, s: 720, e: 780 }, t); assert.equal(env.DB.raw.prepare('SELECT ref FROM spa_blocks').get().ref, 'p:lucia');
  const base = JSON.stringify((await call('GET', '/api/panel/base', {}, t)).body); assert.ok(!base.includes('@ejemplo') && !base.includes('Carla'));
  for (const p of ['agenda', 'base']) assert.equal((await call('GET', '/api/panel/' + p)).status, 401);
});
test('mover: conserva datos, libera el horario viejo y respeta choques', async () => {
  const { env, call, login } = mk(); const ad = await login('admin'); const tk = (await call('POST', '/api/bookings', { service: 'facial', date: far, s: 720, ...cli })).body.booking.token; const id = env.DB.raw.prepare('SELECT id FROM spa_bookings WHERE token=?').get(tk).id;
  assert.equal((await call('POST', `/api/panel/bookings/${id}/move`, { date: far, s: 750 }, ad)).status, 200);
  assert.equal((await call('POST', '/api/bookings', { service: 'facial', date: far, s: 630, ...cli })).status, 200);
  assert.equal((await call('POST', `/api/panel/bookings/${id}/move`, { date: far, s: 660 }, ad)).status, 409); assert.equal(env.DB.raw.prepare('SELECT s FROM spa_bookings WHERE id=?').get(id).s, 750); assert.equal(clash(env.DB), 0);
});
test('sin DEMO no hay acceso rápido', async () => { const { env, call } = mk(); env.DEMO = '0'; assert.equal((await call('POST', '/api/demo-login', { role: 'admin' })).status, 404); });
test('ningún pedido pasa las 50 consultas del plan gratis', async () => {
  const { env, call, login } = mk(); const p = env.DB.prepare; let n = 0; env.DB.prepare = s => { n++; return p(s); };
  const m = async f => { n = 0; const r = await f(); assert.ok(n < 50, 'consultas: ' + n); return r; };
  await m(() => call('GET', '/api/info')); const ad = await login('admin'); await m(() => call('POST', '/api/bookings', { service: 'pareja', date: far, s: 840, ...cli }));
  assert.equal((await m(() => call('POST', '/api/panel/reset-demo', {}, ad))).status, 200); assert.ok(env.DB.raw.prepare('SELECT COUNT(*) c FROM spa_bookings').get().c > 15); assert.equal(clash(env.DB), 0);
});
test('primeras visitas simultáneas no duplican los ejemplos', async () => { const { env, call } = mk(); const rs = await Promise.all([1, 2, 3, 4].map(() => call('GET', '/api/info'))); assert.ok(rs.every(r => r.status === 200)); assert.equal(clash(env.DB), 0); });
test('sauna e hidrocircuito: sin terapeuta, pero el espacio no se comparte', async () => {
  const { env, call, login } = mk(); await call('GET', '/api/info'); const go = () => call('POST', '/api/bookings', { service: 'hidro', date: far, s: 840, ...cli });
  const a = await go(); assert.equal(a.status, 200); assert.equal(a.body.booking.pro, ''); assert.equal((await go()).status, 409);
  assert.equal((await call('POST', '/api/bookings', { service: 'hidro', date: far, s: 480, ...cli })).status, 409);
  const ag = (await call('GET', '/api/panel/agenda?date=' + far, {}, await login('admin'))).body; assert.equal(ag.bookings[0].room, 'Jacuzzi');
});
test('masaje + sauna: dos espacios pegados, se cancela y se mueve junto', async () => {
  const { env, call, login } = mk(); await call('GET', '/api/info'); const A = "SELECT * FROM spa_bookings WHERE date=? AND origin='web' AND status='ok' ORDER BY parent";
  const r = await call('POST', '/api/bookings', { service: 'pulido', extra: true, date: far, s: 720, ...cli }); assert.equal(r.status, 200); assert.equal(r.body.booking.extras[0].price, 10000);
  let [a, x] = env.DB.raw.prepare(A).all(far); assert.equal(x.parent, a.id); assert.ok(x.s >= a.e && x.s - a.e <= 30 || a.s >= x.e); assert.equal(x.room_id, 'b6');
  assert.equal((await call('POST', `/api/panel/bookings/${a.id}/move`, { date: far, s: 750 }, await login('admin'))).status, 200);
  [a, x] = env.DB.raw.prepare(A).all(far); assert.equal(a.s, 750); assert.ok(x.s >= a.e || x.e <= a.s); assert.equal(clash(env.DB), 0);
  await call('POST', '/api/booking/cancel', { token: r.body.booking.token }); assert.equal(env.DB.raw.prepare(A).all(far).length, 0); assert.equal(env.DB.raw.prepare('SELECT COUNT(*) c FROM spa_locks WHERE date=?').get(far).c, 0);
  const ad = await login('admin'); await call('POST', '/api/panel/blocks', { ref: 'r:b6', date: far, s: 0, e: 1440 }, ad);
  assert.equal((await call('GET', '/api/days?service=pulido&extra=1')).body.days.find(d => d.date === far).slots.length, 0); assert.ok((await call('GET', '/api/days?service=pulido')).body.days.find(d => d.date === far).slots.length > 0);
});
test('20 reservas con sauna a la vez: ningún choque', async () => { const { env, call } = mk(); await call('GET', '/api/info'); const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => call('POST', '/api/bookings', { service: 'pulido', extra: true, date: far, s: 720 + (i % 4) * 30, ...cli }))); assert.ok(rs.every(r => [200, 409].includes(r.status))); assert.equal(clash(env.DB), 0); });
test('próximos horarios: los que se ofrecen se pueden reservar', async () => { const { call } = mk(); const { next } = (await call('GET', '/api/next')).body; assert.equal(Object.keys(next).length, 12); for (const id of ['hidro', 'pareja', 'thai']) { const x = next[id][1]; assert.equal((await call('POST', '/api/bookings', { service: id, date: x.date, s: x.s, ...cli })).status, 200, id); } });
test('la administradora suma el sauna desde el panel', async () => {
  const { env, call, login } = mk(); const ad = await login('admin'), s = (await call('GET', `/api/panel/slots?date=${far}&service=pulido&extra=1`, {}, ad)).body.slots[0];
  assert.equal((await call('POST', '/api/panel/bookings', { service: 'pulido', extra: true, date: far, s, ...cli }, ad)).status, 200);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) c FROM spa_bookings WHERE origin='panel' AND date=?").get(far).c, 2);
  await call('POST', '/api/panel/blocks', { ref: 'r:b6', date: far, s: 960, e: 1440 }, ad);
  assert.ok(!(await call('GET', `/api/panel/slots?date=${far}&service=pulido&extra=1`, {}, ad)).body.slots.includes(1080)); assert.ok((await call('GET', `/api/panel/slots?date=${far}&service=pulido`, {}, ad)).body.slots.includes(1080));
});

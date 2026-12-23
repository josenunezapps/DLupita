// Toda la lógica de la app. handle() recibe un pedido simple y devuelve { status, body, session? }.
// Lo usan igual el Worker (index.js), las pruebas y la vista previa en el navegador.
import { ensureDemo, resetDemo } from './demo.js';

const HORAS_SESION = 24 * 14;
const PASO = 30, ANTICIPO = 60, DIAS = 28;
const COLORES = ['#4A2F6B', '#0F6B66', '#B4472A', '#2E5E9E', '#8A6410', '#9A2F5F', '#3E6B2F', '#5A5F6B'];

class Err extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m, s = 400) => { throw new Err(s, m); };
export const uid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async t => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));

export function now() { // hora de Argentina (UTC-3, sin horario de verano)
  const d = new Date(Date.now() - 3 * 3600e3);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && !isNaN(Date.parse(d + 'T12:00:00Z')) && addDays(d, 0) === d;
const txt = (v, max, label) => { const t = String(v ?? '').trim(); if (label && !t) bad(`Falta ${label}.`); return t.slice(0, max); };
const int = (v, lo, hi, label) => { const n = Number(v); if (v === '' || v == null || !Number.isInteger(n) || n < lo || n > hi) bad(`Revisá ${label}.`); return n; };

async function pbkdf2(p, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(p), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256));
}
export async function hashPass(p) { const s = crypto.getRandomValues(new Uint8Array(16)); return b64(s) + '$' + await pbkdf2(p, s); }
async function checkPass(p, stored) {
  const [s, h] = String(stored).includes('$') ? stored.split('$') : [b64(new Uint8Array(16)), ''];
  const g = await pbkdf2(p, unb64(s)); // siempre calcula, exista o no la cuenta
  let d = g.length ^ h.length; for (let i = 0; i < g.length; i++) d |= g.charCodeAt(i) ^ (h.charCodeAt(i) || 0);
  return d === 0;
}
export const tempPass = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; return [...crypto.getRandomValues(new Uint8Array(10))].map(b => a[b % a.length]).join(''); };

const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const all = async (env, sql, ...a) => (await q(env, sql, ...a).all()).results;
const one = (env, sql, ...a) => q(env, sql, ...a).first();

async function limit(env, key, max, secs) {
  const t = Date.now();
  await q(env, 'INSERT INTO spa_rate(key,n,until) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN until<? THEN 1 ELSE n+1 END, until=CASE WHEN until<? THEN excluded.until ELSE until END', key, t + secs * 1000, t, t).run();
  if ((await one(env, 'SELECT n FROM spa_rate WHERE key=?', key)).n > max) bad('Demasiados intentos. Probá de nuevo en un rato.', 429);
}

// ---------- disponibilidad ----------
async function settings(env) {
  const r = Object.fromEntries((await all(env, 'SELECT key,value FROM spa_kv')).map(x => [x.key, x.value]));
  return { name: r.name || 'Spa', address: r.address || '', phone: r.phone || '', closed: JSON.parse(r.closed || '[]') };
}
async function world(env, from, to) {
  const [pros, rooms, ps, rs, hours, books, blocks, cfg] = await Promise.all([
    all(env, 'SELECT * FROM spa_pros WHERE active=1 ORDER BY ord'), all(env, 'SELECT * FROM spa_rooms WHERE active=1 ORDER BY ord'),
    all(env, 'SELECT * FROM spa_pro_services'), all(env, 'SELECT * FROM spa_room_services'), all(env, 'SELECT * FROM spa_hours'),
    all(env, "SELECT id,date,s,busy,pro_id,pro2_id,room_id FROM spa_bookings WHERE date BETWEEN ? AND ? AND status!='cancel'", from, to),
    all(env, 'SELECT * FROM spa_blocks WHERE date BETWEEN ? AND ?', from, to), settings(env)]);
  const busy = {}; // "ref|fecha" -> [[desde, hasta, dueño]]
  const add = (ref, d, s, e, o) => (busy[ref + '|' + d] ||= []).push([s, e, o]);
  for (const b of books) { add('p:' + b.pro_id, b.date, b.s, b.busy, b.id); if (b.pro2_id) add('p:' + b.pro2_id, b.date, b.s, b.busy, b.id); add('r:' + b.room_id, b.date, b.s, b.busy, b.id); }
  for (const b of blocks) add(b.ref, b.date, b.s, b.e, b.id);
  return { pros, rooms, ps, rs, hours, busy, closed: new Set(cfg.closed) };
}
const free = (w, ref, d, s, e, skip) => !(w.busy[ref + '|' + d] || []).some(([a, b, o]) => o !== skip && a < e && s < b);
const load = (w, ref, d) => (w.busy[ref + '|' + d] || []).reduce((t, [a, b]) => t + b - a, 0);

const roomsFor = (w, svc, d, s, b, skip) => { const uses = r => w.rs.filter(x => x.room_id === r.id).length;
  return w.rooms.filter(r => w.rs.some(x => x.room_id === r.id && x.service_id === svc.id) && free(w, 'r:' + r.id, d, s, b, skip)).sort((x, y) => uses(x) - uses(y) || x.ord - y.ord); };

// Opciones para un horario: terapeutas libres (la de menos carga primero) y box libres (el menos versátil primero,
// así el box que sirve para todo queda disponible para lo que solo se puede hacer ahí).
function options(w, svc, d, s, pro, skip) {
  if (w.closed.has(d)) return null;
  const e = s + svc.duration, b = e + svc.buffer, day = dow(d);
  if (!svc.staff) { // sauna, jacuzzi: solo ocupan el espacio, dentro del horario en que hay alguien del equipo
    const hs = w.hours.filter(h => h.dow === day && w.pros.some(p => p.id === h.pro_id));
    if (!hs.length || s < Math.min(...hs.map(h => h.s)) || e > Math.max(...hs.map(h => h.e))) return null;
    const rooms = roomsFor(w, svc, d, s, b, skip); return rooms.length ? { pros: [], rooms } : null;
  }
  const pros = w.pros.filter(p => (!pro || p.id === pro) && w.ps.some(x => x.pro_id === p.id && x.service_id === svc.id)
    && w.hours.some(h => h.pro_id === p.id && h.dow === day && h.s <= s && e <= h.e) && free(w, 'p:' + p.id, d, s, b, skip))
    .sort((x, y) => load(w, 'p:' + x.id, d) - load(w, 'p:' + y.id, d) || x.ord - y.ord);
  if (pro && svc.staff === 2 && pros.length) { // pareja con una terapeuta pedida: se completa con otra libre
    const o = options(w, svc, d, s, '', skip); const other = o && o.pros.find(p => p.id !== pro); if (other) pros.push(other);
  }
  if (pros.length < svc.staff) return null;
  const rooms = roomsFor(w, svc, d, s, b, skip);
  return rooms.length ? { pros, rooms } : null;
}
// Agregado (p. ej. sauna): se busca lugar pegado al turno, primero después y si no antes, con hasta 30 minutos de espera.
function extraFor(w, x, d, s, e, floor, skip) {
  const t = []; for (let k = 0; k <= 30; k += 5) t.push(e + k); for (let k = 0; k <= 30; k += 5) t.push(s - x.duration - k);
  for (const a of t) { if (a < floor || a < 0) continue; const o = options(w, x, d, a, '', skip); if (o) return { s: a, e: a + x.duration, busy: a + x.duration + x.buffer, room_id: o.rooms[0].id }; }
  return null;
}
async function extraOf(env, svc) { return svc.extra ? await one(env, 'SELECT * FROM spa_services WHERE id=? AND active=1 AND staff=0', svc.extra) : null; }
function slotsOf(w, svc, d, pro, minStart, skip, x, xskip) {
  const hs = w.hours.filter(h => h.dow === dow(d) && w.pros.some(p => p.id === h.pro_id)); if (!hs.length) return [];
  const from = Math.ceil(Math.min(...hs.map(h => h.s)) / PASO) * PASO, to = Math.max(...hs.map(h => h.e)), out = [];
  for (let s = from; s + svc.duration <= to; s += PASO) if (s >= minStart && options(w, svc, d, s, pro, skip) && (!x || extraFor(w, x, d, s, s + svc.duration, minStart, xskip))) out.push(s);
  return out;
}
const minStart = (d, client) => { const n = now(); return d < n.date ? (client ? 1e4 : 0) : d === n.date && client ? n.min + ANTICIPO : 0; };
async function getService(env, id) { return await one(env, 'SELECT * FROM spa_services WHERE id=? AND active=1', String(id || '')) || bad('Ese servicio no está disponible.', 404); }

function lockStmt(env, ref, date, s, e, owner) {
  const l = []; for (let m = Math.floor(s / 5); m < Math.ceil(e / 5); m++) l.push(m);
  return q(env, 'INSERT INTO spa_locks(ref,date,slot,owner) SELECT ?,?,value,? FROM json_each(?)', ref, date, owner, JSON.stringify(l));
}
const isClash = e => /UNIQUE|constraint/i.test(String(e && (e.message || e)) + String(e?.cause?.message || ''));

// Reserva o mueve un turno. Todo entra en un solo batch: o quedan terapeuta(s) y box, o no queda nada.
async function place(env, svc, { date, s, pro, client, skip, old, extra, xskip }, build) {
  if (!isDate(date)) bad('Elegí un día.');
  s = int(s, 0, 1435, 'el horario'); if (s % 5) bad('Revisá el horario.');
  const n = now(); if (date > addDays(n.date, client ? DIAS - 1 : 365)) bad('Esa fecha está muy lejos.');
  if (s < minStart(date, client)) bad('Ese horario ya pasó. Elegí otro.', 409);
  for (let i = 0; i < 4; i++) {
    const w = await world(env, date, date), o = options(w, svc, date, s, pro, skip);
    if (!o) break;
    const b = { date, s, e: s + svc.duration, busy: s + svc.duration + svc.buffer, pro_id: o.pros[0]?.id || '', pro2_id: svc.staff === 2 ? o.pros[1].id : '', room_id: o.rooms[0].id };
    if (old && b.pro_id !== old.pro_id && b.pro2_id !== old.pro_id && o.pros.some(p => p.id === old.pro_id) && svc.staff === 1) b.pro_id = old.pro_id;
    const x = extra ? extraFor(w, extra, date, s, b.e, minStart(date, client), xskip) : null; if (extra && !x) break;
    const id = skip || uid(), xid = xskip || uid();
    const st = [q(env, 'DELETE FROM spa_locks WHERE owner=?', id), ...[['p:', b.pro_id], ['p:', b.pro2_id], ['r:', b.room_id]].filter(x => x[1]).map(([k, r]) => lockStmt(env, k + r, date, s, b.busy, id)),
      ...(x ? [q(env, 'DELETE FROM spa_locks WHERE owner=?', xid), lockStmt(env, 'r:' + x.room_id, date, x.s, x.busy, xid)] : []), ...build(id, b, xid, x)];
    try { await env.DB.batch(st); return id; } catch (e) { if (!isClash(e)) throw e; }
  }
  bad('Ese horario se acaba de ocupar. Elegí otro.', 409);
}
// Turnos de ejemplo en bloque: se calculan en memoria con las mismas reglas y se guardan en un solo batch.
export async function seedBookings(env, dates, plan, people, extra) {
  const w = await world(env, dates[0], dates[dates.length - 1]), svcs = await all(env, 'SELECT * FROM spa_services WHERE active=1');
  const has = new Set((await all(env, "SELECT DISTINCT date FROM spa_bookings WHERE origin='demo' AND date BETWEEN ? AND ?", dates[0], dates[dates.length - 1])).map(x => x.date)), rows = [], locks = [];
  dates.forEach((d, i) => { if (!has.has(d)) plan.forEach(([sv, pro, s], k) => {
    if (i && (k + i * 3) % 4 === 3) return;
    const svc = svcs.find(x => x.id === sv), o = svc && options(w, svc, d, s, pro); if (!o) return;
    const id = uid(), e = s + svc.duration, b = e + svc.buffer, p2 = svc.staff === 2 ? o.pros[1].id : '';
    rows.push([id, uid(3).toUpperCase().slice(0, 5), uid(16), d, s, e, b, sv, o.pros[0]?.id || '', p2, o.rooms[0].id, people[(k + i * 2) % people.length], '11 5500 ' + (1000 + k * 37 + i), svc.price]);
    for (const ref of [o.pros[0] && 'p:' + o.pros[0].id, p2 && 'p:' + p2, 'r:' + o.rooms[0].id].filter(Boolean)) { (w.busy[ref + '|' + d] ||= []).push([s, b, id]); for (let m = Math.floor(s / 5); m < Math.ceil(b / 5); m++) locks.push([ref, d, m, id]); }
  }); });
  const col = n => Array.from({ length: n }, (_, i) => `json_extract(value,'$[${i}]')`).join(',');
  try { await env.DB.batch([q(env, `INSERT INTO spa_locks(ref,date,slot,owner) SELECT ${col(4)} FROM json_each(?)`, JSON.stringify(locks)),
    q(env, `INSERT INTO spa_bookings(id,code,token,date,s,e,busy,service_id,pro_id,pro2_id,room_id,client,phone,price,origin) SELECT ${col(14)},'demo' FROM json_each(?)`, JSON.stringify(rows)), extra]); }
  catch (e) { if (!isClash(e)) throw e; } // otro pedido los cargó al mismo tiempo
}
export async function createBooking(env, svc, a) {
  const token = uid(16), code = [...crypto.getRandomValues(new Uint8Array(5))].map(x => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x % 31]).join('');
  const client = txt(a.name, 60, 'el nombre'), phone = txt(a.phone, 25, 'el teléfono');
  const digits = phone.replace(/\D/g, ''); if (digits.length < 8 || digits.length > 15) bad('Revisá el teléfono: poné el número con característica.');
  const extra = a.extra ? await extraOf(env, svc) || bad('Ese agregado ya no está disponible.', 409) : null;
  const ins = (id, tk, b, v, price, parent) => q(env, 'INSERT INTO spa_bookings(id,code,token,date,s,e,busy,service_id,pro_id,pro2_id,room_id,client,phone,note,price,origin,parent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, code, tk, a.date, b.s, b.e, b.busy, v.id, b.pro_id || '', b.pro2_id || '', b.room_id, client, phone, txt(a.note, 300), price, a.origin || 'web', parent);
  await place(env, svc, { ...a, extra }, (id, b, xid, x) => [ins(id, token, b, svc, svc.price, ''), ...(x ? [ins(xid, uid(16), x, extra, svc.extra_price, id)] : [])]);
  return token;
}
const VISTA = `SELECT b.*, s.name service, s.img, s.staff, s.duration, COALESCE(p.name,'') pro, COALESCE(p.color,'#7A4B25') color, COALESCE(p2.name,'') pro2, COALESCE(p2.color,'') color2, r.name room
  FROM spa_bookings b JOIN spa_services s ON s.id=b.service_id LEFT JOIN spa_pros p ON p.id=b.pro_id LEFT JOIN spa_pros p2 ON p2.id=b.pro2_id JOIN spa_rooms r ON r.id=b.room_id`;
const kids = (env, id) => all(env, VISTA + " WHERE b.parent=? AND b.status!='cancel' ORDER BY b.s", id);
const clientView = async (env, b) => ({ ...forClient(b), extras: (await kids(env, b.id)).map(x => ({ service: x.service, s: x.s, e: x.e, price: x.price })) });
const forClient = b => ({ code: b.code, token: b.token, date: b.date, s: b.s, e: b.e, service: b.service, pro: b.pro, pro2: b.pro2, price: b.price, status: b.status, client: b.client, img: b.img });

// ---------- cuentas ----------
async function openSession(env, user) {
  const token = uid(32);
  await env.DB.batch([q(env, 'DELETE FROM spa_sessions WHERE expires<?', Date.now()), q(env, 'INSERT INTO spa_sessions VALUES(?,?,?)', await sha(token), user.id, Date.now() + HORAS_SESION * 3600e3)]);
  return { token, maxAge: HORAS_SESION * 3600 };
}
async function whoami(env, token) {
  if (!token) return null;
  return one(env, `SELECT u.* FROM spa_sessions s JOIN spa_users u ON u.id=s.user_id LEFT JOIN spa_pros p ON p.id=u.pro_id
    WHERE s.token=? AND s.expires>? AND u.active=1 AND (u.role='admin' OR p.active=1)`, await sha(token), Date.now());
}
const me = u => u && { name: u.name, email: u.email, role: u.role, proId: u.pro_id, mustChange: !!u.must_change };
const email = v => { const m = txt(v, 120, 'el correo').toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) bad('Revisá el correo.'); return m; };
async function freeEmail(env, m, id = '') { if (await one(env, 'SELECT id FROM spa_users WHERE email=? AND id!=?', m, id)) bad('Ya hay una cuenta con ese correo.', 409); }

// ---------- rutas ----------
export async function handle(req, env) {
  try { return { status: 200, ...(await route(req, env)) }; }
  catch (e) { if (e instanceof Err) return { status: e.status, body: { error: e.message } }; console.error(e); return { status: 500, body: { error: 'Algo falló de nuestro lado. Probá de nuevo.' } }; }
}
async function route({ method, path, query = {}, body = {}, token, ip = '-' }, env) {
  const demo = env.DEMO === '1';
  if (demo) await ensureDemo(env);
  const is = (m, p) => method === m && path === p;
  const n = now();

  // público
  if (is('GET', '/api/info')) {
    const [cfg, services, pros, ps] = await Promise.all([settings(env), all(env, 'SELECT id,name,category,descr,duration,price,staff,promo,was,img,people,extra,extra_price FROM spa_services WHERE active=1 AND id IN (SELECT service_id FROM spa_room_services) ORDER BY ord'), all(env, 'SELECT id,name,title,color FROM spa_pros WHERE active=1 ORDER BY ord'), all(env, 'SELECT * FROM spa_pro_services')]);
    return { body: { biz: { name: cfg.name, address: cfg.address, phone: cfg.phone }, demo, today: n.date, services: services.map(({ extra, extra_price, ...v }) => { const x = extra && services.find(y => y.id === extra && !y.staff); return { ...v, extra: x ? { name: x.name, duration: x.duration, price: extra_price } : null }; }), pros: pros.map(p => ({ ...p, services: ps.filter(x => x.pro_id === p.id).map(x => x.service_id) })) } };
  }
  if (is('GET', '/api/days')) {
    const svc = await getService(env, query.service), w = await world(env, n.date, addDays(n.date, DIAS - 1)), x = query.extra ? await extraOf(env, svc) : null;
    return { body: { days: Array.from({ length: DIAS }, (_, i) => { const d = addDays(n.date, i); return { date: d, slots: slotsOf(w, svc, d, query.pro || '', minStart(d, true), '', x) }; }) } };
  }
  if (is('GET', '/api/next')) { // primer horario libre de los dos próximos días con lugar, por servicio
    const [svcs, w] = await Promise.all([all(env, 'SELECT * FROM spa_services WHERE active=1'), world(env, n.date, addDays(n.date, DIAS - 1))]), next = {};
    for (const v of svcs) { const o = next[v.id] = []; for (let i = 0; i < DIAS && o.length < 2; i++) { const d = addDays(n.date, i), s = slotsOf(w, v, d, '', minStart(d, true))[0]; if (s != null) o.push({ date: d, s }); } }
    return { body: { next } };
  }
  if (is('POST', '/api/bookings')) {
    await limit(env, 'book:' + ip, 12, 3600);
    const svc = await getService(env, body.service);
    const t = await createBooking(env, svc, { date: body.date, s: body.s, pro: body.pro || '', name: body.name, phone: body.phone, note: body.note, extra: !!body.extra, client: true });
    return { body: { booking: await clientView(env, await one(env, VISTA + ' WHERE b.token=?', t)) } };
  }
  if (is('GET', '/api/booking') || is('POST', '/api/booking/cancel')) {
    const b = await one(env, VISTA + ' WHERE b.token=?', String(query.token || body.token || '')) || bad('No encontramos ese turno.', 404);
    if (method === 'POST') {
      if (b.status !== 'ok') bad('Ese turno ya no se puede cancelar.', 409);
      if (b.date < n.date || (b.date === n.date && b.s <= n.min)) bad('El turno ya empezó. Escribile al spa.', 409);
      const v = await clientView(env, b); await cancel(env, b.id); return { body: { booking: { ...v, status: 'cancel' } } };
    }
    return { body: { booking: await clientView(env, b) } };
  }

  // sesión
  if (is('POST', '/api/login')) {
    const m = String(body.email || '').trim().toLowerCase();
    await limit(env, 'login:' + ip, 20, 900); await limit(env, 'login:' + m.slice(0, 120), 8, 900);
    const u = await one(env, 'SELECT u.*, p.active pact FROM spa_users u LEFT JOIN spa_pros p ON p.id=u.pro_id WHERE email=?', m);
    if (!await checkPass(String(body.password || '').slice(0, 200), u?.pass || '') || !u.active || (u.role === 'pro' && !u.pact)) bad('El correo o la contraseña no coinciden.', 401);
    await q(env, 'DELETE FROM spa_rate WHERE key=?', 'login:' + m).run();
    return { body: { me: me(u) }, session: await openSession(env, u) };
  }
  if (demo && is('POST', '/api/demo-login')) {
    const u = await one(env, body.role === 'admin' ? "SELECT * FROM spa_users WHERE id='u-admin'" : "SELECT * FROM spa_users WHERE id='u-lucia'");
    if (!u) bad('Reiniciá la demo.', 409);
    return { body: { me: me(u) }, session: await openSession(env, u) };
  }
  if (is('POST', '/api/logout')) { if (token) await q(env, 'DELETE FROM spa_sessions WHERE token=?', await sha(token)).run(); return { body: {}, session: { token: '', maxAge: 0 } }; }
  const u = await whoami(env, token);
  if (is('GET', '/api/me')) return { body: { me: me(u) } };
  if (!path.startsWith('/api/panel/')) bad('No existe.', 404);
  if (!u) bad('Entrá con tu cuenta.', 401);

  if (is('POST', '/api/panel/password')) {
    const p = String(body.next || ''); if (p.length < 8) bad('La contraseña nueva necesita 8 caracteres o más.');
    if (!u.must_change && !await checkPass(String(body.current || ''), u.pass)) bad('La contraseña actual no coincide.', 403);
    await env.DB.batch([q(env, 'UPDATE spa_users SET pass=?, must_change=0 WHERE id=?', await hashPass(p), u.id), q(env, 'DELETE FROM spa_sessions WHERE user_id=? AND token!=?', u.id, await sha(token))]);
    return { body: { ok: true } };
  }
  if (u.must_change) bad('Primero elegí tu contraseña.', 403);
  const admin = u.role === 'admin', mine = u.pro_id || '';

  // agenda: la profesional solo recibe lo suyo, filtrado acá y no en la pantalla
  if (is('GET', '/api/panel/agenda')) {
    const d = isDate(query.date) ? query.date : n.date;
    const [books, blocks, hours, pros, rooms, cfg] = await Promise.all([
      admin ? all(env, VISTA + ' WHERE b.date=? ORDER BY b.s', d) : all(env, VISTA + ' WHERE b.date=? AND (b.pro_id=? OR b.pro2_id=?) ORDER BY b.s', d, mine, mine),
      admin ? all(env, 'SELECT * FROM spa_blocks WHERE date=? ORDER BY s', d) : all(env, 'SELECT * FROM spa_blocks WHERE date=? AND ref=? ORDER BY s', d, 'p:' + mine),
      admin ? all(env, 'SELECT * FROM spa_hours WHERE dow=?', dow(d)) : all(env, 'SELECT * FROM spa_hours WHERE dow=? AND pro_id=?', dow(d), mine),
      admin ? all(env, 'SELECT * FROM spa_pros ORDER BY ord') : all(env, 'SELECT * FROM spa_pros WHERE id=?', mine),
      admin ? all(env, 'SELECT * FROM spa_rooms ORDER BY ord') : [], settings(env)]);
    return { body: { date: d, now: n, closed: cfg.closed.includes(d), bookings: books.map(({ token: _, ...b }) => b), blocks, hours, pros, rooms } };
  }
  if (is('GET', '/api/panel/base')) {
    const [pros, users, services, rooms, ps, rs, hours, cfg] = await Promise.all([
      admin ? all(env, 'SELECT * FROM spa_pros ORDER BY ord') : all(env, 'SELECT * FROM spa_pros WHERE id=?', mine),
      admin ? all(env, "SELECT id,email,pro_id,must_change,active FROM spa_users WHERE role='pro'") : [],
      all(env, 'SELECT * FROM spa_services ORDER BY ord'), admin ? all(env, 'SELECT * FROM spa_rooms ORDER BY ord') : [], all(env, 'SELECT * FROM spa_pro_services'), admin ? all(env, 'SELECT * FROM spa_room_services') : [],
      admin ? all(env, 'SELECT * FROM spa_hours') : all(env, 'SELECT * FROM spa_hours WHERE pro_id=?', mine), settings(env)]);
    return { body: { pros: pros.map(p => ({ ...p, services: ps.filter(x => x.pro_id === p.id).map(x => x.service_id), hours: hours.filter(h => h.pro_id === p.id), account: users.find(x => x.pro_id === p.id) || null })),
      services: services.map(s => ({ ...s, rooms: rs.filter(x => x.service_id === s.id).map(x => x.room_id) })), rooms, settings: cfg } };
  }
  if (is('GET', '/api/panel/slots')) {
    if (!isDate(query.date)) bad('Elegí un día.');
    const b = query.booking ? await own(env, query.booking, admin, mine) : null;
    const svc = b ? await one(env, 'SELECT * FROM spa_services WHERE id=?', b.service_id) : await getService(env, query.service);
    const kid = b ? await one(env, "SELECT * FROM spa_bookings WHERE parent=? AND status!='cancel'", b.id) : null, x = kid ? await one(env, 'SELECT * FROM spa_services WHERE id=?', kid.service_id) : !b && query.extra ? await extraOf(env, svc) : null;
    const w = await world(env, query.date, query.date);
    return { body: { slots: slotsOf(w, svc, query.date, admin ? query.pro || '' : mine, minStart(query.date, false), b?.id, x, kid?.id) } };
  }
  if (is('POST', '/api/panel/bookings')) {
    const svc = await getService(env, body.service);
    await createBooking(env, svc, { date: body.date, s: body.s, pro: admin ? body.pro || '' : mine, name: body.name, phone: body.phone, note: body.note, extra: !!body.extra, origin: 'panel' });
    return { body: { ok: true } };
  }
  let m;
  if (method === 'POST' && (m = path.match(/^\/api\/panel\/bookings\/(\w[\w-]*)\/(status|move)$/))) {
    const b = await own(env, m[1], admin, mine);
    if (m[2] === 'status') {
      const st = body.status; if (!['ok', 'done', 'noshow', 'cancel'].includes(st)) bad('Estado inválido.');
      if (b.status === 'cancel') bad('Ese turno está cancelado. Cargá uno nuevo.', 409);
      if (st === 'cancel') await cancel(env, b.id); else await q(env, "UPDATE spa_bookings SET status=? WHERE id=? OR (parent=? AND status!='cancel')", st, b.id, b.id).run();
      return { body: { ok: true } };
    }
    if (b.status !== 'ok') bad('Solo se puede mover un turno confirmado.', 409);
    const svc = await one(env, 'SELECT * FROM spa_services WHERE id=?', b.service_id);
    const kid = await one(env, "SELECT * FROM spa_bookings WHERE parent=? AND status!='cancel'", b.id), xs = kid && await one(env, 'SELECT * FROM spa_services WHERE id=?', kid.service_id);
    await place(env, svc, { date: body.date, s: body.s, pro: admin ? body.pro || '' : mine, skip: b.id, old: b, extra: xs, xskip: kid?.id },
      (id, x, xid, k) => [q(env, 'UPDATE spa_bookings SET date=?,s=?,e=?,busy=?,pro_id=?,pro2_id=?,room_id=? WHERE id=?', x.date, x.s, x.e, x.busy, x.pro_id, x.pro2_id, x.room_id, id),
        ...(k ? [q(env, 'UPDATE spa_bookings SET date=?,s=?,e=?,busy=?,room_id=? WHERE id=?', body.date, k.s, k.e, k.busy, k.room_id, xid)] : [])]);
    return { body: { ok: true } };
  }
  // bloqueos: la administradora bloquea a cualquiera o un box; la profesional, solo a sí misma
  if (is('POST', '/api/panel/blocks')) {
    const ref = admin ? String(body.ref || '') : 'p:' + mine;
    if (!await one(env, ref.startsWith('p:') ? 'SELECT id FROM spa_pros WHERE id=?' : 'SELECT id FROM spa_rooms WHERE id=?', ref.slice(2))) bad('Elegí qué bloquear.');
    if (!isDate(body.date) || body.date < n.date) bad('Elegí un día de hoy en adelante.');
    const s = int(body.s, 0, 1435, 'el inicio'), e = int(body.e, 5, 1440, 'el final'); if (e <= s) bad('El final tiene que ser después del inicio.');
    const id = uid();
    try { await env.DB.batch([lockStmt(env, ref, body.date, s, e, id), q(env, 'INSERT INTO spa_blocks VALUES(?,?,?,?,?,?)', id, ref, body.date, s, e, txt(body.note, 80))]); }
    catch (x) { if (isClash(x)) bad('Ya hay un turno o un bloqueo en ese horario. Movelo primero.', 409); throw x; }
    return { body: { ok: true } };
  }
  if (method === 'DELETE' && (m = path.match(/^\/api\/panel\/blocks\/([\w-]+)$/))) {
    const b = await one(env, 'SELECT * FROM spa_blocks WHERE id=?', m[1]); if (!b || (!admin && b.ref !== 'p:' + mine)) bad('No encontramos ese bloqueo.', 404);
    await env.DB.batch([q(env, 'DELETE FROM spa_locks WHERE owner=?', b.id), q(env, 'DELETE FROM spa_blocks WHERE id=?', b.id)]); return { body: { ok: true } };
  }
  if (method === 'POST' && (m = path.match(/^\/api\/panel\/hours\/([\w-]+)$/))) {
    const id = m[1]; if (!admin && id !== mine) bad('Solo podés cambiar tus horarios.', 403);
    if (!await one(env, 'SELECT id FROM spa_pros WHERE id=?', id)) bad('No encontramos a esa profesional.', 404);
    const hs = (Array.isArray(body.hours) ? body.hours : []).slice(0, 7).map(h => { const s = int(h.s, 0, 1435, 'los horarios'), e = int(h.e, 5, 1440, 'los horarios'); if (e <= s) bad('El final tiene que ser después del inicio.'); return [id, int(h.dow, 0, 6, 'los días'), s, e]; });
    if (new Set(hs.map(h => h[1])).size !== hs.length) bad('Hay un día repetido.');
    await env.DB.batch([q(env, 'DELETE FROM spa_hours WHERE pro_id=?', id), ...hs.map(h => q(env, 'INSERT INTO spa_hours VALUES(?,?,?,?)', ...h))]); return { body: { ok: true } };
  }

  // ---------- de acá para abajo, solo la administradora ----------
  if (!admin) bad('Eso lo maneja la administradora.', 403);
  const ids = async (list, table) => { const ok = new Set((await all(env, `SELECT id FROM spa_${table}`)).map(x => x.id)); return [...new Set(Array.isArray(list) ? list : [])].filter(x => ok.has(x)); };
  const nextOrd = async t => (await one(env, `SELECT COALESCE(MAX(ord),0)+1 o FROM spa_${t}`)).o;

  if (is('POST', '/api/panel/pros')) { // alta o edición; con correo crea la cuenta
    const isNew = !body.id, id = body.id ? String(body.id) : uid(), cur = isNew ? null : await one(env, 'SELECT * FROM spa_pros WHERE id=?', id) || bad('No encontramos a esa profesional.', 404);
    const name = txt(body.name, 60, 'el nombre'), title = txt(body.title, 80), sv = await ids(body.services, 'services');
    const acc = isNew ? null : await one(env, 'SELECT * FROM spa_users WHERE pro_id=?', id), mail = body.email ? email(body.email) : '';
    if (acc && !mail) bad('Falta el correo.');
    if (mail) await freeEmail(env, mail, acc?.id);
    const o = isNew ? await nextOrd('pros') : cur.ord, st = [], pass = mail && !acc ? tempPass() : '';
    st.push(isNew ? q(env, 'INSERT INTO spa_pros VALUES(?,?,?,?,1,?)', id, name, title, COLORES[(o - 1) % COLORES.length], o) : q(env, 'UPDATE spa_pros SET name=?,title=? WHERE id=?', name, title, id));
    st.push(q(env, 'DELETE FROM spa_pro_services WHERE pro_id=?', id), ...sv.map(s => q(env, 'INSERT INTO spa_pro_services VALUES(?,?)', id, s)));
    if (isNew) for (const d of [1, 2, 3, 4, 5]) st.push(q(env, 'INSERT INTO spa_hours VALUES(?,?,?,?)', id, d, 600, 1080));
    if (acc) st.push(q(env, 'UPDATE spa_users SET name=?,email=? WHERE id=?', name, mail, acc.id));
    if (pass) st.push(q(env, "INSERT INTO spa_users(id,email,name,role,pro_id,pass,must_change) VALUES(?,?,?,'pro',?,?,1)", uid(), mail, name, id, await hashPass(pass)));
    await env.DB.batch(st); return { body: { id, email: mail, tempPassword: pass } };
  }
  if (method === 'POST' && (m = path.match(/^\/api\/panel\/pros\/([\w-]+)\/(reset|active)$/))) {
    const p = await one(env, 'SELECT * FROM spa_pros WHERE id=?', m[1]) || bad('No encontramos a esa profesional.', 404), acc = await one(env, 'SELECT * FROM spa_users WHERE pro_id=?', p.id);
    const kill = acc ? [q(env, 'DELETE FROM spa_sessions WHERE user_id=?', acc.id)] : [];
    if (m[2] === 'reset') { if (!acc) bad('Todavía no tiene cuenta.'); const pass = tempPass(); await env.DB.batch([q(env, 'UPDATE spa_users SET pass=?,must_change=1 WHERE id=?', await hashPass(pass), acc.id), ...kill]); return { body: { email: acc.email, tempPassword: pass } }; }
    const on = body.active ? 1 : 0, left = on ? 0 : (await one(env, "SELECT COUNT(*) c FROM spa_bookings WHERE status='ok' AND date>=? AND (pro_id=? OR pro2_id=?)", n.date, p.id, p.id)).c;
    await env.DB.batch([q(env, 'UPDATE spa_pros SET active=? WHERE id=?', on, p.id), ...(on ? [] : kill)]); return { body: { pending: left } };
  }
  if (is('POST', '/api/panel/services')) {
    const isNew = !body.id, id = body.id ? String(body.id) : uid(); if (!isNew && !await one(env, 'SELECT id FROM spa_services WHERE id=?', id)) bad('No encontramos ese servicio.', 404);
    const rooms = await ids(body.rooms, 'rooms'), dur = int(body.duration, 10, 480, 'la duración'), buf = int(body.buffer, 0, 120, 'la preparación'); if (dur % 5 || buf % 5) bad('La duración y la preparación van de a 5 minutos.');
    const extra = String(body.extra || ''); if (extra && (extra === id || !await one(env, 'SELECT id FROM spa_services WHERE id=? AND staff=0', extra))) bad('El agregado tiene que ser un servicio sin terapeuta.');
    if (body.active && !rooms.length) bad('Elegí al menos un box donde se pueda hacer.');
    const v = [txt(body.name, 80, 'el nombre'), txt(body.category, 40, 'la categoría'), txt(body.descr, 240), dur, buf, int(body.price, 0, 99999999, 'el precio'), int(body.staff, 0, 2, 'cuántas terapeutas necesita'), txt(body.promo, 60), int(body.was || 0, 0, 99999999, 'el precio anterior'), int(body.people || 1, 1, 2, 'para cuántas personas'), extra, extra ? int(body.extra_price || 0, 0, 99999999, 'el precio del agregado') : 0, body.active ? 1 : 0];
    await env.DB.batch([isNew ? q(env, 'INSERT INTO spa_services(name,category,descr,duration,buffer,price,staff,promo,was,people,extra,extra_price,active,id,ord) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...v, id, await nextOrd('services')) : q(env, 'UPDATE spa_services SET name=?,category=?,descr=?,duration=?,buffer=?,price=?,staff=?,promo=?,was=?,people=?,extra=?,extra_price=?,active=? WHERE id=?', ...v, id),
      q(env, 'DELETE FROM spa_room_services WHERE service_id=?', id), ...rooms.map(r => q(env, 'INSERT INTO spa_room_services VALUES(?,?)', r, id))]); return { body: { id } };
  }
  if (is('POST', '/api/panel/rooms')) {
    const id = body.id ? String(body.id) : uid(), v = [txt(body.name, 40, 'el nombre'), txt(body.note, 100), body.active ? 1 : 0];
    if (body.id) { if (!await one(env, 'SELECT id FROM spa_rooms WHERE id=?', id)) bad('No encontramos ese box.', 404); await q(env, 'UPDATE spa_rooms SET name=?,note=?,active=? WHERE id=?', ...v, id).run(); }
    else await q(env, 'INSERT INTO spa_rooms(name,note,active,id,ord) VALUES(?,?,?,?,?)', ...v, id, await nextOrd('rooms')).run();
    return { body: { id } };
  }
  if (is('POST', '/api/panel/settings')) {
    const closed = [...new Set((Array.isArray(body.closed) ? body.closed : []).filter(isDate))].sort().slice(0, 200);
    await env.DB.batch(Object.entries({ name: txt(body.name, 60, 'el nombre'), address: txt(body.address, 120), phone: txt(body.phone, 25), closed: JSON.stringify(closed) }).map(([k, v]) => q(env, 'INSERT INTO spa_kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v))); return { body: { ok: true } };
  }
  if (demo && is('POST', '/api/panel/reset-demo')) { await resetDemo(env); return { body: { ok: true }, session: { token: '', maxAge: 0 } }; }
  bad('No existe.', 404);
}
const cancel = (env, id) => env.DB.batch([q(env, 'DELETE FROM spa_locks WHERE owner=? OR owner IN (SELECT id FROM spa_bookings WHERE parent=?)', id, id), q(env, "UPDATE spa_bookings SET status='cancel' WHERE id=? OR parent=?", id, id)]);
async function own(env, id, admin, mine) {
  const b = await one(env, 'SELECT * FROM spa_bookings WHERE id=?', String(id)); if (!b || (!admin && b.pro_id !== mine && b.pro2_id !== mine)) bad('No encontramos ese turno.', 404); return b;
}

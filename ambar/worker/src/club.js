// Club de clientes (motor de Zenix Club) integrado en la app de turnos de Estudio Ámbar.
// Copia adaptada de flama/worker/src/club.js: el "pedido" pasa a ser el "turno" y el sello se suma cuando el
// salón marca el turno como Atendido. Usa la misma D1 de la app (tablas en ../club.sql) y los ajustes del club
// (guardados aparte, en kv 'club').
//
// Reglas:
// - Al cliente lo identifica su teléfono (10 dígitos, Argentina). Entra al club solo, con su primera reserva.
// - 1 sello por turno cobrado en el salón (estado 'attended' = Cobrado; si lo cobrado llega al monto mínimo). Un turno suma una sola vez; si se deshace
//   (vuelve a confirmado) o se cancela, el sello se descuenta.
// - Con `goal` sellos gana el premio. Lo usa al reservar con su link de tarjeta (token) y para el mismo teléfono:
//   se descuenta al reservar y se devuelve si el turno se cancela.
// - Referidos: si llega con el link de un cliente, en su primer turno atendido ganan `refBonus` sellos los dos.

export const CLUB_DEFAULTS = { enabled: true, goal: 8, reward: 'Una mascarilla hidratante de regalo', rewardItem: null, minOrder: 0, welcome: 0, refBonus: 1, reviewUrl: '', reviewAfter: 3 };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const rand = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => ALPHA[x % ALPHA.length]).join('');
const s = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
export class ClubError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (st, m) => { throw new ClubError(st, m); };
const DONE = 'attended', CANCELLED = 'cancelled', NOSHOW = 'noshow';
// el premio vuelve a la tarjeta si el turno se cancela o la clienta no vino
const refunds = st => st === CANCELLED || st === NOSHOW;

// Celular argentino a 10 dígitos (característica + número), sin 0, 15, 54 ni 9.
export function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.startsWith('54')) d = d.slice(2).replace(/^9/, '');
  if (d.length === 12) { const m = d.match(/^(\d{2,4})15(\d+)$/); if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2]; }
  return d;
}

export const clubOf = settings => ({ ...CLUB_DEFAULTS, ...(settings?.club || {}) });
/** Ajustes del club que puede ver cualquiera (la página los usa para mostrar el club). */
export const publicClub = settings => { const c = clubOf(settings); return { enabled: c.enabled, goal: c.goal, reward: c.reward, rewardItem: c.rewardItem, minOrder: c.minOrder, refBonus: c.refBonus }; };
export function cleanClub(d = {}, prev = {}) {
  const p = { ...CLUB_DEFAULTS, ...prev };
  const ri = d.rewardItem && typeof d.rewardItem === 'object' && s(d.rewardItem.id, 100) ? { id: s(d.rewardItem.id, 100), variant: s(d.rewardItem.variant, 50) } : null;
  return {
    enabled: d.enabled !== undefined ? !!d.enabled : p.enabled,
    goal: int(d.goal ?? p.goal, 3, 20, 8),
    reward: s(d.reward ?? p.reward, 90) || CLUB_DEFAULTS.reward,
    rewardItem: 'rewardItem' in d ? ri : p.rewardItem,
    minOrder: int(d.minOrder ?? p.minOrder, 0, 100000000, 0),
    welcome: int(d.welcome ?? p.welcome, 0, 5, 0),
    refBonus: int(d.refBonus ?? p.refBonus, 0, 5, 1),
    reviewUrl: /^https:\/\/\S{4,300}$/.test(s(d.reviewUrl ?? p.reviewUrl, 300)) ? s(d.reviewUrl ?? p.reviewUrl, 300) : '',
    reviewAfter: int(d.reviewAfter ?? p.reviewAfter, 1, 50, 3),
  };
}

const ev = (db, cid, type, n, ref = null) => db.prepare('INSERT INTO club_events (cid, ts, type, n, ref) VALUES (?, ?, ?, ?, ?)').bind(cid, Date.now(), type, n, ref);
const byToken = (db, t) => /^[A-Za-z0-9]{6,20}$/.test(String(t || '')) ? db.prepare('SELECT * FROM club_customers WHERE token = ?').bind(t).first() : null;

/** Busca al cliente por teléfono o lo crea. Devuelve {customer, created}. */
export async function ensureCustomer(db, club, phone, name, refToken = '') {
  const p = normPhone(phone);
  if (p.length < 8) fail(400, 'Revisá el teléfono.');
  const c = await db.prepare('SELECT * FROM club_customers WHERE phone = ?').bind(p).first();
  if (c) { if (name && s(name, 80) !== c.name) await db.prepare('UPDATE club_customers SET name = ? WHERE id = ?').bind(s(name, 80), c.id).run(); return { customer: { ...c, name: s(name, 80) || c.name }, created: false }; }
  const ref = refToken ? await byToken(db, refToken) : null;
  const n = { id: rand(12), token: rand(10), phone: p, name: s(name, 80) || 'Cliente', created: Date.now(), stamps: club.welcome };
  const stmts = [db.prepare('INSERT INTO club_customers (id, token, phone, name, created, last, stamps, total, referred_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(n.id, n.token, n.phone, n.name, n.created, n.created, n.stamps, n.stamps, ref && ref.phone !== p ? ref.id : null)];
  if (club.welcome) stmts.push(ev(db, n.id, 'welcome', club.welcome));
  try { await db.batch(stmts); } catch { return ensureCustomer(db, club, phone, name); } // carrera: lo creó otra reserva
  return { customer: await db.prepare('SELECT * FROM club_customers WHERE id = ?').bind(n.id).first(), created: true };
}

/** Antes de guardar un turno: resuelve el cliente y valida el premio. Devuelve lo que hay que guardar en el turno. */
export async function prepareBooking(db, settings, { phone, name, token, useReward, ref }) {
  const club = clubOf(settings);
  if (!club.enabled) {
    if (useReward) fail(409, 'El club de clientes no está activo.');
    return null;
  }
  const { customer, created } = await ensureCustomer(db, club, phone, name, ref);
  const own = token ? await byToken(db, token) : null;
  // el premio solo se usa con el link de la tarjeta (token) y para el mismo teléfono
  let reward = false;
  if (useReward) {
    if (!own || own.id !== customer.id) fail(403, 'Para usar el premio abrí tu tarjeta del club desde el link que te mandamos, y reservá con el mismo teléfono.');
    if (own.stamps < club.goal) fail(409, 'Todavía no completaste la tarjeta del club.');
    reward = true;
  }
  return { club, customer, created, reward, showToken: created || (own && own.id === customer.id) };
}

/** Después de guardar el turno: descuenta el premio usado. */
export async function afterBooking(db, prep, bookingId) {
  if (!prep) return null;
  const { club, customer } = prep;
  if (prep.reward) await db.batch([db.prepare('UPDATE club_customers SET stamps = stamps - ?, redeemed = redeemed + 1 WHERE id = ? AND stamps >= ?').bind(club.goal, customer.id, club.goal), ev(db, customer.id, 'redeem', club.goal, 'turno:' + bookingId)]);
  const c = await db.prepare('SELECT * FROM club_customers WHERE id = ?').bind(customer.id).first();
  return { token: prep.showToken ? c.token : null, stamps: prep.showToken ? c.stamps : null, goal: club.goal, reward: club.reward, rewardUsed: prep.reward, minOrder: club.minOrder, isNew: prep.created };
}

/**
 * Cambio de estado de un turno: suma el sello al marcarlo Atendido, lo quita si se deshace o se cancela,
 * y devuelve el premio si se cancela. `booking` = { id, club_cid, reward, price }.
 */
export async function onBookingStatus(db, settings, booking, status) {
  if (!booking.club_cid) return;
  const club = clubOf(settings), ref = 'turno:' + booking.id, cid = booking.club_cid;
  const has = async type => db.prepare('SELECT * FROM club_events WHERE type = ? AND ref = ?').bind(type, ref).first();
  const stmts = [];
  const stamp = await has('stamp');
  if (status === DONE && !stamp) {
    if (Number(booking.price || 0) >= club.minOrder) {
      const c = await db.prepare('SELECT * FROM club_customers WHERE id = ?').bind(cid).first();
      if (c) {
        stmts.push(db.prepare('UPDATE club_customers SET stamps = stamps + 1, total = total + 1, visits = visits + 1, last = ? WHERE id = ?').bind(Date.now(), cid), ev(db, cid, 'stamp', 1, ref));
        // referido: en su primer turno atendido ganan los dos
        if (c.referred_by && !c.ref_paid && club.refBonus > 0) {
          stmts.push(db.prepare('UPDATE club_customers SET ref_paid = 1, stamps = stamps + ?, total = total + ? WHERE id = ?').bind(club.refBonus, club.refBonus, cid), ev(db, cid, 'ref', club.refBonus, 'ref:' + booking.id),
            db.prepare('UPDATE club_customers SET stamps = stamps + ?, total = total + ? WHERE id = ?').bind(club.refBonus, club.refBonus, c.referred_by), ev(db, c.referred_by, 'ref', club.refBonus, 'refby:' + booking.id));
        }
      }
    }
  }
  if (status !== DONE && stamp) {
    stmts.push(db.prepare('UPDATE club_customers SET stamps = stamps - ?, total = total - ?, visits = visits - 1 WHERE id = ?').bind(stamp.n, stamp.n, cid), db.prepare('DELETE FROM club_events WHERE id = ?').bind(stamp.id));
    for (const type of ['ref:', 'refby:']) {
      const r = await db.prepare("SELECT * FROM club_events WHERE type = 'ref' AND ref = ?").bind(type + booking.id).first();
      if (r) stmts.push(db.prepare('UPDATE club_customers SET stamps = stamps - ?, total = total - ?' + (type === 'ref:' ? ', ref_paid = 0' : '') + ' WHERE id = ?').bind(r.n, r.n, r.cid), db.prepare('DELETE FROM club_events WHERE id = ?').bind(r.id));
    }
  }
  if (booking.reward) {
    const red = await has('redeem');
    if (refunds(status) && red) stmts.push(db.prepare('UPDATE club_customers SET stamps = stamps + ?, redeemed = redeemed - 1 WHERE id = ?').bind(red.n, cid), db.prepare('DELETE FROM club_events WHERE id = ?').bind(red.id));
    if (!refunds(status) && !red) {
      // vuelve de cancelado: se vuelve a descontar si le alcanzan los sellos; si no, el turno sigue sin premio
      const c = await db.prepare('SELECT stamps FROM club_customers WHERE id = ?').bind(cid).first();
      if (c && c.stamps >= club.goal) stmts.push(db.prepare('UPDATE club_customers SET stamps = stamps - ?, redeemed = redeemed + 1 WHERE id = ?').bind(club.goal, cid), ev(db, cid, 'redeem', club.goal, ref));
      else stmts.push(db.prepare('UPDATE bookings SET reward = 0 WHERE id = ?').bind(booking.id));
    }
  }
  if (stmts.length) await db.batch(stmts);
}

/** Tarjeta pública del cliente (con su link). */
export async function publicCard(db, settings, token) {
  const club = clubOf(settings);
  const c = await byToken(db, token);
  if (!c || !club.enabled) fail(404, 'No encontramos tu tarjeta.');
  return { name: c.name, stamps: c.stamps, goal: club.goal, ready: c.stamps >= club.goal, reward: club.reward, visits: c.visits, redeemed: c.redeemed, since: c.created, token: c.token,
    refBonus: club.refBonus, minOrder: club.minOrder, review: c.visits >= club.reviewAfter ? club.reviewUrl : '' };
}

/** Sellos y link de varios clientes a la vez (para mostrar en cada turno del panel). */
export async function clubInfo(db, ids) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return {};
  const out = {};
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const r = await db.prepare(`SELECT id, token, stamps, name FROM club_customers WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const c of r.results) out[c.id] = { stamps: c.stamps, token: c.token };
  }
  return out;
}

/** Datos del club para el panel. */
export async function adminClub(db, settings) {
  const [cs, es] = await db.batch([
    db.prepare('SELECT id, token, phone, name, created, last, stamps, total, visits, redeemed, referred_by FROM club_customers ORDER BY last DESC LIMIT 2000'),
    db.prepare('SELECT * FROM club_events WHERE ts > ? ORDER BY ts DESC LIMIT 400').bind(Date.now() - 60 * 86400000),
  ]);
  return { club: clubOf(settings), customers: cs.results, events: es.results };
}

/** Acciones manuales del panel (clientes que vienen sin reservar por la página). */
export async function adminAction(db, settings, { action, cid, name, phone }) {
  const club = clubOf(settings);
  if (action === 'add') return (await ensureCustomer(db, club, phone, s(name, 80) || 'Cliente')).customer;
  const c = await db.prepare('SELECT * FROM club_customers WHERE id = ?').bind(String(cid || '')).first();
  if (!c) fail(404, 'Cliente no encontrado.');
  if (action === 'stamp') await db.batch([db.prepare('UPDATE club_customers SET stamps = stamps + 1, total = total + 1, visits = visits + 1, last = ? WHERE id = ?').bind(Date.now(), c.id), ev(db, c.id, 'stamp', 1, 'manual:' + rand(8))]);
  else if (action === 'redeem') {
    if (c.stamps < club.goal) fail(409, 'Todavía no completó la tarjeta.');
    await db.batch([db.prepare('UPDATE club_customers SET stamps = stamps - ?, redeemed = redeemed + 1, last = ? WHERE id = ?').bind(club.goal, Date.now(), c.id), ev(db, c.id, 'redeem', club.goal, 'manual:' + rand(8))]);
  } else if (action === 'undo') {
    // deshace el último movimiento manual de los últimos 10 minutos
    const e = await db.prepare("SELECT * FROM club_events WHERE cid = ? AND ref LIKE 'manual:%' AND ts > ? ORDER BY ts DESC LIMIT 1").bind(c.id, Date.now() - 10 * 60000).first();
    if (!e) fail(400, 'No hay nada para deshacer (solo los últimos 10 minutos).');
    await db.batch([e.type === 'stamp' ? db.prepare('UPDATE club_customers SET stamps = stamps - 1, total = total - 1, visits = visits - 1 WHERE id = ?').bind(c.id) : db.prepare('UPDATE club_customers SET stamps = stamps + ?, redeemed = redeemed - 1 WHERE id = ?').bind(e.n, c.id), db.prepare('DELETE FROM club_events WHERE id = ?').bind(e.id)]);
  } else if (action === 'delete') {
    await db.batch([db.prepare('DELETE FROM club_events WHERE cid = ?').bind(c.id), db.prepare('DELETE FROM club_customers WHERE id = ?').bind(c.id), db.prepare('UPDATE bookings SET club_cid = NULL WHERE club_cid = ?').bind(c.id)]);
    return { ok: true };
  } else fail(400, 'Acción inválida.');
  return db.prepare('SELECT * FROM club_customers WHERE id = ?').bind(c.id).first();
}

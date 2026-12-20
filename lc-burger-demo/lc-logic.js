/* LC Burger · reglas de negocio compartidas.
   Las usan la carta/panel en modo local (navegador) y el Worker de Cloudflare, para que el precio,
   el cupón, el club y el horario se calculen siempre igual. Sin dependencias, sin DOM. */

export const STATUS = { pendiente: 'Pendiente', preparando: 'En preparación', listo: 'Listo', entregado: 'Entregado', cancelado: 'Cancelado' };
export const FLOW = ['pendiente', 'preparando', 'listo', 'entregado'];
export const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export const int = (v, min, max, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
export const text = (v, max) => String(v ?? '').trim().slice(0, max);
export const money = n => '$' + (Math.round(Number(n)) || 0).toLocaleString('es-AR');
/** clave estable de un teléfono argentino: los últimos 10 dígitos */
export const phoneKey = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : d; };

export class QuoteError extends Error { constructor(message, field = '') { super(message); this.field = field; } }

/* ---------- valores iniciales ---------- */
export const DEFAULT_PRODUCTS = [
  { id: 'doble', name: 'Doble con papas', description: 'Hamburguesa doble con cheddar y papas fritas.', price: 11900, oldPrice: 0, img: './img/doble.webp', category: 'Hamburguesas', active: true, extras: [{ name: 'Panceta', price: 1500 }, { name: 'Huevo', price: 1000 }, { name: 'Cheddar extra', price: 1200 }] },
  { id: 'papas', name: 'Papas con cheddar y panceta', description: 'Papas fritas bañadas en cheddar con panceta crocante.', price: 8400, oldPrice: 0, img: './img/papas.webp', category: 'Para compartir', active: true, extras: [{ name: 'Salsa picante', price: 600 }] },
  { id: 'combo', name: 'Combo selección', description: '5 hamburguesas dobles, papas y salsas para compartir.', price: 54900, oldPrice: 59900, img: './img/combo.webp', category: 'Combos', active: true, extras: [] },
  { id: 'empanadas', name: 'Empanadas caseras de pescado', description: 'Empanadas horneadas, porción de muestra.', price: 7900, oldPrice: 0, img: './img/empanadas.webp', category: 'Para compartir', active: true, extras: [] },
];
const week = () => DAYS.map((_, i) => ({ on: true, from: '20:00', to: i === 5 || i === 6 ? '01:00' : '00:00' }));
export const DEFAULT_SETTINGS = {
  name: 'LC Burger', tagline: 'Locos por los Sabores', whatsapp: '', hours: 'Todos los días desde las 20:00 (horario de muestra)',
  deliveryFee: 2500, minOrder: 0, open: true, auto: false, schedule: week(),
  zones: [{ name: 'Centro', fee: 2500 }, { name: 'Barrios cercanos', fee: 3500 }],
  club: { on: true, goal: 8, reward: 4000 }, recompraDays: 30,
};

/* ---------- limpieza de datos (todo lo que entra pasa por acá) ---------- */
const imgOk = u => (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(u) || /^\.\/img\/[\w.-]+$/.test(u) || /^\/api\/img\/[\w-]{1,80}$/.test(u)) ? u : '';
export function cleanProduct(p, i = 0) {
  if (!p || typeof p !== 'object') return null;
  const name = text(p.name, 60); if (!name) return null;
  const seen = new Set();
  const extras = (Array.isArray(p.extras) ? p.extras : []).slice(0, 12).map(e => ({ name: text(e?.name, 40), price: int(e?.price, 0, 999999) }))
    .filter(e => e.name && !seen.has(e.name.toLowerCase()) && seen.add(e.name.toLowerCase()));
  const price = int(p.price, 0, 9999999), old = int(p.oldPrice, 0, 9999999);
  return { id: String(p.id || 'p' + Date.now().toString(36) + i).replace(/[^\w-]/g, '').slice(0, 40) || 'p' + i, name, description: text(p.description, 160), price,
    oldPrice: old > price ? old : 0, img: imgOk(String(p.img || '')), category: text(p.category, 30) || 'Otros', active: p.active !== false, extras };
}
export function cleanProducts(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, 80).map(cleanProduct).filter(p => p && !seen.has(p.id) && seen.add(p.id));
}
const hhmm = (v, d) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d;
export function cleanSettings(s) {
  s = { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) };
  const sched = Array.isArray(s.schedule) ? s.schedule : [];
  const zseen = new Set();
  const club = s.club && typeof s.club === 'object' ? s.club : {};
  return {
    name: text(s.name, 40) || 'LC Burger', tagline: text(s.tagline, 60), whatsapp: String(s.whatsapp || '').replace(/\D/g, '').slice(0, 15), hours: text(s.hours, 80),
    deliveryFee: int(s.deliveryFee, 0, 99999, 2500), minOrder: int(s.minOrder, 0, 999999), open: s.open !== false, auto: s.auto === true,
    schedule: DAYS.map((_, i) => ({ on: sched[i]?.on !== false, from: hhmm(sched[i]?.from, '20:00'), to: hhmm(sched[i]?.to, '00:00') })),
    zones: (Array.isArray(s.zones) ? s.zones : []).slice(0, 12).map(z => ({ name: text(z?.name, 40), fee: int(z?.fee, 0, 99999) })).filter(z => z.name && !zseen.has(z.name.toLowerCase()) && zseen.add(z.name.toLowerCase())),
    club: { on: club.on !== false, goal: int(club.goal, 2, 30, 8), reward: int(club.reward, 0, 999999, 4000) },
    recompraDays: [15, 30, 60].includes(Number(s.recompraDays)) ? Number(s.recompraDays) : 30,
  };
}
export function cleanCoupon(c) {
  if (!c || typeof c !== 'object') return null;
  const code = String(c.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20); if (code.length < 3) return null;
  const type = c.type === 'fixed' ? 'fixed' : 'percent';
  const value = type === 'percent' ? int(c.value, 1, 100, 10) : int(c.value, 1, 999999, 1000);
  return { code, type, value, minOrder: int(c.minOrder, 0, 999999), maxUses: int(c.maxUses, 0, 99999), firstOrderOnly: c.firstOrderOnly === true, active: c.active !== false };
}
export function cleanOrder(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return null;
  const items = o.items.slice(0, 60).map(r => ({ id: text(r.id, 40), name: text(r.name, 60), extras: (Array.isArray(r.extras) ? r.extras : []).slice(0, 12).map(x => text(x, 40)).filter(Boolean), n: int(r.n, 1, 99, 1), unit: int(r.unit ?? r.price, 0, 9999999) })).filter(r => r.name);
  if (!items.length) return null;
  const subtotal = int(o.subtotal ?? items.reduce((s, r) => s + r.unit * r.n, 0), 0, 99999999), delivery = int(o.delivery, 0, 99999), discount = int(o.discount, 0, 99999999);
  return { id: int(o.id, 1, 99999999, 0), created: int(o.created, 0, 9e15, 0), updated: int(o.updated ?? o.created, 0, 9e15, 0), status: STATUS[o.status] ? o.status : 'pendiente',
    name: text(o.name, 60) || 'Cliente', phone: String(o.phone || '').replace(/[^\d+]/g, '').slice(0, 16), mode: o.mode === 'Envío' ? 'Envío' : 'Retiro', address: text(o.address, 120), zone: text(o.zone, 40),
    pay: o.pay === 'Transferencia' ? 'Transferencia' : 'Efectivo', notes: text(o.notes, 200), items, subtotal, delivery, discount, coupon: text(o.coupon, 20), reward: o.reward ? 1 : 0,
    total: int(o.total ?? subtotal - discount + delivery, 0, 99999999) };
}

/* ---------- horario ---------- */
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** hora de Argentina (UTC-3 todo el año) */
export function argTime(ts) { const d = new Date(ts - 3 * 3600000); return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes(), date: d.toISOString().slice(0, 10) }; }
export function isOpenNow(settings, ts = Date.now()) {
  if (!settings.open) return false;
  if (!settings.auto) return true;
  const { day, min } = argTime(ts), prev = (day + 6) % 7, t = settings.schedule[day], p = settings.schedule[prev];
  if (t.on) { const a = mins(t.from), b = mins(t.to); if (b > a ? min >= a && min < b : min >= a) return true; }
  if (p.on) { const a = mins(p.from), b = mins(p.to); if (b <= a && min < b) return true; }
  return false;
}
export function openLabel(settings, ts = Date.now()) {
  if (!settings.open) return 'Cerrado por ahora';
  if (settings.auto && !isOpenNow(settings, ts)) return 'Fuera de horario';
  return 'Recibiendo pedidos';
}

/* ---------- club de sellos ---------- */
/** sellos de un teléfono = pedidos entregados − premios canjeados (se deriva siempre de los pedidos) */
export function clubState(orders, phone, club) {
  const k = phoneKey(phone); let delivered = 0, redeemed = 0;
  if (k) for (const o of orders) if (phoneKey(o.phone) === k && o.status !== 'cancelado') { if (o.status === 'entregado') delivered++; if (o.reward) redeemed++; }
  const stamps = Math.max(0, delivered - redeemed * club.goal);
  return { stamps, goal: club.goal, reward: club.reward, ready: club.on && stamps >= club.goal, on: club.on };
}
export function customersFrom(orders, club) {
  const m = new Map();
  for (const o of orders) {
    const k = phoneKey(o.phone) || 'sin-' + o.id; const c = m.get(k) || { key: k, name: o.name, phone: o.phone, orders: 0, spent: 0, last: 0, history: [] };
    c.history.push(o); if (o.created >= c.last) { c.last = o.created; c.name = o.name; c.phone = o.phone || c.phone; }
    if (o.status !== 'cancelado') { c.orders++; c.spent += o.total; } m.set(k, c);
  }
  return [...m.values()].map(c => ({ ...c, ...clubState(orders, c.phone, club) })).sort((a, b) => b.last - a.last);
}

/* ---------- cálculo del pedido (única fuente de verdad del precio) ---------- */
export function lineKey(id, extras) { return [id, ...[...extras].sort()].join('|'); }
export function quote(input, ctx, preview = false) {
  const { products, settings, coupons = [], orders = [], ts = Date.now() } = ctx;
  const i = input && typeof input === 'object' ? input : {};
  if (!preview && !isOpenNow(settings, ts)) throw new QuoteError(settings.open ? 'El local está fuera de horario.' : 'El local está cerrado por ahora.');
  const name = text(i.name, 60); if (!preview && name.length < 2) throw new QuoteError('Escribí tu nombre.', 'name');
  let phone = String(i.phone || '').replace(/[^\d+]/g, '').slice(0, 16); const phoneOk = phone.replace(/\D/g, '').length >= 8;
  if (!phoneOk) { if (!preview) throw new QuoteError('Ingresá un teléfono válido.', 'phone'); phone = ''; }
  const mode = i.mode === 'Envío' ? 'Envío' : 'Retiro', pay = i.pay === 'Transferencia' ? 'Transferencia' : 'Efectivo';
  const address = mode === 'Envío' ? text(i.address, 120) : ''; if (!preview && mode === 'Envío' && address.length < 5) throw new QuoteError('Escribí la dirección de entrega.', 'address');
  let zone = '', delivery = 0;
  if (mode === 'Envío') {
    if (settings.zones.length) { const z = settings.zones.find(x => x.name === i.zone); if (!z) { if (!preview) throw new QuoteError('Elegí la zona de entrega.', 'zone'); } else { zone = z.name; delivery = z.fee; } } else delivery = settings.deliveryFee;
  }
  const raw = Array.isArray(i.items) ? i.items.slice(0, 60) : []; if (!raw.length) throw new QuoteError('Tu carrito está vacío.');
  const items = raw.map(r => {
    const p = products.find(x => x.id === r?.id); if (!p || !p.active) throw new QuoteError('Un producto del carrito ya no está disponible.');
    const names = [...new Set((Array.isArray(r.extras) ? r.extras : []).map(x => String(x)))]; let unit = p.price;
    for (const n of names) { const e = p.extras.find(x => x.name === n); if (!e) throw new QuoteError('Un extra del carrito ya no está disponible.'); unit += e.price; }
    return { id: p.id, name: p.name, extras: names, n: int(r.n, 1, 99, 1), unit };
  });
  const subtotal = items.reduce((s, r) => s + r.unit * r.n, 0);
  if (!preview && settings.minOrder && subtotal < settings.minOrder) throw new QuoteError('El pedido mínimo es ' + money(settings.minOrder) + '.');
  let discount = 0, couponCode = '', reward = 0;
  const code = String(i.coupon || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (code && i.useReward) throw new QuoteError('Usá un cupón o el premio del club, no los dos.', 'coupon');
  if (code) {
    const c = coupons.find(x => x.code === code); if (!c || !c.active) throw new QuoteError('Ese cupón no existe o ya no está activo.', 'coupon');
    if (c.minOrder && subtotal < c.minOrder) throw new QuoteError('Ese cupón pide un pedido de al menos ' + money(c.minOrder) + '.', 'coupon');
    const k = phoneKey(phone), mine = orders.filter(o => phoneKey(o.phone) === k && o.status !== 'cancelado');
    if (c.firstOrderOnly && phone && mine.length) throw new QuoteError('Ese cupón es solo para tu primer pedido.', 'coupon');
    if (c.maxUses && orders.filter(o => o.coupon === c.code && o.status !== 'cancelado').length >= c.maxUses) throw new QuoteError('Ese cupón ya se agotó.', 'coupon');
    discount = Math.min(subtotal, c.type === 'percent' ? Math.round(subtotal * c.value / 100) : c.value); couponCode = c.code;
  } else if (i.useReward) {
    if (!phone) throw new QuoteError('Ingresá tu teléfono para usar el premio.', 'coupon');
    const st = clubState(orders, phone, settings.club); if (!st.ready) throw new QuoteError('Todavía no juntaste los sellos para el premio.', 'coupon');
    discount = Math.min(subtotal, st.reward); reward = 1;
  }
  return { name, phone, mode, address, zone, pay, notes: text(i.notes, 200), items, subtotal, delivery, discount, coupon: couponCode, reward, total: subtotal - discount + delivery };
}

/* ---------- pedidos de ejemplo (demo) ---------- */
export function sampleOrders(products, settings, ts, firstId) {
  const names = ['Lucas Herrera', 'Camila Soto', 'Nahuel Ibarra', 'Valentina Ruiz', 'Tomás Paredes', 'Agustina Vera', 'Matías Quiroga', 'Julieta Ferreyra'];
  const ps = products.filter(p => p.active); if (!ps.length) return [];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const out = []; let id = firstId;
  for (let d = 6; d >= 0; d--) {
    const n = d === 0 ? 4 : 2 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const t = ts - d * 86400000 - Math.floor(rnd() * 3) * 3600000 - Math.floor(rnd() * 3600000) - (d === 0 ? (k + 1) * 11 * 60000 : 0);
      const created = d === 0 ? ts - (k + 1) * 11 * 60000 : t;
      const items = [...ps].sort(() => rnd() - .5).slice(0, 1 + Math.floor(rnd() * 2)).map(p => ({ id: p.id, name: p.name, extras: [], n: p.id === 'combo' || rnd() < .7 ? 1 : 2, unit: p.price }));
      const mode = rnd() < .45 ? 'Envío' : 'Retiro', sub = items.reduce((s, r) => s + r.unit * r.n, 0), zone = mode === 'Envío' && settings.zones.length ? settings.zones[Math.floor(rnd() * settings.zones.length)] : null;
      const delivery = mode === 'Envío' ? (zone ? zone.fee : settings.deliveryFee) : 0, nm = names[Math.floor(rnd() * names.length)];
      out.push({ id: id++, created, updated: created, status: d > 0 ? (rnd() < .1 ? 'cancelado' : 'entregado') : ['pendiente', 'preparando', 'listo', 'entregado'][k % 4], name: nm,
        phone: '2901000' + String(100 + names.indexOf(nm)).padStart(3, '0'), mode, address: mode === 'Envío' ? 'Calle de ejemplo ' + (100 + Math.floor(rnd() * 900)) : '', zone: zone?.name || '',
        pay: rnd() < .6 ? 'Efectivo' : 'Transferencia', notes: '', items, subtotal: sub, delivery, discount: 0, coupon: '', reward: 0, total: sub + delivery });
    }
  }
  return out;
}

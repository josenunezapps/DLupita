/* LC Burger · carta, opciones del producto y carrito */
import LC from './lc-core.js';
const { el, esc, money, int, S, K, L } = LC;

let cart = (() => { const c = LC.read(K.cart, []); return Array.isArray(c) ? c : []; })();
const saved = LC.read(K.cust, {}) || {};
const draft = { name: String(saved.name || ''), phone: String(saved.phone || ''), mode: 'Retiro', zone: '', address: '', pay: 'Efectivo', notes: '', coupon: '' };
let cat = 'Todo', errors = {}, notice = '', receipt = null, applied = { coupon: '', useReward: false }, preview = null, couponMsg = '', club = null, busy = false, opt = null;

const product = id => S.products.find(p => p.id === id);
const unitOf = (p, extras) => p.price + extras.reduce((s, n) => s + (p.extras.find(e => e.name === n)?.price || 0), 0);
function lines() {
  const out = [];
  for (const r of cart) { const p = product(r.id); if (!p || !p.active) continue; const extras = (r.extras || []).filter(n => p.extras.some(e => e.name === n)); out.push({ r, p, extras, n: int(r.n, 1, 99, 1), unit: unitOf(p, extras) }); }
  return out;
}
const count = () => lines().reduce((s, l) => s + l.n, 0);
const subtotal = () => lines().reduce((s, l) => s + l.unit * l.n, 0);
function deliveryFee() {
  if (draft.mode !== 'Envío') return 0;
  if (!S.settings.zones.length) return S.settings.deliveryFee;
  return S.settings.zones.find(z => z.name === draft.zone)?.fee ?? 0;
}
const saveCart = () => LC.write(K.cart, cart.map(({ id, extras, n }) => ({ id, extras, n })));
const orderInput = () => ({ name: draft.name, phone: draft.phone, mode: draft.mode, zone: draft.zone, address: draft.address, pay: draft.pay, notes: draft.notes,
  items: lines().map(l => ({ id: l.p.id, extras: l.extras, n: l.n })), coupon: applied.coupon, useReward: applied.useReward });

/* ---------- carta ---------- */
function renderHeader() {
  const s = S.settings;
  el('brand-name').textContent = s.name; el('brand-tag').textContent = s.tagline; el('hero-tag').textContent = s.tagline;
  el('hero-name').innerHTML = esc(s.name).replace(/^(\S+)\s+(.+)$/, '$1 <span>$2</span>');
  document.title = s.name + (s.tagline ? ' · ' + s.tagline : '');
  const open = LC.isOpen(), pill = el('status-pill'); pill.classList.toggle('off', !open); pill.textContent = LC.label();
  el('foot-info').innerHTML = '<p>' + esc(s.name) + (s.tagline ? ' · ' + esc(s.tagline) : '') + '. Esta demo no cobra ni envía pedidos a un local real.</p>' + (s.hours ? '<p>' + esc(s.hours) + '</p>' : '') + '<p><a href="./privacidad.html">Política de privacidad y cookies</a></p>'
    + (s.club.on ? '<p>Club de sellos: con cada pedido entregado sumás un sello; a los ' + s.club.goal + ' tenés ' + money(s.club.reward) + ' de descuento.</p>' : '');
}
function renderChips() {
  const cats = ['Todo', ...new Set(S.products.map(p => p.category))]; if (!cats.includes(cat)) cat = 'Todo';
  el('chips').hidden = cats.length < 3;
  el('chips').innerHTML = cats.map(c => '<button type="button" class="chip" data-cat="' + esc(c) + '" aria-pressed="' + (c === cat) + '">' + esc(c) + '</button>').join('');
}
function renderGrid() {
  const promo = p => (p.active && p.oldPrice ? 1 : 0); /* las promos van siempre primero */
  const list = S.products.filter(p => cat === 'Todo' || p.category === cat).sort((a, b) => promo(b) - promo(a));
  el('grid').innerHTML = list.length ? list.map(p => {
    const img = p.img ? '<img src="' + esc(p.img) + '" alt="' + esc(p.name) + ' (foto ilustrativa)" loading="lazy" onerror="this.hidden=true">' : '';
    const action = p.active ? '<button type="button" class="btn" data-add="' + esc(p.id) + '" aria-label="' + (p.extras.length ? 'Elegir opciones de ' : 'Agregar ') + esc(p.name) + '">' + (p.extras.length ? 'Elegir +' : 'Agregar +') + '</button>' : '<span class="note" style="margin:0">No disponible</span>';
    const price = p.oldPrice ? '<s class="old">' + money(p.oldPrice) + '</s> <strong>' + money(p.price) + '</strong>' : '<strong>' + money(p.price) + '</strong>';
    return '<article class="card' + (p.active ? '' : ' off') + '"><div class="media">' + img + (p.oldPrice && p.active ? '<span class="ribbon">Oferta</span>' : '') + '</div><div class="details"><h3>' + esc(p.name) + '</h3><p>' + esc(p.description) + '</p><div class="buy"><span>' + price + '</span>' + action + '</div></div></article>';
  }).join('') : '<p class="empty">Todavía no hay productos cargados en la carta.</p>';
}
function showBar() {
  const n = count(); el('summary').textContent = n ? n + (n === 1 ? ' producto · ' : ' productos · ') + money(subtotal()) : 'Carrito vacío';
  el('top-cart').textContent = n ? 'Carrito · ' + n : 'Carrito';
}
function render() { renderHeader(); renderChips(); renderGrid(); showBar(); }

/* ---------- opciones del producto ---------- */
function openOptions(id) {
  const p = product(id); if (!p || !p.active) return;
  opt = { id, extras: new Set(), n: 1 }; renderOptions(); if (!el('odialog').open) el('odialog').showModal();
}
function renderOptions() {
  const p = product(opt.id), unit = unitOf(p, [...opt.extras]);
  el('oview').innerHTML = '<h2>' + esc(p.name) + '</h2><p class="note">' + esc(p.description) + '</p>'
    + (p.extras.length ? '<fieldset class="extras"><legend>Sumá extras</legend>' + p.extras.map((e, i) => '<label class="opt"><input type="checkbox" data-extra="' + i + '"' + (opt.extras.has(e.name) ? ' checked' : '') + '><span>' + esc(e.name) + '</span><b>+' + money(e.price) + '</b></label>').join('') + '</fieldset>' : '')
    + '<div class="row"><span>Cantidad</span><div class="qty"><button type="button" class="btn quiet" data-oqty="-1" aria-label="Menos">−</button><b aria-live="polite">' + opt.n + '</b><button type="button" class="btn quiet" data-oqty="1" aria-label="Más">+</button></div></div>'
    + '<button type="button" class="btn wide" data-oadd>Agregar · ' + money(unit * opt.n) + '</button>';
}
function addLine(id, extras, n) {
  const k = L.lineKey(id, extras), ex = cart.find(r => L.lineKey(r.id, r.extras || []) === k);
  if (ex) ex.n = Math.min(99, ex.n + n); else cart.push({ id, extras, n });
  saveCart(); showBar(); afterCartChange();
}

/* ---------- carrito ---------- */
async function updatePreview() {
  if (!lines().length) { preview = null; return; }
  try { preview = await LC.quote(orderInput()); if (applied.coupon || applied.useReward) couponMsg = ''; }
  catch (e) { preview = null; if (applied.coupon || applied.useReward) { couponMsg = e.message; applied = { coupon: '', useReward: false }; } }
  if (el('dialog').open && !receipt) renderCart();
}
function afterCartChange() { if (applied.coupon || applied.useReward) updatePreview(); else { preview = null; if (el('dialog').open) renderCart(); } }
async function lookupClub() {
  club = null; const digits = draft.phone.replace(/\D/g, '');
  if (S.settings.club.on && digits.length >= 8) { try { club = await LC.club(draft.phone); } catch { club = null; } }
  if (!club?.ready && applied.useReward) { applied.useReward = false; preview = null; }
  if (el('dialog').open && !receipt) renderCart();
}
const field = (id, label, input, hint) => '<label class="f"><span>' + label + '</span>' + input + (errors[id] ? '<small class="err" role="alert">' + esc(errors[id]) + '</small>' : hint || '') + '</label>';
function renderCart() {
  const view = el('cart-view'); if (receipt) { renderReceipt(); return; }
  const ls = lines();
  if (!ls.length) { view.innerHTML = '<h2>Tu pedido</h2><p>Tu carrito está vacío.</p><button type="button" class="btn wide" data-close>Ver la carta</button>'; return; }
  const s = S.settings, sub = subtotal(), fee = deliveryFee(), disc = preview?.discount || 0, tot = sub - disc + fee, open = LC.isOpen(), below = s.minOrder && sub < s.minOrder;
  const rows = ls.map(l => '<div class="row"><p><b>' + esc(l.p.name) + '</b>' + (l.extras.length ? '<br><small>+ ' + esc(l.extras.join(', ')) + '</small>' : '') + '<br><small>' + money(l.unit * l.n) + '</small></p><div class="qty"><button type="button" class="btn quiet" data-minus="' + esc(L.lineKey(l.p.id, l.extras)) + '" aria-label="Quitar uno de ' + esc(l.p.name) + '">−</button><b aria-live="polite">' + l.n + '</b><button type="button" class="btn quiet" data-plus="' + esc(L.lineKey(l.p.id, l.extras)) + '" aria-label="Sumar uno de ' + esc(l.p.name) + '">+</button></div></div>').join('');
  const zones = s.zones.length ? field('zone', 'Zona de entrega', '<select name="zone"><option value="">Elegí tu zona</option>' + s.zones.map(z => '<option value="' + esc(z.name) + '"' + (draft.zone === z.name ? ' selected' : '') + '>' + esc(z.name) + ' · ' + money(z.fee) + '</option>').join('') + '</select>') : '';
  const clubBox = !s.club.on ? '' : club ? '<p class="msg club">' + (club.ready ? '🎉 ¡Juntaste los ' + club.goal + ' sellos! Tenés ' + money(club.reward) + ' de descuento.' : 'Club de sellos: ' + club.stamps + ' de ' + club.goal + '. Te faltan ' + (club.goal - club.stamps) + ' pedidos para ' + money(club.reward) + ' de descuento.') + '</p>'
    + (club.ready ? '<label class="switch"><input type="checkbox" name="useReward"' + (applied.useReward ? ' checked' : '') + '> Canjear mi premio</label>' : '') : '';
  view.innerHTML = '<h2>Tu pedido</h2><p class="note">Demo: no se cobra ni se avisa a ningún local real.</p>' + rows
    + '<p class="row"><span>Subtotal</span><span>' + money(sub) + '</span></p>'
    + (disc ? '<p class="row ok"><span>Descuento' + (preview.coupon ? ' (' + esc(preview.coupon) + ')' : ' (premio del club)') + '</span><span>−' + money(disc) + '</span></p>' : '')
    + (draft.mode === 'Envío' ? '<p class="row"><span>Envío</span><span>' + (fee || !s.zones.length ? money(fee) : 'Elegí la zona') + '</span></p>' : '')
    + '<p class="row total"><span>Total</span><span>' + money(tot) + '</span></p>'
    + (!open ? '<p class="msg bad" role="alert">' + esc(LC.label()) + '. Podés armar el pedido, pero no registrarlo.</p>' : '') + (below ? '<p class="msg bad" role="alert">El pedido mínimo es ' + money(s.minOrder) + '.</p>' : '')
    + '<form id="order-form" novalidate><div class="fgrid">' + field('name', 'Tu nombre', '<input name="name" autocomplete="name" maxlength="60" required value="' + esc(draft.name) + '">')
    + field('phone', 'WhatsApp o teléfono', '<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required value="' + esc(draft.phone) + '">') + '</div>' + clubBox
    + '<div class="fgrid">' + field('mode', 'Modalidad', '<select name="mode"><option' + (draft.mode === 'Retiro' ? ' selected' : '') + '>Retiro</option><option' + (draft.mode === 'Envío' ? ' selected' : '') + '>Envío</option></select>')
    + field('pay', 'Forma de pago', '<select name="pay"><option' + (draft.pay === 'Efectivo' ? ' selected' : '') + '>Efectivo</option><option' + (draft.pay === 'Transferencia' ? ' selected' : '') + '>Transferencia</option></select>') + '</div>'
    + (draft.mode === 'Envío' ? zones + field('address', 'Dirección de entrega', '<input name="address" autocomplete="street-address" maxlength="120" required value="' + esc(draft.address) + '">') : '')
    + (!applied.useReward ? '<div class="f"><span>¿Tenés un cupón?</span><div class="inline"><input name="coupon" maxlength="20" autocapitalize="characters" placeholder="Código" value="' + esc(applied.coupon || draft.coupon) + '"><button type="button" class="btn quiet" data-coupon>' + (applied.coupon ? 'Quitar' : 'Aplicar') + '</button></div>' + (couponMsg ? '<small class="err" role="alert">' + esc(couponMsg) + '</small>' : '') + '</div>' : '')
    + field('notes', 'Aclaraciones (opcional)', '<textarea name="notes" maxlength="200" placeholder="Sin cebolla, timbre, etc.">' + esc(draft.notes) + '</textarea>')
    + (notice ? '<p class="msg bad" role="alert">' + esc(notice) + '</p>' : '')
    + '<p class="note">Usamos tus datos solo para este pedido. <a href="./privacidad.html">Política de privacidad</a></p><button class="btn wide" type="submit"' + (!open || below || busy ? ' disabled' : '') + '>' + (busy ? 'Enviando…' : 'Registrar pedido de prueba') + '</button></form>';
}
function renderReceipt() {
  const o = receipt;
  el('cart-view').innerHTML = '<h2>Pedido #' + o.id + ' registrado</h2><p>Estado: <b class="s-' + o.status + '">' + esc(L.STATUS[o.status]) + '</b></p>'
    + '<p class="note">' + (S.mode === 'remote' ? 'El local ya lo recibió.' : 'Quedó registrado en este navegador.') + ' Es una demo: no se cobra ni se prepara nada.</p>'
    + o.items.map(r => '<p class="row"><span>' + r.n + ' × ' + esc(r.name) + (r.extras.length ? '<br><small>+ ' + esc(r.extras.join(', ')) + '</small>' : '') + '</span><span>' + money(r.unit * r.n) + '</span></p>').join('')
    + (o.discount ? '<p class="row ok"><span>Descuento' + (o.coupon ? ' (' + esc(o.coupon) + ')' : ' (premio del club)') + '</span><span>−' + money(o.discount) + '</span></p>' : '')
    + (o.delivery ? '<p class="row"><span>Envío' + (o.zone ? ' · ' + esc(o.zone) : '') + '</span><span>' + money(o.delivery) + '</span></p>' : '')
    + '<p class="row total"><span>Total · ' + esc(o.mode) + ' · ' + esc(o.pay) + '</span><span>' + money(o.total) + '</span></p>'
    + '<button type="button" class="btn wide" data-new>Hacer otro pedido</button>';
}
function openCart() { receipt = null; notice = ''; errors = {}; renderCart(); if (!el('dialog').open) el('dialog').showModal(); updatePreview(); lookupClub(); }

async function submit() {
  if (busy) return; errors = {}; notice = ''; busy = true; renderCart();
  try {
    const o = await LC.order(orderInput());
    LC.write(K.cust, { name: draft.name.trim(), phone: draft.phone });
    cart = []; saveCart(); applied = { coupon: '', useReward: false }; preview = null; couponMsg = ''; draft.notes = ''; receipt = o; club = null; showBar();
  } catch (e) { if (e.field && ['name', 'phone', 'address', 'zone', 'coupon'].includes(e.field)) { if (e.field === 'coupon') couponMsg = e.message; else errors[e.field] = e.message; } else notice = e.message; }
  busy = false; renderCart();
  const bad = el('order-form')?.querySelector('[name="' + Object.keys(errors)[0] + '"]'); bad?.focus();
}

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!t) return; const d = t.dataset;
  if (d.cat) { cat = d.cat; renderChips(); renderGrid(); }
  else if (d.add) { const p = product(d.add); if (!p) return; if (p.extras.length) openOptions(p.id); else { const first = !count(); addLine(p.id, [], 1); LC.toast('Agregado: ' + p.name); if (first) openCart(); } }
  else if (d.oqty) { opt.n = Math.min(99, Math.max(1, opt.n + Number(d.oqty))); renderOptions(); }
  else if ('oadd' in d) { const p = product(opt.id), first = !count(); addLine(opt.id, p.extras.map(x => x.name).filter(n => opt.extras.has(n)), opt.n); el('odialog').close(); LC.toast('Agregado: ' + p.name); if (first) openCart(); }
  else if (d.minus || d.plus) { const k = d.minus || d.plus, r = cart.find(x => L.lineKey(x.id, x.extras || []) === k); if (r) { r.n = Math.min(99, r.n + (d.plus ? 1 : -1)); if (r.n < 1) cart = cart.filter(x => x !== r); saveCart(); showBar(); afterCartChange(); } }
  else if ('coupon' in d) {
    if (applied.coupon) { applied.coupon = ''; couponMsg = ''; draft.coupon = ''; preview = null; renderCart(); }
    else { const code = String(el('order-form')?.elements.coupon.value || '').toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (!code) { couponMsg = 'Escribí el código del cupón.'; renderCart(); return; } applied = { coupon: code, useReward: false }; draft.coupon = code; couponMsg = ''; updatePreview(); }
  }
  else if ('new' in d) { receipt = null; renderCart(); }
  else if ('close' in d) el('dialog').close();
});
document.addEventListener('input', e => {
  const n = e.target.name; if (!e.target.closest('#order-form') || !(n in draft)) return;
  draft[n] = e.target.value; if (errors[n]) { delete errors[n]; e.target.closest('label')?.querySelector('.err')?.remove(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.extra !== undefined) { const p = product(opt.id), name = p.extras[Number(t.dataset.extra)]?.name; if (name) t.checked ? opt.extras.add(name) : opt.extras.delete(name); renderOptions(); return; }
  if (!t.closest('#order-form')) return;
  if (t.name === 'mode' || t.name === 'zone') { draft[t.name] = t.value; if (applied.coupon || applied.useReward) updatePreview(); renderCart(); }
  else if (t.name === 'pay') draft.pay = t.value;
  else if (t.name === 'phone') { lookupClub(); if (applied.coupon) updatePreview(); }
  else if (t.name === 'useReward') { applied = { coupon: '', useReward: t.checked }; couponMsg = ''; draft.coupon = ''; if (t.checked) updatePreview(); else { preview = null; renderCart(); } }
});
document.addEventListener('submit', e => { if (e.target.id === 'order-form') { e.preventDefault(); submit(); } });
el('top-cart').onclick = openCart; el('bar-cart').onclick = openCart; el('close').onclick = () => el('dialog').close(); el('oclose').onclick = () => el('odialog').close();
for (const id of ['dialog', 'odialog']) el(id).addEventListener('click', e => { if (e.target === el(id)) el(id).close(); });
LC.onChange(what => { if (what === 'data' || what === 'ready') { render(); if (el('dialog').open && !receipt && !document.activeElement?.closest('#order-form')) renderCart(); } });

window.LCShop = { render, visit() { try { if (sessionStorage.getItem('lc-burger.visited')) return; sessionStorage.setItem('lc-burger.visited', '1'); } catch {} LC.visit(); } };

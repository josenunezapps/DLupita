/* LC Burger · panel del local + ruteo */
import LC from './lc-core.js';
const { el, esc, money, int, S, L } = LC;
const { STATUS, DAYS } = L;

const TABS = [['pedidos', 'Pedidos'], ['resumen', 'Resumen'], ['clientes', 'Clientes'], ['carta', 'Carta'], ['promos', 'Promos'], ['ajustes', 'Ajustes']];
let tab = 'pedidos', filter = 'activos', range = 'hoy', q = '', cfilter = 'todos', cq = '', cashDay = '', known = null, draftImg = '', editing = null, loginErr = false, busy = false;

const inPanel = () => /^#panel/.test(location.hash);
const hm = ts => new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
const dm = ts => new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
const dayOf = ts => L.argTime(ts).date;
function ago(ts) { const m = Math.floor((Date.now() - ts) / 60000); if (m < 1) return 'recién'; if (m < 60) return 'hace ' + m + ' min'; const h = Math.floor(m / 60); if (h < 24) return 'hace ' + h + ' h · ' + hm(ts); return dm(ts) + ' · ' + hm(ts); }
const active = o => o.status === 'pendiente' || o.status === 'preparando' || o.status === 'listo';
const counted = o => o.status !== 'cancelado';
const itemText = r => r.n + ' × ' + r.name + (r.extras?.length ? ' (+ ' + r.extras.join(', ') + ')' : '');
const first = name => String(name || '').split(' ')[0];
async function run(fn, okMsg) { try { await fn(); if (okMsg) LC.toast(okMsg); return true; } catch (e) { LC.toast(e.message); return false; } }

/* ---------- ruteo ---------- */
function route() {
  const panel = inPanel();
  el('store').hidden = panel; el('admin').hidden = !panel; el('bar').hidden = panel; el('top-cart').hidden = panel; el('nav-panel').hidden = panel; el('nav-store').hidden = !panel;
  document.body.classList.toggle('in-panel', panel);
  if (panel) { const t = location.hash.split('/')[1]; if (TABS.some(x => x[0] === t)) tab = t; if (LC.authed()) LC.refresh(true, true).catch(() => {}); else renderAdmin(); window.scrollTo(0, 0); }
  else { LCShop.render(); LCShop.visit(); if (location.hash === '#menu') requestAnimationFrame(() => el('menu').scrollIntoView()); }
}

/* ---------- armado general ---------- */
function renderAdmin() {
  const a = el('admin'), s = S.settings;
  if (!LC.authed()) {
    a.innerHTML = '<form class="acard login" id="login" novalidate><p class="tag">' + esc(s.name) + ' · Demo</p><h2>Panel del local</h2><p class="note">Acceso de la demo.' + (S.defaultPin ? ' La clave de prueba es <b>1234</b> y se cambia en Ajustes.' : '') + '</p>'
      + '<label class="f"><span>Clave</span><input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required></label>'
      + '<p class="msg bad" role="alert"' + (loginErr ? '' : ' hidden') + '>' + (loginErr === true ? 'Clave incorrecta.' : esc(loginErr || '')) + '</p><button class="btn wide" type="submit"' + (busy ? ' disabled' : '') + '>Entrar</button></form>';
    return;
  }
  const pend = S.orders.filter(o => o.status === 'pendiente').length;
  a.innerHTML = '<div class="admin-head"><div><p class="tag">' + esc(s.name) + ' · Demo · ' + (S.mode === 'remote' ? 'en línea' : 'solo este navegador') + '</p><h2>Panel del local</h2></div>'
    + '<div class="head-tools"><label class="toggle"><input type="checkbox" id="open-switch" role="switch"' + (s.open ? ' checked' : '') + '><i aria-hidden="true"></i><span id="open-label">' + (s.open ? 'Recibiendo pedidos' : 'Local cerrado') + '</span></label>'
    + '<button type="button" class="btn quiet small" data-act="logout">Salir</button></div></div>'
    + (s.auto && !LC.isOpen() && s.open ? '<p class="msg">Ahora está fuera del horario automático: los clientes ven el local cerrado.</p>' : '')
    + '<div class="tabs" role="tablist">' + TABS.map(([id, l]) => '<button type="button" role="tab" class="tab" id="tab-' + id + '" data-tab="' + id + '" aria-selected="' + (tab === id) + '">' + l + (id === 'pedidos' && pend ? '<span class="count">' + pend + '</span>' : '') + '</button>').join('') + '</div>'
    + '<div id="tabbody" role="tabpanel"></div>';
  renderTab();
}
function renderTab() { const b = el('tabbody'); if (b) ({ pedidos: tabPedidos, resumen: tabResumen, clientes: tabClientes, carta: tabCarta, promos: tabPromos, ajustes: tabAjustes })[tab](b); }

/* ---------- pedidos ---------- */
function tabPedidos(b) {
  const o = S.orders, chips = [['activos', 'Activos', o.filter(active).length], ['historial', 'Historial', o.filter(x => !active(x)).length], ['todos', 'Todos', o.length]];
  b.innerHTML = '<div class="chips scroll" role="group" aria-label="Filtrar pedidos">' + chips.map(([id, l, n]) => '<button type="button" class="chip" data-filter="' + id + '" aria-pressed="' + (filter === id) + '">' + l + ' · ' + n + '</button>').join('') + '</div>'
    + '<label class="f"><span class="sr">Buscar pedido</span><input id="oq" type="search" placeholder="Buscar por nombre, teléfono o número" value="' + esc(q) + '" maxlength="40"></label><div id="olist"></div>';
  renderOList();
}
function renderOList() {
  const t = q.trim().toLowerCase(), target = el('olist'); if (!target) return;
  const list = S.orders.filter(o => (filter === 'todos' || (filter === 'activos') === active(o)) && (!t || ('#' + o.id + ' ' + o.name + ' ' + o.phone).toLowerCase().includes(t)));
  if (!list.length) { target.innerHTML = S.orders.length ? '<p class="empty">No hay pedidos con ese filtro.</p>' : '<div class="empty"><p>Todavía no hay pedidos.</p><div class="actions" style="justify-content:center"><button type="button" class="btn" data-act="seed">Cargar pedidos de ejemplo</button><a class="btn quiet" href="#menu">Hacer un pedido</a></div></div>'; return; }
  target.innerHTML = list.slice(0, 150).map(orderCard).join('');
}
const NEXT = { pendiente: ['preparando', 'Aceptar y preparar'], preparando: ['listo', 'Marcar listo'], listo: ['entregado', 'Marcar entregado'] };
function waText(o) {
  const n = first(o.name), id = '#' + o.id;
  return { pendiente: 'Hola ' + n + '! Recibimos tu pedido ' + id + ' en ' + S.settings.name + '.', preparando: 'Hola ' + n + '! Tu pedido ' + id + ' ya está en preparación.',
    listo: o.mode === 'Envío' ? 'Hola ' + n + '! Tu pedido ' + id + ' está listo y sale hacia tu domicilio.' : 'Hola ' + n + '! Tu pedido ' + id + ' está listo, ya podés pasar a retirarlo.',
    entregado: 'Gracias por tu compra, ' + n + '! Esperamos que lo hayas disfrutado.', cancelado: 'Hola ' + n + ', tuvimos que cancelar tu pedido ' + id + '. Perdón por el inconveniente.' }[o.status];
}
function orderCard(o) {
  const nx = NEXT[o.status], wa = LC.waLink(o.phone, waText(o));
  return '<article class="acard" id="o' + o.id + '"><div class="ohead"><div><h3>Pedido #' + o.id + ' · ' + esc(o.name) + '</h3><small>' + ago(o.created) + ' · ' + esc(o.mode) + ' · ' + esc(o.pay) + '</small></div><span class="badge s-' + o.status + '">' + esc(STATUS[o.status]) + '</span></div>'
    + '<ul>' + o.items.map(r => '<li>' + esc(itemText(r)) + '</li>').join('') + '</ul>'
    + (o.mode === 'Envío' ? '<p class="meta"><b>Entrega:</b> ' + esc(o.address) + (o.zone ? ' · ' + esc(o.zone) : '') + '</p>' : '')
    + (o.notes ? '<p class="meta"><b>Aclaración:</b> ' + esc(o.notes) + '</p>' : '')
    + '<p class="meta"><b>Tel:</b> ' + esc(o.phone || 'sin dato') + (o.coupon ? ' · <b>Cupón:</b> ' + esc(o.coupon) : '') + (o.reward ? ' · <b>Premio del club</b>' : '') + '</p>'
    + '<p><b>' + money(o.total) + '</b>' + (o.discount || o.delivery ? ' <small class="meta">(' + [o.discount ? 'descuento −' + money(o.discount) : '', o.delivery ? 'envío ' + money(o.delivery) : ''].filter(Boolean).join(' · ') + ')</small>' : '') + '</p>'
    + '<div class="actions">' + (nx ? '<button type="button" class="btn small" data-act="adv" data-id="' + o.id + '">' + nx[1] + '</button>' : '')
    + (wa ? '<a class="btn quiet small" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>' : '')
    + '<button type="button" class="btn quiet small" data-act="print" data-id="' + o.id + '">Ticket</button>'
    + (active(o) ? '<button type="button" class="btn danger small" data-act="cancel" data-id="' + o.id + '">Cancelar</button>' : '') + '</div></article>';
}
function printHtml(html) { el('ticket').innerHTML = html; window.print(); }
function printTicket(id) {
  const o = S.orders.find(x => x.id === id); if (!o) return;
  printHtml('<h2>' + esc(S.settings.name) + '</h2><div>Ticket de demostración · no válido como factura</div><hr><div class="l"><span>Pedido #' + o.id + '</span><span>' + dm(o.created) + ' ' + hm(o.created) + '</span></div><div>' + esc(o.name) + ' · ' + esc(o.phone) + '</div><div>' + esc(o.mode) + (o.address ? ': ' + esc(o.address) : '') + ' · ' + esc(o.pay) + '</div><hr>'
    + o.items.map(r => '<div class="l"><span>' + esc(itemText(r)) + '</span><span>' + money(r.unit * r.n) + '</span></div>').join('')
    + (o.discount ? '<div class="l"><span>Descuento' + (o.coupon ? ' ' + esc(o.coupon) : '') + '</span><span>−' + money(o.discount) + '</span></div>' : '') + (o.delivery ? '<div class="l"><span>Envío</span><span>' + money(o.delivery) + '</span></div>' : '')
    + '<hr><div class="l"><b>TOTAL</b><b>' + money(o.total) + '</b></div>' + (o.notes ? '<hr><div>Nota: ' + esc(o.notes) + '</div>' : ''));
}

/* ---------- resumen ---------- */
function inRange(o) {
  if (range === 'todo') return true;
  const today = L.argTime(Date.now()).date, from = new Date(today + 'T00:00:00Z'); from.setUTCDate(from.getUTCDate() - ({ hoy: 0, '7d': 6, '30d': 29 })[range]);
  return dayOf(o.created) >= from.toISOString().slice(0, 10);
}
function cashHtml(day) {
  const list = S.orders.filter(o => dayOf(o.created) === day), ok = list.filter(counted), sum = f => ok.reduce((s, o) => s + f(o), 0), by = p => ok.filter(o => o.pay === p);
  return { list, ok, html: '<div class="l"><span>Pedidos</span><b>' + ok.length + '</b></div><div class="l"><span>Efectivo (' + by('Efectivo').length + ')</span><b>' + money(by('Efectivo').reduce((s, o) => s + o.total, 0)) + '</b></div>'
    + '<div class="l"><span>Transferencia (' + by('Transferencia').length + ')</span><b>' + money(by('Transferencia').reduce((s, o) => s + o.total, 0)) + '</b></div>'
    + '<div class="l"><span>Envíos cobrados</span><b>' + money(sum(o => o.delivery)) + '</b></div><div class="l"><span>Descuentos dados</span><b>−' + money(sum(o => o.discount)) + '</b></div>'
    + '<div class="l"><span>Cancelados</span><b>' + (list.length - ok.length) + '</b></div><div class="l"><span>Sin entregar todavía</span><b>' + ok.filter(active).length + '</b></div><div class="l total"><span>Total del día</span><b>' + money(sum(o => o.total)) + '</b></div>' };
}
function tabResumen(b) {
  const sel = S.orders.filter(o => counted(o) && inRange(o)), sales = sel.reduce((s, o) => s + o.total, 0), avg = sel.length ? sales / sel.length : 0;
  const top = {}; sel.forEach(o => o.items.forEach(r => { (top[r.name] ??= { n: 0, money: 0 }); top[r.name].n += r.n; top[r.name].money += r.n * r.unit; }));
  const topList = Object.entries(top).sort((a, b) => b[1].n - a[1].n).slice(0, 5), maxN = topList[0]?.[1].n || 1;
  const today = L.argTime(Date.now()).date, days = [...Array(7)].map((_, i) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 6 + i); return { key: d.toISOString().slice(0, 10), d, total: 0 }; });
  S.orders.filter(counted).forEach(o => { const x = days.find(y => y.key === dayOf(o.created)); if (x) x.total += o.total; });
  const maxD = Math.max(1, ...days.map(x => x.total));
  const v7 = days.reduce((s, x) => s + (S.visits.find(v => v.day === x.key)?.n || 0), 0), o7 = S.orders.filter(o => counted(o) && days.some(x => x.key === dayOf(o.created))).length;
  const split = (key, opts) => opts.map(v => { const n = sel.filter(o => o[key] === v).length; return '<div class="hbar"><span><span>' + v + '</span><b>' + n + '</b></span><i style="width:' + (sel.length ? Math.round(n / sel.length * 100) : 0) + '%"></i></div>'; }).join('');
  const ranges = [['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días'], ['todo', 'Todo']]; cashDay = cashDay || today;
  b.innerHTML = '<div class="chips scroll" role="group" aria-label="Período">' + ranges.map(([id, l]) => '<button type="button" class="chip" data-range="' + id + '" aria-pressed="' + (range === id) + '">' + l + '</button>').join('') + '</div>'
    + '<div class="kpis"><div class="kpi"><small>Ventas</small><strong>' + money(sales) + '</strong></div><div class="kpi"><small>Pedidos</small><strong>' + sel.length + '</strong></div><div class="kpi"><small>Ticket promedio</small><strong>' + money(avg) + '</strong></div><div class="kpi"><small>Pendientes ahora</small><strong>' + S.orders.filter(o => o.status === 'pendiente').length + '</strong></div></div>'
    + '<div class="acard"><h3>Ventas de los últimos 7 días</h3><div class="bars" role="img" aria-label="Ventas por día">' + days.map(x => '<div title="' + money(x.total) + '"><i style="height:' + Math.round(x.total / maxD * 100) + '%"></i><span>' + x.d.toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '') + '</span></div>').join('') + '</div></div>'
    + '<div class="acard"><h3>Visitas a la carta (7 días)</h3><p class="meta"><b>' + v7 + '</b> visitas · <b>' + o7 + '</b> pedidos' + (v7 ? ' · ' + Math.min(100, Math.round(o7 / v7 * 100)) + '% de las visitas termina en pedido' : '') + '</p>' + (v7 ? '' : '<p class="note">Todavía no hay visitas registradas.</p>') + '</div>'
    + '<div class="two"><div class="acard"><h3>Más vendidos</h3>' + (topList.length ? topList.map(([n, v]) => '<div class="hbar"><span><span>' + esc(n) + '</span><b>' + v.n + ' u. · ' + money(v.money) + '</b></span><i style="width:' + Math.round(v.n / maxN * 100) + '%"></i></div>').join('') : '<p class="note">Sin ventas en este período.</p>') + '</div>'
    + '<div class="acard"><h3>Modalidad y pago</h3>' + split('mode', ['Retiro', 'Envío']) + split('pay', ['Efectivo', 'Transferencia']) + '</div></div>'
    + '<div class="acard"><h3>Cierre de caja</h3><label class="f"><span>Día</span><input type="date" id="cashday" value="' + esc(cashDay) + '" max="' + today + '"></label><div class="cash" id="cashbox">' + cashHtml(cashDay).html + '</div><div class="actions"><button type="button" class="btn quiet small" data-act="printcash">Imprimir cierre</button></div></div>'
    + '<div class="actions"><button type="button" class="btn quiet" data-act="csv">Descargar pedidos (CSV)</button></div>';
}
function exportCsv() {
  const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const rows = [['N°', 'Fecha', 'Estado', 'Cliente', 'Teléfono', 'Modalidad', 'Zona', 'Dirección', 'Pago', 'Productos', 'Cupón', 'Descuento', 'Envío', 'Total']];
  S.orders.filter(inRange).slice().reverse().forEach(o => rows.push([o.id, dm(o.created) + ' ' + hm(o.created), STATUS[o.status], o.name, o.phone, o.mode, o.zone, o.address, o.pay, o.items.map(itemText).join(' | '), o.coupon, o.discount, o.delivery, o.total]));
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lc-burger-pedidos.csv'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- clientes ---------- */
function tabClientes(b) {
  const all = L.customersFrom(S.orders, S.settings.club), days = S.settings.recompraDays, limit = Date.now() - days * 86400000;
  const back = c => c.orders > 0 && c.last < limit, chips = [['todos', 'Todos', all.length], ['recompra', 'Para recomprar', all.filter(back).length], ['premio', 'Con premio', all.filter(c => c.ready).length]];
  b.innerHTML = '<div class="chips scroll" role="group" aria-label="Filtrar clientes">' + chips.map(([id, l, n]) => '<button type="button" class="chip" data-cfilter="' + id + '" aria-pressed="' + (cfilter === id) + '">' + l + ' · ' + n + '</button>').join('') + '</div>'
    + (cfilter === 'recompra' ? '<p class="note">Clientes que no piden hace ' + days + ' días o más. Se cambia en Ajustes.</p>' : '')
    + '<label class="f"><span class="sr">Buscar cliente</span><input id="cq" type="search" placeholder="Buscar por nombre o teléfono" value="' + esc(cq) + '" maxlength="40"></label><div id="clist"></div>';
  renderCList(all, back);
}
function renderCList(all = L.customersFrom(S.orders, S.settings.club), back = c => c.orders > 0 && c.last < Date.now() - S.settings.recompraDays * 86400000) {
  const t = cq.trim().toLowerCase(), target = el('clist'); if (!target) return;
  const list = all.filter(c => (cfilter === 'todos' || (cfilter === 'recompra' ? back(c) : c.ready)) && (!t || (c.name + ' ' + c.phone).toLowerCase().includes(t)));
  if (!list.length) { target.innerHTML = '<p class="empty">' + (S.orders.length ? 'No hay clientes en este filtro.' : 'Los clientes aparecen cuando hacen su primer pedido.') + '</p>'; return; }
  const club = S.settings.club;
  target.innerHTML = list.slice(0, 100).map(c => {
    const msg = back(c) ? 'Hola ' + first(c.name) + '! Hace un tiempo que no te vemos por ' + S.settings.name + '. ' + (c.ready ? 'Tenés tu premio de ' + money(c.reward) + ' esperándote. ' : club.on ? 'Llevás ' + c.stamps + ' de ' + club.goal + ' sellos. ' : '') + 'Te esperamos con tu favorita!' : 'Hola ' + first(c.name) + '! Gracias por elegirnos en ' + S.settings.name + '.';
    const wa = LC.waLink(c.phone, msg);
    return '<details class="acard cust"><summary><b>' + esc(c.name) + '</b> <small class="meta">' + c.orders + ' pedido' + (c.orders === 1 ? '' : 's') + ' · ' + money(c.spent) + ' · último ' + ago(c.last) + '</small>'
      + (club.on ? ' <span class="badge ' + (c.ready ? 's-entregado' : 's-listo') + '">' + (c.ready ? 'Premio listo' : c.stamps + '/' + club.goal + ' sellos') + '</span>' : '') + (back(c) ? ' <span class="badge s-pendiente">Para recomprar</span>' : '') + '</summary>'
      + '<p class="meta"><b>Tel:</b> ' + esc(c.phone || 'sin dato') + '</p><ul>' + c.history.slice(0, 8).map(o => '<li>#' + o.id + ' · ' + dm(o.created) + ' · ' + money(o.total) + ' · ' + esc(STATUS[o.status]) + '</li>').join('') + '</ul>'
      + (wa ? '<div class="actions"><a class="btn small" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">' + (back(c) ? 'Invitar a volver por WhatsApp' : 'WhatsApp') + '</a></div>' : '') + '</details>';
  }).join('');
}

/* ---------- carta ---------- */
function tabCarta(b) {
  const ps = S.products;
  b.innerHTML = '<div class="actions" style="margin:0 0 6px"><button type="button" class="btn" data-act="newp">+ Nuevo producto</button></div><p class="note">Lo que cambies acá se ve al instante en la carta de los clientes.</p>'
    + (ps.length ? ps.map((p, i) => '<div class="prow' + (p.active ? '' : ' off') + '">' + (p.img ? '<img src="' + esc(p.img) + '" alt="">' : '<div class="ph">LC</div>')
      + '<div><h3>' + esc(p.name) + '</h3><p>' + esc(p.category) + ' · <b>' + money(p.price) + '</b>' + (p.oldPrice ? ' <s>' + money(p.oldPrice) + '</s>' : '') + (p.extras.length ? ' · ' + p.extras.length + ' extra' + (p.extras.length === 1 ? '' : 's') : '') + '</p><label class="switch"><input type="checkbox" data-avail="' + esc(p.id) + '"' + (p.active ? ' checked' : '') + '> Disponible</label></div>'
      + '<div class="actions"><button type="button" class="btn quiet small" data-act="up" data-pid="' + esc(p.id) + '" aria-label="Subir ' + esc(p.name) + '"' + (i ? '' : ' disabled') + '>↑</button><button type="button" class="btn quiet small" data-act="down" data-pid="' + esc(p.id) + '" aria-label="Bajar ' + esc(p.name) + '"' + (i < ps.length - 1 ? '' : ' disabled') + '>↓</button>'
      + '<button type="button" class="btn quiet small" data-act="editp" data-pid="' + esc(p.id) + '">Editar</button><button type="button" class="btn danger small" data-act="delp" data-pid="' + esc(p.id) + '">Eliminar</button></div></div>').join('') : '<p class="empty">La carta está vacía. Agregá tu primer producto.</p>');
}
const extrasText = ex => (ex || []).map(e => e.name + ': ' + e.price).join('\n');
function parseLines(txt, max) { // "Nombre: precio" por línea
  return String(txt || '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, max).map(l => { const m = /^(.*?)\s*[:=]\s*\$?\s*([\d.]+)$/.exec(l); return m ? { name: m[1], price: Number(m[2].replace(/\./g, '')) } : { name: l, price: 0 }; });
}
function openProduct(id) {
  const p = S.products.find(x => x.id === id) || { name: '', description: '', price: '', oldPrice: '', category: 'Hamburguesas', img: '', active: true, extras: [] };
  editing = id || null; draftImg = p.img || '';
  const cats = [...new Set(S.products.map(x => x.category).concat(['Hamburguesas', 'Para compartir', 'Combos', 'Bebidas', 'Postres']))];
  el('pform-body').innerHTML = '<h2>' + (id ? 'Editar producto' : 'Nuevo producto') + '</h2>'
    + '<label class="f"><span>Nombre</span><input name="name" maxlength="60" required value="' + esc(p.name) + '"></label>'
    + '<label class="f"><span>Descripción</span><textarea name="description" maxlength="160">' + esc(p.description) + '</textarea></label>'
    + '<div class="fgrid"><label class="f"><span>Precio ($)</span><input name="price" type="number" inputmode="numeric" min="0" max="9999999" step="1" required value="' + esc(p.price) + '"></label>'
    + '<label class="f"><span>Precio anterior ($, para oferta)</span><input name="oldPrice" type="number" inputmode="numeric" min="0" max="9999999" step="1" value="' + esc(p.oldPrice || '') + '"></label></div>'
    + '<label class="f"><span>Categoría</span><input name="category" list="cats" maxlength="30" value="' + esc(p.category) + '"><datalist id="cats">' + cats.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist></label>'
    + '<label class="f"><span>Extras (uno por línea, así: Panceta: 1500)</span><textarea name="extras" rows="3" placeholder="Panceta: 1500">' + esc(extrasText(p.extras)) + '</textarea></label>'
    + '<div class="f"><span>Foto</span><img class="preview" id="pimg" alt="Vista previa" ' + (draftImg ? 'src="' + esc(draftImg) + '"' : 'hidden') + '><input type="file" id="pfile" accept="image/*"><button type="button" class="btn quiet small" data-act="noimg" style="justify-self:start">Quitar foto</button></div>'
    + '<label class="switch"><input type="checkbox" name="active"' + (p.active ? ' checked' : '') + '> Disponible en la carta</label><p class="msg bad" id="perr" role="alert" hidden></p><button class="btn wide" type="submit">Guardar</button>';
  el('pdialog').showModal();
}
function resizeImage(file) {
  return new Promise((res, rej) => {
    if (!/^image\//.test(file.type) || file.size > 15e6) return rej(new Error('Elegí una imagen de hasta 15 MB.'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const s = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let out = c.toDataURL('image/webp', .8); if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', .8); res(out); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer esa imagen.')); }; img.src = url;
  });
}
async function saveProduct(form) {
  const f = new FormData(form), name = String(f.get('name') || '').trim(), price = Number(f.get('price')), err = el('perr'), fail = m => { err.textContent = m; err.hidden = false; };
  if (!name) return fail('Escribí el nombre del producto.'); if (!Number.isFinite(price) || price < 0 || price > 9999999) return fail('Ingresá un precio válido.');
  const old = Number(f.get('oldPrice') || 0); if (old && old <= price) return fail('El precio anterior tiene que ser mayor al precio actual.');
  const rec = { id: editing || ('p' + Date.now().toString(36)), name, description: String(f.get('description') || '').trim(), price: Math.round(price), oldPrice: Math.round(old), category: String(f.get('category') || '').trim() || 'Otros', img: draftImg, active: f.get('active') === 'on', extras: parseLines(f.get('extras'), 12) };
  try { await LC.act('saveProduct', rec); } catch (e) { return fail(e.message); }
  el('pdialog').close(); renderAdmin(); LC.toast('Producto guardado');
}

/* ---------- promos y club ---------- */
function tabPromos(b) {
  const s = S.settings, uses = c => S.orders.filter(o => o.coupon === c && counted(o)).length;
  b.innerHTML = '<form class="acard" id="clubform" novalidate><h3>Club de sellos</h3><p class="note">Cada pedido entregado suma un sello. Al juntar los sellos, el cliente canjea un descuento.</p>'
    + '<label class="switch"><input type="checkbox" name="on"' + (s.club.on ? ' checked' : '') + '> Club activo</label><div class="fgrid"><label class="f"><span>Sellos para el premio</span><input name="goal" type="number" min="2" max="30" value="' + s.club.goal + '"></label><label class="f"><span>Descuento del premio ($)</span><input name="reward" type="number" min="0" step="100" value="' + s.club.reward + '"></label></div><button class="btn" type="submit">Guardar club</button></form>'
    + '<div class="acard"><h3>Cupones</h3>' + (S.coupons.length ? S.coupons.map(c => '<div class="prow" style="grid-template-columns:1fr auto"><div><h3>' + esc(c.code) + (c.active ? '' : ' <small class="meta">(pausado)</small>') + '</h3><p>' + (c.type === 'percent' ? c.value + '% de descuento' : money(c.value) + ' de descuento') + (c.minOrder ? ' · mínimo ' + money(c.minOrder) : '') + (c.firstOrderOnly ? ' · primer pedido' : '') + ' · usado ' + uses(c.code) + (c.maxUses ? ' de ' + c.maxUses : '') + ' veces</p></div>'
      + '<div class="actions"><button type="button" class="btn quiet small" data-act="togglec" data-code="' + esc(c.code) + '">' + (c.active ? 'Pausar' : 'Activar') + '</button><button type="button" class="btn danger small" data-act="delc" data-code="' + esc(c.code) + '">Eliminar</button></div></div>').join('') : '<p class="note">Todavía no hay cupones.</p>') + '</div>'
    + '<form class="acard" id="cform" novalidate><h3>Nuevo cupón</h3><div class="fgrid"><label class="f"><span>Código</span><input name="code" maxlength="20" autocapitalize="characters" required placeholder="VERANO10"></label>'
    + '<label class="f"><span>Tipo</span><select name="type"><option value="percent">Porcentaje (%)</option><option value="fixed">Monto fijo ($)</option></select></label></div><div class="fgrid"><label class="f"><span>Valor</span><input name="value" type="number" min="1" max="999999" required value="10"></label><label class="f"><span>Pedido mínimo ($, opcional)</span><input name="minOrder" type="number" min="0" value="0"></label></div>'
    + '<div class="fgrid"><label class="f"><span>Usos máximos (0 = sin límite)</span><input name="maxUses" type="number" min="0" value="0"></label></div><label class="switch"><input type="checkbox" name="firstOrderOnly"> Solo para el primer pedido del cliente</label><p class="msg bad" id="cerr" role="alert" hidden></p><button class="btn" type="submit" style="margin-top:8px">Crear cupón</button></form>';
}

/* ---------- ajustes ---------- */
function tabAjustes(b) {
  const s = S.settings;
  b.innerHTML = '<form class="acard" id="sform" novalidate><h3>Datos del local</h3>'
    + '<div class="fgrid"><label class="f"><span>Nombre</span><input name="name" maxlength="40" required value="' + esc(s.name) + '"></label><label class="f"><span>Frase</span><input name="tagline" maxlength="60" value="' + esc(s.tagline) + '"></label></div>'
    + '<label class="f"><span>Horario (texto que ve el cliente)</span><input name="hours" maxlength="80" value="' + esc(s.hours) + '"></label>'
    + '<div class="fgrid"><label class="f"><span>WhatsApp del local (opcional)</span><input name="whatsapp" type="tel" inputmode="tel" maxlength="20" value="' + esc(s.whatsapp) + '"></label><label class="f"><span>Pedido mínimo ($, 0 = sin mínimo)</span><input name="minOrder" type="number" min="0" max="999999" step="1" value="' + s.minOrder + '"></label></div>'
    + '<h3>Horario automático</h3><label class="switch"><input type="checkbox" name="auto"' + (s.auto ? ' checked' : '') + '> Abrir y cerrar solo según estos horarios</label><p class="note">Hora de Argentina. Si cierra después de medianoche (ej. 20:00 a 01:00) cuenta como el mismo turno.</p>'
    + '<div class="sched">' + DAYS.map((d, i) => '<div class="srow"><label class="switch"><input type="checkbox" name="on' + i + '"' + (s.schedule[i].on ? ' checked' : '') + '> ' + d.slice(0, 3) + '</label><input type="time" name="from' + i + '" value="' + s.schedule[i].from + '" aria-label="Abre ' + d + '"><span>a</span><input type="time" name="to' + i + '" value="' + s.schedule[i].to + '" aria-label="Cierra ' + d + '"></div>').join('') + '</div>'
    + '<h3>Envío</h3><label class="f"><span>Zonas de envío (una por línea, así: Centro: 2500)</span><textarea name="zones" rows="3" placeholder="Centro: 2500">' + esc(extrasText(s.zones.map(z => ({ name: z.name, price: z.fee })))) + '</textarea></label>'
    + '<label class="f"><span>Costo de envío si no hay zonas ($)</span><input name="deliveryFee" type="number" min="0" max="99999" step="1" value="' + s.deliveryFee + '"></label>'
    + '<label class="f"><span>Considerar "para recomprar" a quien no pide hace</span><select name="recompraDays">' + [15, 30, 60].map(d => '<option value="' + d + '"' + (s.recompraDays === d ? ' selected' : '') + '>' + d + ' días</option>').join('') + '</select></label>'
    + '<p class="msg bad" id="serr" role="alert" hidden></p><button class="btn" type="submit">Guardar ajustes</button></form>'
    + '<form class="acard" id="pinform" novalidate><h3>Clave del panel</h3><div class="fgrid"><label class="f"><span>Clave actual</span><input name="current" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></label><label class="f"><span>Clave nueva (4 a 8 números)</span><input name="next" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></label></div><p class="msg bad" id="perr2" role="alert" hidden></p><button class="btn" type="submit">Cambiar clave</button></form>'
    + '<div class="acard"><h3>Datos de la demo</h3><p class="note">' + (S.mode === 'remote' ? 'Los datos viven en la base de la demo y se borran solos a los 90 días.' : 'Todo vive en este navegador. Nada sale a internet.') + '</p><div class="actions">'
    + '<button type="button" class="btn quiet" data-act="seed">Cargar pedidos de ejemplo</button><button type="button" class="btn danger" data-act="clearorders">Borrar todos los pedidos</button><button type="button" class="btn danger" data-act="reset">Restaurar la demo</button></div></div>';
}
async function saveSettings(form) {
  const f = new FormData(form), err = el('serr'), fail = m => { err.textContent = m; err.hidden = false; };
  if (!String(f.get('name') || '').trim()) return fail('El local necesita un nombre.');
  const next = { ...S.settings, name: f.get('name'), tagline: f.get('tagline'), hours: f.get('hours'), whatsapp: f.get('whatsapp'), minOrder: f.get('minOrder'), auto: f.get('auto') === 'on', deliveryFee: f.get('deliveryFee'), recompraDays: Number(f.get('recompraDays')),
    schedule: DAYS.map((_, i) => ({ on: f.get('on' + i) === 'on', from: f.get('from' + i) || '20:00', to: f.get('to' + i) || '00:00' })), zones: parseLines(f.get('zones'), 12).map(z => ({ name: z.name, fee: z.price })) };
  if (next.auto && !next.schedule.some(d => d.on)) return fail('Para el horario automático elegí al menos un día.');
  try { await LC.act('saveSettings', next); } catch (e) { return fail(e.message); } LC.toast('Ajustes guardados'); renderAdmin();
}

/* ---------- eventos ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button,a'); if (!t || !inPanel()) return; const d = t.dataset, id = Number(d.id);
  if (d.tab) { tab = d.tab; history.replaceState(null, '', '#panel/' + tab); renderAdmin(); }
  else if (d.filter) { filter = d.filter; renderTab(); } else if (d.cfilter) { cfilter = d.cfilter; renderTab(); } else if (d.range) { range = d.range; renderTab(); }
  else if (d.act === 'adv') { const o = S.orders.find(x => x.id === id); if (o && NEXT[o.status]) run(() => LC.act('setStatus', id, NEXT[o.status][0])); }
  else if (d.act === 'cancel') { if (confirm('¿Cancelar el pedido #' + d.id + '?')) run(() => LC.act('setStatus', id, 'cancelado')); }
  else if (d.act === 'print') printTicket(id);
  else if (d.act === 'printcash') { const c = cashHtml(cashDay); printHtml('<h2>' + esc(S.settings.name) + '</h2><div>Cierre de caja · ' + esc(cashDay.split('-').reverse().join('/')) + '</div><div>Documento de demostración</div><hr>' + c.html); }
  else if (d.act === 'csv') exportCsv();
  else if (d.act === 'logout') { await LC.logout(); }
  else if (d.act === 'newp') openProduct(null);
  else if (d.act === 'editp') openProduct(d.pid);
  else if (d.act === 'noimg') { draftImg = ''; const i = el('pimg'); i.hidden = true; i.removeAttribute('src'); const f = el('pfile'); if (f) f.value = ''; }
  else if (d.act === 'delp') { const p = S.products.find(x => x.id === d.pid); if (p && confirm('¿Eliminar "' + p.name + '" de la carta?')) run(() => LC.act('deleteProduct', d.pid)); }
  else if (d.act === 'up' || d.act === 'down') { const ids = S.products.map(p => p.id), i = ids.indexOf(d.pid), j = i + (d.act === 'up' ? -1 : 1); if (i >= 0 && j >= 0 && j < ids.length) { [ids[i], ids[j]] = [ids[j], ids[i]]; run(() => LC.act('reorder', ids)); } }
  else if (d.act === 'togglec') { const c = S.coupons.find(x => x.code === d.code); if (c) run(() => LC.act('saveCoupon', { ...c, active: !c.active })); }
  else if (d.act === 'delc') { if (confirm('¿Eliminar el cupón ' + d.code + '?')) run(() => LC.act('deleteCoupon', d.code)); }
  else if (d.act === 'seed') { known = null; run(async () => { const n = await LC.act('seed'); LC.toast(n + ' pedidos de ejemplo cargados'); }); }
  else if (d.act === 'clearorders') { if (confirm('¿Borrar todos los pedidos?')) { known = null; run(() => LC.act('clearOrders')); } }
  else if (d.act === 'reset') { if (confirm('Se borran pedidos, carta, ajustes y cupones de esta demo. ¿Seguir?')) { known = null; run(async () => { await LC.act('reset'); }); } }
});
document.addEventListener('input', e => { if (e.target.id === 'oq') { q = e.target.value; renderOList(); } else if (e.target.id === 'cq') { cq = e.target.value; renderCList(); } });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'open-switch') run(() => LC.act('saveSettings', { ...S.settings, open: t.checked }));
  else if (t.dataset.avail) { const p = S.products.find(x => x.id === t.dataset.avail); if (p) run(() => LC.act('saveProduct', { ...p, active: t.checked })); }
  else if (t.id === 'cashday') { cashDay = t.value || cashDay; const b = el('cashbox'); if (b) b.innerHTML = cashHtml(cashDay).html; }
  else if (t.id === 'pfile' && t.files[0]) resizeImage(t.files[0]).then(u => { draftImg = u; const i = el('pimg'); i.src = u; i.hidden = false; el('perr').hidden = true; }).catch(er => { const x = el('perr'); x.textContent = er.message; x.hidden = false; t.value = ''; });
});
document.addEventListener('submit', async e => {
  const id = e.target.id; if (!['login', 'pform', 'sform', 'clubform', 'cform', 'pinform'].includes(id)) return; e.preventDefault();
  if (id === 'login') { busy = true; loginErr = false; try { const ok = await LC.login(new FormData(e.target).get('pin')); loginErr = ok ? false : true; } catch (er) { loginErr = er.message; } busy = false; renderAdmin(); }
  else if (id === 'pform') saveProduct(e.target);
  else if (id === 'sform') saveSettings(e.target);
  else if (id === 'clubform') { const f = new FormData(e.target); run(() => LC.act('saveSettings', { ...S.settings, club: { on: f.get('on') === 'on', goal: Number(f.get('goal')), reward: Number(f.get('reward')) } }), 'Club guardado').then(renderAdmin); }
  else if (id === 'cform') { const f = Object.fromEntries(new FormData(e.target)); const ok = await run(() => LC.act('saveCoupon', { ...f, firstOrderOnly: f.firstOrderOnly === 'on', active: true }), 'Cupón creado'); if (ok) renderAdmin(); else { const x = el('cerr'); if (x) { x.textContent = 'Revisá el código: tiene que tener al menos 3 letras o números.'; x.hidden = false; } } }
  else if (id === 'pinform') { const f = new FormData(e.target), x = el('perr2'); try { await LC.act('changePin', f.get('current'), f.get('next')); e.target.reset(); LC.toast('Clave cambiada'); } catch (er) { x.textContent = er.message; x.hidden = false; } }
});
el('pclose').onclick = () => el('pdialog').close();
el('pdialog').addEventListener('click', e => { if (e.target === el('pdialog')) el('pdialog').close(); });

/* pedidos que entran desde la carta: aviso con sonido */
LC.onChange(what => {
  if (!inPanel()) return;
  if (what === 'auth') { renderAdmin(); return; }
  if (what !== 'data' && what !== 'ready') return;
  if (!LC.authed()) { if (!el('login')) renderAdmin(); return; }
  if (known) { const fresh = S.orders.filter(o => !known.has(o.id) && o.status === 'pendiente'); if (fresh.length) { LC.toast('Nuevo pedido #' + fresh[0].id + ' · ' + fresh[0].name); LC.beep(); } }
  known = new Set(S.orders.map(o => o.id));
  const ae = document.activeElement;
  if (el('pdialog').open || (ae && ae.closest && ae.closest('#tabbody form, #oq, #cq, #login'))) return;
  renderAdmin();
});
setInterval(() => { if (inPanel() && LC.authed() && tab === 'pedidos' && document.visibilityState === 'visible' && !el('pdialog').open && document.activeElement?.id !== 'oq') renderOList(); }, 30000);

window.addEventListener('hashchange', route);
LC.init().then(route);

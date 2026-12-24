(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), dlg = $('#dlg');
const h = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const hm = m => String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), toMin = t => { const [a, b] = String(t).split(':'); return a * 60 + +b; };
const money = n => n ? '$' + Number(n).toLocaleString('es-AR') : 'A consultar';
const pic = n => (window.__IMG && window.__IMG[n]) || `img/${encodeURIComponent(n)}.jpg`; // public/img/<nombre>.jpg
const price = v => (v.was > v.price ? `<s>${money(v.was)}</s> ` : '') + money(v.price);
const D = d => new Date(d + 'T12:00:00Z'), fmt = (d, o) => D(d).toLocaleDateString('es-AR', { timeZone: 'UTC', ...o });
const long = d => { const t = fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''); return t[0].toUpperCase() + t.slice(1); };
const add = (d, n) => new Date(+D(d) + n * 864e5).toISOString().slice(0, 10);
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ST = { ok: 'Confirmado', done: 'Atendido', noshow: 'No vino', cancel: 'Cancelado' };
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); };

async function api(path, body, method) {
  method ||= body ? 'POST' : 'GET'; let status, data;
  try {
    if (window.__LOCAL) ({ status, body: data } = await window.__LOCAL(method, path, body || {}));
    else { const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); status = r.status; data = await r.json(); }
  } catch { throw new Error('No hay conexión. Probá de nuevo.'); }
  if (status === 401 && path.startsWith('/api/panel')) { S.me = null; close(); login(); }
  if (status >= 400) throw new Error(data.error || 'Algo falló.');
  return data;
}
const S = { extra: false, info: null, me: null, svc: null, pro: '', days: [], date: '', s: null, tab: 'agenda', d: '', view: 'pros', base: null };
const close = () => dlg.open && dlg.close();
function open(title, html, cls = '') { dlg.className = cls; dlg.innerHTML = `<div class="in"><div class="h"><h2>${title}</h2><button class="x" data-x aria-label="Cerrar">✕</button></div>${html}</div>`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; $('[data-x]', dlg).onclick = close; }
dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
// Envía un formulario con el botón bloqueado y el error a la vista
function form(f, fn) { f.onsubmit = async e => { e.preventDefault(); const b = $('button[type=submit],button:not([type])', f), er = $('.err', f); b.disabled = true; er.textContent = ''; try { await fn(Object.fromEntries(new FormData(f)), f); } catch (x) { er.textContent = x.message; } b.disabled = false; }; }
const guard = fn => async e => { const b = e.currentTarget; b.disabled = true; try { await fn(e); } catch (x) { toast(x.message); } b.disabled = false; };
const av = (n, c) => `<span class="av" style="background:${h(c)}" aria-hidden="true">${h(n[0])}</span>`;
let here = window.__LOCAL_NAV ? '#/' : null; // la vista previa navega en memoria; la app real, con el hash
const go = x => { if (here !== null) { here = x; route(); } else if (location.hash === x) route(); else location.hash = x; };
document.addEventListener('click', e => { const a = here !== null && e.target.closest('a[href^="#/"]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); } });
const banner = () => S.info.demo ? `<div class="demo">Demo de Zenix AR. ${(here ?? location.hash).startsWith('#/panel') ? '<a href="#/">Ver la página de clientes</a>' : 'Reservas de prueba. <a href="#/panel">Ver el panel</a>'}</div>` : '';

// ---------- cliente ----------
const store = { get: () => { try { return JSON.parse(localStorage.getItem('spa-turno')); } catch { return null; } }, set: v => { try { v ? localStorage.setItem('spa-turno', JSON.stringify(v)) : localStorage.removeItem('spa-turno'); } catch {} } };
// Encuadre horizontal de cada foto cuando se recorta en vertical (en %)
const FOCUS = { tatami: 58, pulido: 53, piedras: 70, hidro: 57, sauna: 56, acu: 60 }, focus = n => `style="--x:${FOCUS[n] ?? 50}%"`;
const near = d => d === S.info.today ? 'Hoy' : d === add(S.info.today, 1) ? 'Mañana' : fmt(d, { weekday: 'short', day: 'numeric' }).replace(/[.,]/g, '').replace(/^./, c => c.toUpperCase());
const scenes = () => [...S.info.services].sort((a, b) => !!b.promo - !!a.promo);
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
let spy = null;

// En la compu, un gesto de rueda o trackpad, o una flecha, pasa una escena entera con un movimiento parejo.
// En el celu queda el deslizamiento propio del teléfono.
function desk(feed) {
  let raf = 0, to = null, quiet = 0, prev = 0, sum = 0;
  const all = $$('.sc', feed), top = i => all[i].offsetTop, near = () => Math.round(feed.scrollTop / feed.clientHeight);
  const go = i => {
    i = Math.max(0, Math.min(all.length - 1, i)); if (i === (to ?? near()) && Math.abs(feed.scrollTop - top(i)) < 2) return;
    cancelAnimationFrame(raf); to = i; feed.style.scrollSnapType = 'none';
    const from = feed.scrollTop, ms = calm() ? 0 : 620; let t0 = 0;
    const step = now => { t0 ||= now; const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = t < .5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
      feed.scrollTop = from + (top(i) - from) * e;
      if (t < 1) raf = requestAnimationFrame(step); else { to = null; feed.scrollTop = top(i); feed.style.scrollSnapType = ''; } };
    raf = requestAnimationFrame(step);
  };
  const by = d => go((to ?? near()) + d);
  feed.addEventListener('wheel', e => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault();
    const d = e.deltaY * (e.deltaMode ? 40 : 1), now = e.timeStamp, fresh = now - quiet > 160 || d * prev < 0 || Math.abs(d) > Math.abs(prev) * 1.6 + 6; // la inercia del trackpad va bajando: no cuenta como otro gesto
    if (fresh) sum = 0; quiet = now; prev = d; if (to !== null) { sum = NaN; return; }
    sum += d; if (Math.abs(sum) >= 12) { by(Math.sign(sum)); sum = NaN; }
  }, { passive: false });
  feed.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return; const b = e.target.closest('button'), k = e.key;
    const d = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[k] ?? (k === ' ' && !b ? (e.shiftKey ? -1 : 1) : 0);
    if (d) by(d); else if (k === 'Home') go(0); else if (k === 'End') go(all.length - 1); else return; e.preventDefault();
  });
  $('.hint', feed)?.addEventListener('click', () => by(1));
}
// Cada servicio es una escena a pantalla completa; se pasa de una a otra deslizando.
async function home(id) {
  const list = scenes(), mine = store.get(), my = mine && mine.date >= S.info.today ? mine : null;
  app.innerHTML = `<div class="im">${banner()}<div class="stage"><header class="over"><b>${h(S.info.biz.name)}</b><nav>${my ? `<a href="#/turno/${h(my.token)}">Mi turno</a>` : ''}<button id="menu">Servicios</button></nav></header>
  <div class="feed" id="feed" tabindex="0" aria-label="Experiencias">${list.map((v, i) => `<section class="sc" id="sc-${h(v.id)}" data-id="${h(v.id)}" aria-label="${h(v.name)}"><img src="${pic(v.img || 'solo')}" ${focus(v.img)} alt="" ${i > 1 ? 'loading="lazy"' : ''}><div class="tx">
    ${v.promo ? `<p class="tagp">${h(v.promo)}</p>` : ''}<h2>${h(v.name)}</h2><p class="d">${h(v.descr)} <span>${v.duration} minutos.</span></p><div class="hs"><i class="ph"></i><i class="ph"></i></div>
    <button class="go" data-go="${h(v.id)}"><span>Reservar</span><span>${price(v)}</span></button>${i === 0 && list.length > 1 ? '<button class="hint">Deslizá para ver más</button>' : ''}</div></section>`).join('')}</div>
  <div class="dots" aria-hidden="true">${list.map(v => `<i data-dot="${h(v.id)}"></i>`).join('')}</div></div></div>`;
  const feed = $('#feed'), mark = x => { S.at = x; $$('.dots i').forEach(d => d.classList.toggle('on', d.dataset.dot === x)); $$('.sc').forEach(s => s.classList.toggle('on', s.dataset.id === x)); const n = $(`.sc.on + .sc img`); if (n) n.loading = 'eager'; };
  spy?.disconnect(); spy = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && mark(e.target.dataset.id)), { root: feed, threshold: .6 }); $$('.sc').forEach(s => spy.observe(s));
  const at = list.some(v => v.id === (id || S.at)) ? id || S.at : list[0].id; $('#sc-' + CSS.escape(at)).scrollIntoView(); mark(at);
  desk(feed); if (matchMedia('(hover:hover)').matches) feed.focus({ preventScroll: true });
  const rest = () => $$('.sc > img').forEach(i => { i.loading = 'eager'; i.decode?.().catch(() => {}); }); document.readyState === 'complete' ? setTimeout(rest, 300) : addEventListener('load', () => setTimeout(rest, 300), { once: true });
  $('#menu').onclick = menu; $$('[data-go]').forEach(b => b.onclick = () => reserve(b.dataset.go));
  try { S.next = (await api('/api/next')).next; } catch { S.next = {}; }
  if (!feed.isConnected) return; S.pick = {};
  list.forEach(v => { const n = S.next[v.id] || [], box = $(`#sc-${CSS.escape(v.id)} .hs`); S.pick[v.id] = n[0];
    box.innerHTML = n.length ? n.map((x, i) => `<button data-i="${i}" aria-pressed="${!i}">${near(x.date)} ${hm(x.s)}</button>`).join('') + '<button data-more>Más</button>' : '<button data-more>Ver horarios</button>';
    $$('[data-i]', box).forEach(b => b.onclick = () => { S.pick[v.id] = n[b.dataset.i]; $$('[data-i]', box).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('[data-more]', box).onclick = () => choose(v.id); });
}
function menu() {
  const list = scenes(), cats = [...new Set(list.map(s => s.category))];
  open('Servicios', cats.map(c => `<section class="cat"><h3>${h(c)}</h3>${list.filter(s => s.category === c).map(s => `<button class="mi" data-id="${h(s.id)}"><img src="${pic(s.img || 'solo')}" alt="" loading="lazy"><span><strong>${h(s.name)}</strong>${s.duration} minutos</span><b>${price(s)}</b></button>`).join('')}</section>`).join('') + `<p class="mf">${h(S.info.biz.address)}<br><a href="#/panel">Entrar al panel</a></p>`, 'sheet');
  $$('.mi', dlg).forEach(b => b.onclick = () => { close(); $('#sc-' + CSS.escape(b.dataset.id)).scrollIntoView({ behavior: 'auto' }); });
}
const start = id => { S.svc = S.info.services.find(s => s.id === id); S.pro = ''; S.extra = false; S.days = []; S.date = ''; S.s = null; };
const prosOf = v => S.info.pros.filter(p => p.services.includes(v.id)), elige = v => v.staff === 1 && prosOf(v).length > 1;
// Con el horario ya elegido va directo a los datos; si se puede elegir profesional o sumar algo, pasa antes por la elección.
function reserve(id) { const p = S.pick?.[id]; start(id); if (p) { S.date = p.date; S.s = p.s; } if (p && !S.svc.extra && !elige(S.svc)) confirmar(); else choose(id, true); }
const quien = v => { const p = prosOf(v); return v.staff === 2 ? 'Te atienden dos profesionales' : v.staff === 1 && p.length === 1 ? 'Te atiende ' + h(p[0].name) : ''; };
function choose(id, keep) {
  if (!keep) start(id);
  const v = S.svc, pros = prosOf(v);
  open(h(v.name), `<div class="book">${v.extra ? `<label class="extra"><input type="checkbox" id="ex" ${S.extra ? 'checked' : ''}><span><strong>Sumale ${h(v.extra.name.toLowerCase())}</strong>${v.extra.duration} minutos, justo antes o después</span><b>+ ${money(v.extra.price)}</b></label>` : ''}
  ${elige(v) ? `<h3>¿Con qué profesional?</h3><div class="who"><button data-p="" aria-pressed="${!S.pro}">Cualquiera</button>${pros.map(p => `<button data-p="${h(p.id)}" aria-pressed="${S.pro === p.id}">${h(p.name)}</button>`).join('')}</div>` : quien(v) ? `<p class="quien">${quien(v)}</p>` : ''}
  <h3>¿Cuándo?</h3><div id="dd"></div></div><div class="bar" id="bar"></div>`, 'sheet');
  if ($('#ex')) $('#ex').onchange = e => { S.extra = e.target.checked; loadDays(); };
  $$('[data-p]', dlg).forEach(b => b.onclick = () => { S.pro = b.dataset.p; $$('[data-p]', dlg).forEach(x => x.setAttribute('aria-pressed', x === b)); loadDays(); });
  loadDays();
}
const total = () => S.svc.price ? money(S.svc.price + (S.extra ? S.svc.extra.price : 0)) : 'A consultar';
let dayTurn = 0;
async function loadDays() {
  const box = $('#dd'), t = ++dayTurn; if (!box) return; if (!box.innerHTML) box.innerHTML = '<p class="muted">Buscando horarios…</p>'; else box.classList.add('wait');
  try { const r = await api(`/api/days?service=${encodeURIComponent(S.svc.id)}&pro=${encodeURIComponent(S.pro)}${S.extra ? '&extra=1' : ''}`); if (t !== dayTurn || !box.isConnected) return; S.days = r.days; } catch (e) { if (t === dayTurn) box.innerHTML = `<p class="err">${h(e.message)}</p>`; return; }
  box.classList.remove('wait');
  const ok = S.days.find(d => d.date === S.date && d.slots.length) || S.days.find(d => d.slots.length); S.date = ok ? ok.date : ''; if (!ok || !ok.slots.includes(S.s)) S.s = null; paintDays(true);
}
function paintDays(first) {
  const box = $('#dd'), sc = $('.days', box)?.scrollLeft || 0, day = S.days.find(d => d.date === S.date);
  const grp = (t, a) => a.length ? `<h4>${t}</h4><div class="slots">${a.map(s => `<button class="slot" data-s="${s}" aria-pressed="${s === S.s}">${hm(s)}</button>`).join('')}</div>` : '';
  box.innerHTML = `<div class="days">${S.days.map(d => `<button class="day" data-d="${d.date}" aria-label="${long(d.date)}${d.slots.length ? '' : ', sin lugar'}" aria-pressed="${d.date === S.date}" ${d.slots.length ? '' : 'disabled'}>${fmt(d.date, { weekday: 'short' }).replace('.', '')}<b>${+d.date.slice(8)}</b>${fmt(d.date, { month: 'short' }).replace('.', '')}</button>`).join('')}</div>` +
    (day ? grp('Mañana', day.slots.filter(s => s < 780)) + grp('Tarde', day.slots.filter(s => s >= 780)) : `<p>No quedan horarios en las próximas cuatro semanas. ${S.extra ? 'Probá sin el agregado.' : S.pro ? 'Probá con otra terapeuta.' : 'Escribile al spa.'}</p>`);
  const r = $('.days', box), sel = $('.day[aria-pressed=true]', box); r.scrollLeft = first && sel ? sel.offsetLeft - r.offsetLeft - 80 : sc;
  $$('.day', box).forEach(b => b.onclick = () => { S.date = b.dataset.d; S.s = null; paintDays(); });
  $$('.slot', box).forEach(b => b.onclick = () => { S.s = +b.dataset.s; $$('.slot', box).forEach(x => x.setAttribute('aria-pressed', x === b)); paintBar(); });
  paintBar();
}
function paintBar() {
  $('#bar').innerHTML = `<div><b>${S.s == null ? 'Elegí un horario' : `${long(S.date).replace(/ de \S+$/, '')}, ${hm(S.s)}`}</b><span>${total()}</span></div><button class="cta" ${S.s == null ? 'disabled' : ''}>Continuar</button>`;
  $('#bar .cta').onclick = confirmar;
}
function confirmar() {
  const pro = S.info.pros.find(p => p.id === S.pro), v = S.svc;
  open('Tus datos', `<div class="sum"><p><b>${h(v.name)}${S.extra ? ' y ' + h(v.extra.name.toLowerCase()) : ''}</b>${long(S.date)}, ${hm(S.s)}${pro ? '<br>Con ' + h(pro.name) : elige(v) ? '<br>Con la profesional que esté libre' : quien(v) ? '<br>' + quien(v) : ''}<br>${total()}</p><button class="link" id="chg">Cambiar</button></div>
  <form><label for="n">Nombre</label><input id="n" name="name" autocomplete="name" maxlength="60" required><label for="t">WhatsApp</label><input id="t" name="phone" type="tel" autocomplete="tel" maxlength="25" placeholder="11 5555 5555" required><label for="o">Algo que debamos saber <small>(opcional)</small></label><textarea id="o" name="note" rows="2" maxlength="300"></textarea><p class="err" role="alert"></p><button class="cta full">Reservar</button></form>`, 'sheet');
  $('#chg').onclick = () => choose(v.id, true);
  form($('form', dlg), async f => { const r = await api('/api/bookings', { ...f, service: v.id, pro: S.pro, extra: S.extra, date: S.date, s: S.s }); store.set({ token: r.booking.token, date: r.booking.date }); close(); S.fresh = true; go('#/turno/' + r.booking.token); });
}
function ics(b) {
  const at = m => b.date.replace(/-/g, '') + 'T' + hm(m).replace(':', '') + '00', esc = t => t.replace(/([,;\\])/g, '\\$1'), all = [b, ...b.extras];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zenix AR//Turnos//ES', 'BEGIN:VEVENT', 'UID:' + b.code + b.date + '@agendamiturno', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''), 'DTSTART;TZID=America/Argentina/Buenos_Aires:' + at(Math.min(...all.map(x => x.s))), 'DTEND;TZID=America/Argentina/Buenos_Aires:' + at(Math.max(...all.map(x => x.e))), 'SUMMARY:' + esc(all.map(x => x.service).join(' y ') + ' en ' + S.info.biz.name), 'LOCATION:' + esc(S.info.biz.address), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
async function ticket(token) {
  let b; try { b = (await api('/api/booking?token=' + encodeURIComponent(token))).booking; } catch (e) { store.set(null); app.innerHTML = `<main class="wrap"><div class="box"><h2>${h(e.message)}</h2><p style="margin-top:14px"><a class="btn" href="#/">Ir al inicio</a></p></div></main>`; return; }
  const off = b.status === 'cancel', plan = [{ s: b.s, e: b.e, service: b.service, who: b.pro ? 'Con ' + b.pro + (b.pro2 ? ' y ' + b.pro2 : '') : '' }, ...b.extras].sort((x, y) => x.s - y.s), sum = b.price ? money(b.price + b.extras.reduce((t, x) => t + x.price, 0)) : 'Precio a consultar';
  if (off) store.set(null); scrollTo(0, 0);
  app.innerHTML = `<div class="im tkv ${off ? 'off' : ''}">${banner()}<div class="stage"><img class="bg" src="${pic(b.img || 'solo')}" ${focus(b.img)} alt=""><i class="scrim"></i><header class="over"><b>${h(S.info.biz.name)}</b><nav><a href="#/">Inicio</a></nav></header><main class="tx"><h1>${off ? 'Turno cancelado' : S.fresh ? 'Te esperamos' : 'Tu turno'}</h1><p class="d">${long(b.date)}</p>
  <ol class="plan">${plan.map(x => `<li><time>${hm(x.s)}</time><div><strong>${h(x.service)}</strong>${x.who ? h(x.who) + ', ' : ''}hasta las ${hm(x.e)}</div></li>`).join('')}</ol><p class="tkf"><span>${sum}</span><span>Código ${h(b.code)}</span></p>
  ${S.info.demo && !off ? '<a class="go one" href="#/panel">Ver cómo quedó en el panel</a>' : off ? '<a class="go one" href="#/">Reservar otro turno</a>' : ''}${b.status === 'ok' ? '<div class="tka"><button id="cal">Agregar al calendario</button><button id="c">Cancelar turno</button></div>' : ''}</main></div></div>`;
  S.fresh = false; S.seen = b.date; S.code = b.code;
  if ($('#cal')) $('#cal').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics(b)], { type: 'text/calendar' })); a.download = 'turno.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  if ($('#c')) $('#c').onclick = () => { open('¿Cancelar el turno?', `<p style="margin-top:10px">${b.extras.length ? 'Se cancela todo y los horarios quedan libres.' : 'El horario queda libre para otra persona.'}</p><div class="acts"><button class="btn warn" id="y">Sí, cancelar</button><button class="btn alt" id="no">Mantener el turno</button></div>`, 'sheet'); $('#no').onclick = close; $('#y').onclick = guard(async () => { await api('/api/booking/cancel', { token }); close(); ticket(token); }); };
}

// ---------- ingreso ----------
function login() {
  app.innerHTML = banner() + `<main class="wrap" style="max-width:460px;padding-top:12px"><div class="bar"><button class="back" aria-label="Volver">←</button><h2>Panel de ${h(S.info.biz.name)}</h2></div>
  ${S.info.demo ? `<div class="box"><h3>Probá el panel</h3><p class="muted" style="margin-top:4px">Entrá sin contraseña para ver cada vista.</p><div class="acts"><button class="btn" data-r="admin">Entrar como administradora</button><button class="btn alt" data-r="pro">Entrar como Lucía, terapeuta</button></div></div>` : ''}
  <form class="box"><h3>Entrar con tu cuenta</h3><label for="e">Correo</label><input id="e" name="email" type="email" autocomplete="username" required><label for="p">Contraseña</label><input id="p" name="password" type="password" autocomplete="current-password" required><p class="err" role="alert"></p><button class="btn full">Entrar</button></form></main>`;
  $('.back').onclick = () => go('#/');
  const enter = r => { S.me = r.me; S.tab = 'agenda'; S.view = 'pros'; S.d = S.seen || S.info.today; S.base = null; panel(); };
  $$('[data-r]').forEach(b => b.onclick = guard(async () => enter(await api('/api/demo-login', { role: b.dataset.r }))));
  form($('form'), async v => enter(await api('/api/login', v)));
}
function newPass(first) {
  const f = `<form class="${first ? 'box' : ''}">${first ? '<h2>Elegí tu contraseña</h2><p class="muted" style="margin-top:6px">La que te pasaron era temporal. Desde ahora solo vos vas a saber la tuya.</p>' : '<label for="c">Contraseña actual</label><input id="c" name="current" type="password" autocomplete="current-password" required>'}<label for="n">Contraseña nueva <small>(8 caracteres o más)</small></label><input id="n" name="next" type="password" minlength="8" autocomplete="new-password" required><p class="err" role="alert"></p><button class="btn full">Guardar contraseña</button></form>`;
  if (first) app.innerHTML = `<main class="wrap" style="max-width:460px;padding-top:30px">${f}</main>`; else open('Cambiar contraseña', f);
  form($('form', first ? app : dlg), async v => { await api('/api/panel/password', v); S.me.mustChange = false; close(); toast('Contraseña guardada'); if (first) panel(); });
}

// ---------- panel ----------
const TABS = { admin: [['agenda', 'Agenda'], ['equipo', 'Equipo'], ['servicios', 'Servicios'], ['box', 'Box'], ['ajustes', 'Ajustes']], pro: [['agenda', 'Mi agenda'], ['horarios', 'Mis horarios'], ['cuenta', 'Mi cuenta']] };
async function panel() {
  if (!S.me) return login(); if (S.me.mustChange) return newPass(true);
  S.d ||= S.info.today;
  app.innerHTML = banner() + `<div class="head"><div class="wrap wide"><b>${h(S.me.role === 'admin' ? S.info.biz.name : 'Hola, ' + S.me.name)}</b><button id="out">Salir</button></div></div><nav class="tabs"><div class="wrap wide">${TABS[S.me.role].map(([k, t]) => `<button data-t="${k}" ${k === S.tab ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</div></nav><main class="wrap wide" id="v" style="padding-bottom:60px"><p class="muted" style="padding:20px 0">Cargando…</p></main>`;
  $('#out').onclick = guard(async () => { await api('/api/logout', {}); S.me = null; go('#/'); });
  $$('.tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.t; panel(); });
  $('.tabs [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  try { S.base = await api('/api/panel/base'); await V[S.tab](); } catch (e) { if ($('#v')) $('#v').innerHTML = `<p class="err">${h(e.message)}</p>`; }
}
const V = {};
V.agenda = async () => {
  const a = await api('/api/panel/agenda?date=' + S.d), v = $('#v'); if (!v) return; const adm = S.me.role === 'admin';
  const live = a.bookings.filter(b => b.status !== 'cancel'), n = a.now, busyRooms = new Set(live.filter(b => b.status === 'ok' && b.s <= n.min && n.min < b.busy).map(b => b.room_id)).size;
  v.innerHTML = `<div class="nav"><button data-n="-1" aria-label="Día anterior">‹</button><h2>${long(a.date)}</h2><button data-n="1" aria-label="Día siguiente">›</button></div>
  <div class="stat"><span><b>${live.length}</b>${live.length === 1 ? 'turno' : 'turnos'}</span>${adm && a.date === n.date ? `<span><b>${busyRooms} de ${a.rooms.filter(r => r.active).length}</b>box ocupados ahora</span>` : ''}${a.date !== n.date ? '<button class="link" id="hoy" style="padding:0;min-height:32px">Ir a hoy</button>' : ''}</div>
  <div class="tools">${adm ? `<div class="seg">${[['pros', 'Terapeutas'], ['rooms', 'Box'], ['list', 'Lista']].map(([k, t]) => `<button data-v="${k}" aria-pressed="${S.view === k}">${t}</button>`).join('')}</div>` : '<button class="btn alt sm" id="blk" style="margin:0">Bloquear horario</button>'}<button class="btn sm" id="new">Nuevo turno</button></div>${a.closed ? '<p class="box">El spa figura cerrado este día. No se ofrecen horarios.</p>' : ''}<div id="g"></div>`;
  $$('[data-n]').forEach(b => b.onclick = () => { S.d = add(S.d, +b.dataset.n); V.agenda().catch(e => toast(e.message)); }); if ($('#hoy')) $('#hoy').onclick = () => { S.d = n.date; V.agenda(); };
  $$('[data-v]').forEach(b => b.onclick = () => { S.view = b.dataset.v; V.agenda(); });
  $('#new').onclick = () => editor(); if ($('#blk')) $('#blk').onclick = () => blockForm('p:' + S.me.proId, 'tu agenda');
  const g = $('#g');
  if (S.view === 'list' && adm) g.innerHTML = a.bookings.length ? a.bookings.map(b => `<button class="item ${b.status === 'cancel' ? 'dim' : ''}" data-b="${b.id}"><b>${hm(b.s)}</b><div><b>${h(b.client)}</b><small>${h(b.service)}<br>${b.pro ? h(b.pro) + (b.pro2 ? ' y ' + h(b.pro2) : '') + ', ' : ''}${h(b.room)}</small></div><span class="st">${ST[b.status]}</span></button>`).join('') : '<p class="box">No hay turnos este día.</p>';
  else {
    const byRoom = adm && S.view === 'rooms', cols = byRoom ? a.rooms.filter(r => r.active || live.some(b => b.room_id === r.id)) : [...a.pros.filter(p => p.active || live.some(b => b.pro_id === p.id || b.pro2_id === p.id)), ...a.rooms.filter(r => live.some(b => !b.pro_id && b.room_id === r.id)).map(r => ({ ...r, space: true }))]; // sauna y jacuzzi van aparte: no tienen terapeuta
    const hs = a.hours.filter(x => cols.some(c => byRoom || c.id === x.pro_id)), pts = [...hs, ...live.map(b => ({ s: b.s, e: b.busy }))];
    const lo = Math.floor((pts.length ? Math.min(...pts.map(p => p.s)) : 600) / 60) * 60, hi = Math.ceil((pts.length ? Math.max(...pts.map(p => p.e)) : 1200) / 60) * 60, k = 1.15, y = m => (m - lo) * k, H = (hi - lo) * k;
    g.innerHTML = `<div class="gridwrap"><div class="grid"><div class="axis"><header></header><div style="position:relative;height:${H}px">${`<i style="top:9px">${hm(lo)}</i>` + Array.from({ length: (hi - lo) / 60 - 1 }, (_, i) => `<i style="top:${(i + 1) * 60 * k}px">${hm(lo + (i + 1) * 60)}</i>`).join('')}</div></div>${cols.map(c => {
      const ev = live.filter(b => byRoom || c.space ? b.room_id === c.id && (byRoom || !b.pro_id) : b.pro_id === c.id || b.pro2_id === c.id), bl = a.blocks.filter(b => b.ref === (byRoom || c.space ? 'r:' : 'p:') + c.id), x = byRoom || c.space ? null : a.hours.find(z => z.pro_id === c.id);
      const off = byRoom || c.space ? '' : x ? `<div class="off" style="top:0;height:${y(x.s)}px"></div><div class="off" style="top:${y(x.e)}px;bottom:0"></div>` : '<div class="off" style="top:0;bottom:0"></div>';
      return `<section class="col"><header>${byRoom || c.space ? '' : `<span class="dot" style="background:${h(c.color)}"></span>`}${h(c.name)}</header><div class="lane" style="height:${H}px;--h:${60 * k}px">${off}${ev.map(b => { const col = !byRoom && b.pro2_id === c.id ? b.color2 : b.color; return `<div class="prep" style="top:${y(b.s)}px;height:${(b.busy - b.s) * k}px;background:${h(col)}"></div><button class="ev ${b.status}" data-b="${b.id}" style="top:${y(b.s) + 1}px;height:${(b.e - b.s) * k - 2}px;background:${h(col)}"><b>${h(b.client)}</b><span>${hm(b.s)}${byRoom && !b.pro ? '' : ', '}${byRoom ? h(b.pro) + (b.pro2 ? ' y ' + h(b.pro2) : '') : h(b.room)}</span><span>${h(b.service)}</span></button>`; }).join('')}${bl.map(b => { const s = Math.max(b.s, lo), e = Math.min(b.e, hi); return e > s ? `<button class="ev blk" data-k="${b.id}" style="top:${y(s)}px;height:${(e - s) * k - 2}px"><b>Bloqueado</b><span>${h(b.note)}</span></button>` : ''; }).join('')}${a.date === n.date && n.min > lo && n.min < hi ? `<div class="nowl" style="top:${y(n.min)}px"></div>` : ''}</div></section>`; }).join('')}</div></div>`;
  }
  const mark = S.code && a.bookings.find(b => b.code === S.code && !b.parent), el = mark && $(`[data-b="${mark.id}"]`, g);
  if (el) { S.code = ''; el.classList.add('new'); el.scrollIntoView({ block: 'center', inline: 'center' }); }
  $$('[data-b]', g).forEach(e => e.onclick = () => { const b = a.bookings.find(x => x.id === e.dataset.b); detail({ ...b, kin: a.bookings.filter(x => x.status !== 'cancel' && (x.parent === b.id || x.id === b.parent)) }); });
  $$('[data-k]', g).forEach(e => e.onclick = () => { const b = a.blocks.find(x => x.id === e.dataset.k); open('Horario bloqueado', `<p style="margin-top:10px">${hm(b.s)} a ${hm(b.e)}${b.note ? ': ' + h(b.note) : ''}</p><div class="acts"><button class="btn warn" id="q">Quitar bloqueo</button></div>`); $('#q').onclick = guard(async () => { await api('/api/panel/blocks/' + b.id, null, 'DELETE'); close(); V.agenda(); }); });
};
function detail(b) {
  let d = b.phone.replace(/\D/g, '').replace(/^0/, ''); if (d.length === 10) d = '549' + d;
  const msg = `Hola ${b.client}, te recordamos tu turno de ${b.service} en ${S.info.biz.name}: ${long(b.date)} a las ${hm(b.s)}.`;
  open(h(b.client), `<dl><dt>Estado</dt><dd>${ST[b.status]}</dd><dt>Servicio</dt><dd>${h(b.service)}</dd><dt>Día</dt><dd>${long(b.date)}</dd><dt>Hora</dt><dd>${hm(b.s)} a ${hm(b.e)}${b.busy > b.e ? `, preparación hasta ${hm(b.busy)}` : ''}</dd>${b.pro ? `<dt>Con</dt><dd>${h(b.pro)}${b.pro2 ? ' y ' + h(b.pro2) : ''}</dd>` : ''}<dt>Lugar</dt><dd>${h(b.room)}</dd><dt>Teléfono</dt><dd>${h(b.phone)}</dd><dt>Precio</dt><dd>${money(b.price)}</dd><dt>Código</dt><dd>${h(b.code)}</dd>${(b.kin || []).map(x => `<dt>${x.parent ? 'Agregado' : 'Va con'}</dt><dd>${h(x.service)}, ${hm(x.s)}</dd>`).join('')}${b.note ? `<dt>Nota</dt><dd>${h(b.note)}</dd>` : ''}</dl>
  <div class="acts">${b.status === 'ok' ? '<button class="btn" data-st="done">Marcar como atendido</button><button class="btn alt" id="mv">Cambiar día u horario</button>' : ''}${b.status !== 'cancel' ? `<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${d}?text=${encodeURIComponent(msg)}">Recordar por WhatsApp</a>` : ''}${b.status === 'ok' ? '<div class="two"><button class="btn warn" data-st="noshow">No vino</button><button class="btn warn" data-st="cancel">Cancelar</button></div>' : ''}${['done', 'noshow'].includes(b.status) ? '<button class="btn alt" data-st="ok">Volver a confirmado</button>' : ''}</div>`);
  $$('[data-st]', dlg).forEach(x => { x.onclick = guard(async () => { if (x.dataset.st === 'cancel' && !x.dataset.sure) { x.dataset.sure = 1; x.textContent = 'Sí, cancelar'; return; } await api(`/api/panel/bookings/${b.id}/status`, { status: x.dataset.st }); close(); toast('Turno actualizado'); V.agenda(); }); });
  if ($('#mv')) $('#mv').onclick = () => editor(b);
}
// Nuevo turno o cambio de horario: usa los mismos horarios libres que ve la clienta
function editor(b) {
  const adm = S.me.role === 'admin', mine = S.base.pros[0]?.services || [], sv = S.base.services.filter(s => s.active && (adm || mine.includes(s.id))); let pick = null;
  open(b ? 'Cambiar día u horario' : 'Nuevo turno', `<form>${b ? `<p class="muted" style="margin-top:8px">${h(b.client)}, ${h(b.service)}</p>` : `<label for="sv">Servicio</label><select id="sv">${sv.map(s => `<option value="${h(s.id)}">${h(s.name)}</option>`).join('')}</select>`}${adm ? '<label for="pr">Terapeuta</label><select id="pr"></select>' : ''}${b ? '' : '<div id="xb"></div>'}<label for="da">Día</label><input id="da" type="date" value="${b ? b.date : S.d}" required><label>Horarios libres</label><div id="sl"></div>${b ? '' : '<label for="n">Clienta o cliente</label><input id="n" name="name" maxlength="60" required><label for="t">Teléfono</label><input id="t" name="phone" type="tel" maxlength="25" required><label for="o">Nota <small>(opcional)</small></label><input id="o" name="note" maxlength="300">'}<p class="err" role="alert"></p><button class="btn full" type="submit">${b ? 'Guardar cambio' : 'Guardar turno'}</button></form>`);
  const sid = () => b ? b.service_id : $('#sv').value;
  const pros = () => { if (adm) $('#pr').innerHTML = '<option value="">Cualquiera libre</option>' + S.base.pros.filter(p => p.active && p.services.includes(sid())).map(p => `<option value="${h(p.id)}" ${b && b.pro_id === p.id ? 'selected' : ''}>${h(p.name)}</option>`).join(''); };
  // Agregado del servicio (p. ej. sauna): busca horarios con lugar para las dos cosas
  const addon = () => { if (b) return; const v = sv.find(x => x.id === sid()), x = v && v.extra && S.base.services.find(y => y.id === v.extra && y.active); $('#xb').innerHTML = x ? `<label class="extra"><input type="checkbox" id="px"><span><strong>Sumar ${h(x.name.toLowerCase())}</strong>${x.duration} minutos, justo antes o después</span><b>+ ${money(v.extra_price)}</b></label>` : ''; if (x) $('#px').onchange = slots; };
  let turn = 0; const slots = async () => { const t = ++turn, box = $('#sl'); pick = null; box.innerHTML = '<p class="muted">Buscando…</p>'; try { const r = await api(`/api/panel/slots?date=${$('#da').value}&pro=${adm ? $('#pr').value : ''}&${b ? 'booking=' + b.id : 'service=' + sid() + ($('#px')?.checked ? '&extra=1' : '')}`); if (t !== turn) return; box.innerHTML = r.slots.length ? `<div class="slots">${r.slots.map(s => `<button type="button" class="slot" data-s="${s}" aria-pressed="false">${hm(s)}</button>`).join('')}</div>` : '<p>No queda lugar ese día.</p>'; $$('.slot', box).forEach(x => x.onclick = () => { pick = +x.dataset.s; $$('.slot', box).forEach(z => z.setAttribute('aria-pressed', z === x)); }); } catch (e) { if (t === turn) box.innerHTML = `<p class="err">${h(e.message)}</p>`; } };
  pros(); addon(); slots(); if (!b) $('#sv').onchange = () => { pros(); addon(); slots(); }; if (adm) $('#pr').onchange = slots; $('#da').onchange = slots;
  form($('form', dlg), async v => { if (pick == null) throw new Error('Elegí un horario.'); const o = { date: $('#da').value, s: pick, pro: adm ? $('#pr').value : '' }; await api(b ? `/api/panel/bookings/${b.id}/move` : '/api/panel/bookings', b ? o : { ...o, ...v, service: sid(), extra: !!$('#px')?.checked }); S.d = o.date; close(); toast(b ? 'Turno cambiado' : 'Turno guardado'); V.agenda(); });
}
function blockForm(ref, name) {
  const d = S.d < S.info.today ? S.info.today : S.d;
  open('Bloquear ' + h(name), `<form><label for="da">Día</label><input id="da" name="date" type="date" min="${S.info.today}" value="${d}" required><div class="two"><div><label for="s">Desde</label><input id="s" name="s" type="time" step="300" value="13:00" required></div><div><label for="e">Hasta</label><input id="e" name="e" type="time" step="300" value="14:00" required></div></div><label for="o">Motivo <small>(opcional)</small></label><input id="o" name="note" maxlength="80"><p class="err" role="alert"></p><button class="btn full">Bloquear</button></form>`);
  form($('form', dlg), async v => { await api('/api/panel/blocks', { ref, date: v.date, s: toMin(v.s), e: toMin(v.e), note: v.note }); close(); toast('Horario bloqueado'); S.d = v.date; if (S.tab === 'agenda') V.agenda(); });
}
const hoursHTML = p => [1, 2, 3, 4, 5, 6, 0].map(d => { const x = p.hours.find(z => z.dow === d); return `<div class="hr"><label class="check"><input type="checkbox" data-d="${d}" ${x ? 'checked' : ''}>${DIAS[d]}</label><input type="time" step="300" aria-label="${DIAS[d]} desde" value="${hm(x ? x.s : 600)}" ${x ? '' : 'disabled'}><input type="time" step="300" aria-label="${DIAS[d]} hasta" value="${hm(x ? x.e : 1080)}" ${x ? '' : 'disabled'}></div>`; }).join('');
function hoursForm(f, p, done) { $$('.hr', f).forEach(r => $('[data-d]', r).onchange = e => $$('[type=time]', r).forEach(i => i.disabled = !e.target.checked)); form(f, async () => { await api('/api/panel/hours/' + p.id, { hours: $$('.hr', f).filter(r => $('[data-d]', r).checked).map(r => { const [a, b] = $$('[type=time]', r); return { dow: +$('[data-d]', r).dataset.d, s: toMin(a.value), e: toMin(b.value) }; }) }); toast('Horarios guardados'); done?.(); }); }
V.horarios = async () => { const p = S.base.pros[0]; $('#v').innerHTML = `<form class="box" style="max-width:560px"><h2>Mis horarios</h2><p class="muted" style="margin:4px 0 12px">Se ofrecen turnos solo dentro de estos horarios. Los turnos ya dados no cambian.</p>${hoursHTML(p)}<p class="err" role="alert"></p><button class="btn full">Guardar horarios</button></form><button class="btn alt" id="blk">Bloquear un horario puntual</button>`; hoursForm($('form'), p); $('#blk').onclick = () => blockForm('p:' + p.id, 'tu agenda'); };
V.cuenta = async () => { const p = S.base.pros[0]; $('#v').innerHTML = `<div class="box" style="max-width:560px"><h2>${h(S.me.name)}</h2><p class="muted">${h(S.me.email)}</p><h3 style="margin-top:18px">Servicios que hacés</h3><p>${S.base.services.filter(s => p.services.includes(s.id)).map(s => h(s.name)).join(', ') || 'Ninguno todavía'}</p><p class="muted" style="margin-top:4px">Los asigna la administradora.</p><div class="acts"><button class="btn alt" id="cp">Cambiar contraseña</button></div></div>`; $('#cp').onclick = () => newPass(false); };
const reload = async m => { S.info = await api('/api/info'); if (m) toast(m); panel(); };
V.equipo = async () => {
  $('#v').innerHTML = `<div class="nav"><h2>Equipo</h2></div><p class="muted">Cada profesional entra con su cuenta y maneja su propia agenda.</p><button class="btn" id="add" style="margin:14px 0 8px">Agregar profesional</button>${S.base.pros.map(p => `<button class="item ${p.active ? '' : 'dim'}" data-p="${h(p.id)}">${av(p.name, p.color)}<div><b>${h(p.name)}</b><small>${h(p.title)}</small></div><span class="st">${!p.active ? 'Desactivada' : !p.account ? 'Sin cuenta' : p.account.must_change ? 'Falta entrar' : 'Con cuenta'}</span></button>`).join('')}`;
  $('#add').onclick = () => proForm(); $$('[data-p]').forEach(b => b.onclick = () => proForm(S.base.pros.find(p => p.id === b.dataset.p)));
};
const checks = (list, on, name) => list.map(x => `<label class="check"><input type="checkbox" data-c="${name}" value="${h(x.id)}" ${on.includes(x.id) ? 'checked' : ''}>${h(x.name)}</label>`).join('');
const checked = n => $$(`[data-c=${n}]:checked`, dlg).map(x => x.value);
function proForm(p) {
  open(p ? h(p.name) : 'Agregar profesional', `<form><label for="n">Nombre</label><input id="n" name="name" maxlength="60" value="${h(p?.name)}" required><label for="ti">Especialidad</label><input id="ti" name="title" maxlength="80" value="${h(p?.title)}"><label for="em">Correo para entrar${p && !p.account ? ' <small>(crea su cuenta)</small>' : ''}</label><input id="em" name="email" type="email" maxlength="120" autocomplete="off" value="${h(p?.account?.email)}" ${p && !p.account ? '' : 'required'}><label>Servicios que hace</label>${checks(S.base.services.filter(x => x.staff), p?.services || [], 's')}<p class="err" role="alert"></p><button class="btn full" type="submit">${p ? 'Guardar' : 'Crear cuenta'}</button></form>
  ${p ? `<div class="acts"><button class="btn alt" id="ho">Horarios de trabajo</button><button class="btn alt" id="bk">Bloquear un horario</button>${p.account ? '<button class="btn alt" id="rs">Darle otra contraseña temporal</button>' : ''}<button class="btn ${p.active ? 'warn' : 'alt'}" id="ac">${p.active ? 'Desactivar' : 'Activar'}</button></div>` : ''}`);
  form($('form', dlg), async v => { const r = await api('/api/panel/pros', { ...v, id: p?.id, services: checked('s') }); await reload(); if (r.tempPassword) passCard(v.name, r); else { close(); toast('Cambios guardados'); } });
  if (!p) return;
  $('#ho').onclick = () => { open('Horarios de ' + h(p.name), `<form style="margin-top:12px">${hoursHTML(p)}<p class="err" role="alert"></p><button class="btn full">Guardar horarios</button></form>`); hoursForm($('form', dlg), p, () => { close(); reload(); }); };
  $('#bk').onclick = () => blockForm('p:' + p.id, 'a ' + p.name);
  if ($('#rs')) $('#rs').onclick = guard(async () => { const r = await api(`/api/panel/pros/${p.id}/reset`, {}); reload(); passCard(p.name, r); });
  $('#ac').onclick = guard(async e => { const b = e.currentTarget; if (p.active && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Sí, desactivar y cerrar su acceso'; return; } const r = await api(`/api/panel/pros/${p.id}/active`, { active: !p.active }); close(); reload(r.pending ? `Desactivada. Le quedan ${r.pending} turnos para reasignar` : 'Listo'); });
}
function passCard(name, r) {
  open('Cuenta de ' + h(name), `<p style="margin:10px 0">Pasale estos datos. La contraseña es temporal y no se vuelve a mostrar: cuando entre, va a elegir la suya.</p><dl><dt>Correo</dt><dd>${h(r.email)}</dd></dl><div class="pass" id="pw">${h(r.tempPassword)}</div><div class="acts"><button class="btn" id="cp">Copiar datos</button><button class="btn alt" id="k">Listo</button></div>`);
  $('#k').onclick = close; $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(`Correo: ${r.email}\nContraseña temporal: ${r.tempPassword}`); toast('Copiado'); } catch { getSelection().selectAllChildren($('#pw')); toast('Mantené apretada la contraseña para copiarla'); } };
}
V.servicios = async () => { $('#v').innerHTML = `<div class="nav"><h2>Servicios</h2></div><button class="btn" id="add">Agregar servicio</button>${S.base.services.map(s => `<button class="item ${s.active ? '' : 'dim'}" data-s="${h(s.id)}"><div><b>${h(s.name)}</b><small>${s.duration} min y ${s.buffer} de preparación${s.staff === 2 ? ', dos terapeutas' : s.staff ? '' : ', sin terapeuta'}<br>${s.rooms.map(r => h(S.base.rooms.find(x => x.id === r)?.name)).join(', ') || 'Sin box asignado'}</small></div><span class="st">${s.active ? money(s.price) : 'Oculto'}</span></button>`).join('')}`; $('#add').onclick = () => svcForm(); $$('[data-s]').forEach(b => b.onclick = () => svcForm(S.base.services.find(s => s.id === b.dataset.s))); };
function svcForm(s) {
  open(s ? h(s.name) : 'Agregar servicio', `<form><label for="n">Nombre</label><input id="n" name="name" maxlength="80" value="${h(s?.name)}" required><label for="ca">Categoría</label><input id="ca" name="category" maxlength="40" list="cl" value="${h(s?.category)}" required><datalist id="cl">${[...new Set(S.base.services.map(x => x.category))].map(c => `<option value="${h(c)}">`).join('')}</datalist><label for="de">Descripción</label><textarea id="de" name="descr" rows="2" maxlength="240">${h(s?.descr)}</textarea><div class="two"><div><label for="du">Duración (min)</label><input id="du" name="duration" type="number" min="10" max="480" step="5" value="${s?.duration ?? 60}" required></div><div><label for="bu">Preparación (min)</label><input id="bu" name="buffer" type="number" min="0" max="120" step="5" value="${s?.buffer ?? 15}" required></div><div><label for="pr">Precio <small>(0: a consultar)</small></label><input id="pr" name="price" type="number" min="0" step="1" value="${s?.price ?? ''}" required></div><div><label for="st">Terapeutas</label><select id="st" name="staff"><option value="1">Una</option><option value="0" ${s?.staff === 0 ? 'selected' : ''}>Ninguna</option><option value="2" ${s?.staff === 2 ? 'selected' : ''}>Dos a la vez</option></select></div></div><label for="wa">Precio anterior <small>(opcional, se muestra tachado)</small></label><input id="wa" name="was" type="number" min="0" step="1" value="${s?.was || ''}"><label for="pm">Texto de promo <small>(opcional, aparece primero)</small></label><input id="pm" name="promo" maxlength="60" value="${h(s?.promo)}"><div class="two"><div><label for="pe">Personas</label><select id="pe" name="people"><option value="1">Una</option><option value="2" ${s?.people === 2 ? 'selected' : ''}>Dos</option></select></div><div><label for="xp">Precio sumado</label><input id="xp" name="extra_price" type="number" min="0" value="${s?.extra_price || ''}"></div></div><label for="xt">Se le puede sumar</label><select id="xt" name="extra"><option value="">Nada</option>${S.base.services.filter(x => !x.staff && x.id !== s?.id).map(x => `<option value="${h(x.id)}" ${s?.extra === x.id ? 'selected' : ''}>${h(x.name)}</option>`).join('')}</select><label>Box donde se puede hacer</label>${checks(S.base.rooms, s?.rooms || [], 'r')}<label class="check" style="margin-top:12px"><input type="checkbox" id="on" ${!s || s.active ? 'checked' : ''}>Mostrar para reservar</label><p class="err" role="alert"></p><button class="btn full" type="submit">Guardar</button></form>`);
  form($('form', dlg), async v => { await api('/api/panel/services', { ...v, id: s?.id, duration: +v.duration, buffer: +v.buffer, price: +v.price, was: +v.was || 0, staff: +v.staff, people: +v.people, extra_price: +v.extra_price || 0, rooms: checked('r'), active: $('#on').checked }); close(); reload(s ? 'Servicio guardado' : 'Servicio creado. Asignalo a una profesional en Equipo'); });
}
V.box = async () => { $('#v').innerHTML = `<div class="nav"><h2>Box</h2></div><button class="btn" id="add">Agregar box</button>${S.base.rooms.map(r => `<button class="item ${r.active ? '' : 'dim'}" data-r="${h(r.id)}"><div><b>${h(r.name)}</b><small>${h(r.note)}<br>${S.base.services.filter(s => s.rooms.includes(r.id)).map(s => h(s.name)).join(', ') || 'Todavía sin servicios'}</small></div><span class="st">${r.active ? '' : 'Fuera de uso'}</span></button>`).join('')}`; $('#add').onclick = () => roomForm(); $$('[data-r]').forEach(b => b.onclick = () => roomForm(S.base.rooms.find(r => r.id === b.dataset.r))); };
function roomForm(r) {
  open(r ? h(r.name) : 'Agregar box', `<form><label for="n">Nombre</label><input id="n" name="name" maxlength="40" value="${h(r?.name)}" required><label for="no">Qué tiene</label><input id="no" name="note" maxlength="100" value="${h(r?.note)}"><label class="check" style="margin-top:12px"><input type="checkbox" id="on" ${!r || r.active ? 'checked' : ''}>En uso</label><p class="muted">Los servicios que se hacen acá se eligen en cada servicio.</p><p class="err" role="alert"></p><button class="btn full" type="submit">Guardar</button></form>${r ? '<div class="acts"><button class="btn alt" id="bk">Bloquear un horario</button></div>' : ''}`);
  form($('form', dlg), async v => { await api('/api/panel/rooms', { ...v, id: r?.id, active: $('#on').checked }); close(); reload('Box guardado'); }); if (r) $('#bk').onclick = () => blockForm('r:' + r.id, r.name);
}
V.ajustes = async () => {
  const c = S.base.settings; let closed = [...c.closed];
  $('#v').innerHTML = `<form class="box" style="max-width:560px"><h2>Datos del spa</h2><label for="n">Nombre</label><input id="n" name="name" maxlength="60" value="${h(c.name)}" required><label for="a">Dirección</label><input id="a" name="address" maxlength="120" value="${h(c.address)}"><label for="t">Teléfono</label><input id="t" name="phone" type="tel" maxlength="25" value="${h(c.phone)}"><label for="fe">Días cerrados</label><div id="cl"></div><div style="display:flex;gap:8px"><input id="fe" type="date" min="${S.info.today}"><button class="btn alt sm" type="button" id="ad">Agregar</button></div><p class="err" role="alert"></p><button class="btn full" type="submit">Guardar</button></form><button class="btn alt" id="cp">Cambiar contraseña</button> ${S.info.demo ? '<button class="btn warn" id="rs">Reiniciar demo</button>' : ''}`;
  const paint = () => { $('#cl').innerHTML = closed.filter(d => d >= S.info.today).map(d => `<div style="display:flex;justify-content:space-between;align-items:center">${long(d)}<button type="button" class="link" data-q="${d}">Quitar</button></div>`).join(''); $$('[data-q]').forEach(b => b.onclick = () => { closed = closed.filter(x => x !== b.dataset.q); paint(); }); }; paint();
  $('#ad').onclick = () => { const d = $('#fe').value; if (d && !closed.includes(d)) { closed.push(d); closed.sort(); paint(); } };
  form($('form'), async v => { await api('/api/panel/settings', { ...v, closed }); reload('Datos guardados'); }); $('#cp').onclick = () => newPass(false);
  if ($('#rs')) $('#rs').onclick = guard(async e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Sí, volver a los datos de ejemplo'; return; } await api('/api/panel/reset-demo', {}); S.me = null; S.seen = ''; S.info = await api('/api/info'); toast('Demo reiniciada'); login(); });
};

async function route() { close(); const [, a, b] = (here ?? location.hash).split('/'); document.title = 'Turnos en ' + S.info.biz.name; if (a === 'reservar') home(decodeURIComponent(b || '')); else if (a === 'turno') ticket(b); else if (a === 'panel') { scrollTo(0, 0); if (S.seen) S.d = S.seen; panel(); } else { scrollTo(0, 0); home(); } }
window.__start = async () => { try { S.info = await api('/api/info'); S.me = (await api('/api/me')).me; addEventListener('hashchange', route); route(); } catch (e) { app.innerHTML = `<main class="wrap"><p class="box">${h(e.message)}</p></main>`; } };
if (!window.__WAIT) window.__start();
})();

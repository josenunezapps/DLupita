// Club Ámbar: tarjeta de sellos integrada en la página de turnos y en el panel (motor de Zenix Club).
// Página: tarjeta con el link ?club=<token>, invitación ?ref=<token>, botón flotante "⭐ Club X/8" y casilla
// "Usar mi premio del club" al reservar. Panel: insignias en cada turno, línea del club en el WhatsApp de
// confirmación y pestaña "Club" (resumen, listas, acciones y ajustes).
// Usa window.SGS (sg-store.js). Con el club apagado no muestra nada y la app funciona igual que antes.
(function ambarClub() {
  'use strict';
  var ADMIN = /\/admin(\/|$)/.test(location.pathname);
  var SITE = location.origin + '/';
  var TK = 'ambar-club', RK = 'ambar-ref', DAY = 864e5;
  var ls = {
    get: function (k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set: function (k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  };
  var cfg = function () { var c = (window.SGS && SGS.club) || {}; return Object.assign({ enabled: true, goal: 8, reward: 'Una mascarilla hidratante de regalo', minOrder: 0, refBonus: 1 }, c); };
  var on = function () { return !!(window.SGS && SGS.club && SGS.club.enabled !== false); };
  var e = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(v || 0); };
  var first = function (n) { return String(n || '').trim().split(' ')[0]; };
  var plural = function (n, a, b) { return n === 1 ? a : b; };

  // ---------- estilos ----------
  var st = document.createElement('style');
  st.textContent =
    '.club-chip{position:fixed;left:14px;bottom:16px;z-index:60;display:flex;align-items:center;gap:8px;padding:10px 16px 10px 12px;border-radius:30px;border:1px solid #b88a5888;background:linear-gradient(135deg,#2a2117,#110f0d);color:#f4e6d2;font:700 13px "DM Sans",Arial,sans-serif;box-shadow:0 10px 28px #000b;cursor:pointer}' +
    '.club-chip b{color:#e7bb8b}.club-chip.ready{border-color:#e7bb8b;animation:clubGlow 2s ease-in-out infinite}' +
    '@keyframes clubGlow{50%{box-shadow:0 0 0 6px #e7bb8b22,0 10px 28px #000b}}' +
    '@media(max-width:740px){.club-chip{bottom:86px;left:10px}}' +
    '.club-card{position:relative;overflow:hidden;border-radius:14px;padding:20px;margin:6px 0 14px;background:radial-gradient(120% 90% at 100% 0%,#b88a5840,transparent 60%),linear-gradient(150deg,#2a2016,#0e0d0c);border:1px solid #b88a5855}' +
    '.club-card .ck{font-size:10.5px;letter-spacing:.2em;color:#e7bb8b;font-weight:700}.club-card h3{margin:6px 0 14px;font-family:"Playfair Display",Georgia,serif;font-size:24px;font-weight:600;color:#f4f1ec}' +
    '.club-stamps{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:8px}' +
    '.club-stamps i{aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:18px;border:2px dashed #ffffff2a;color:#ffffff40}' +
    '.club-stamps i.on{border:2px solid #e7bb8b;background:radial-gradient(#e7bb8b40,#e7bb8b12);color:#e7bb8b}.club-stamps i.gift{border-style:solid;border-color:#b88a58}' +
    '.club-prog{margin-top:14px;font-size:14px;color:#e6ddd2;line-height:1.5}.club-prog b{color:#e7bb8b;font-size:18px}' +
    '.club-box{border:1px solid #b88a5866;background:#b88a5814;border-radius:10px;padding:12px 14px;margin:14px 0;font-size:13.5px;line-height:1.5;color:#e6ddd2;text-align:left}' +
    '.club-box b{color:#e7bb8b}.club-box label{display:flex;gap:10px;align-items:flex-start;font-weight:700;cursor:pointer;color:#f4f1ec}.club-box input{width:20px;height:20px;accent-color:#b88a58;margin-top:1px;flex:none}' +
    '.club-box small{display:block;color:#b9b1a7;font-weight:400;margin-top:2px}.club-box .button{margin-top:10px;width:100%}' +
    '.club-mini{font-size:12.5px;color:#b9b1a7;margin:8px 0 0;line-height:1.5}' +
    // panel
    '.club-tag{display:inline-block;margin:6px 6px 0 0;padding:3px 9px;border-radius:20px;font-size:10.5px;font-weight:700;background:#b88a581f;color:#e7bb8b;border:1px solid #b88a5855;white-space:nowrap}' +
    '.club-tag.gift{background:#b4473a26;color:#f3b0a6;border-color:#b4473a77}' +
    '.cl-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:0 23px 22px}.cl-kpis div{background:#1d1a17;border:1px solid #302a24;border-radius:10px;padding:14px}' +
    '.cl-kpis b{display:block;font-size:26px;color:#e7bb8b;font-family:"Playfair Display",Georgia,serif}.cl-kpis span{font-size:11.5px;color:#b5ada3}' +
    '.cl-seg{display:flex;gap:8px;flex-wrap:wrap;padding:0 23px}.cl-seg button{border:1px solid #4a3e32;background:#1d1a17;color:#e6d7c7;border-radius:30px;padding:8px 14px;font-size:12px;cursor:pointer}.cl-seg button.sel{background:#b88a58;color:#17110b;border-color:#b88a58;font-weight:700}' +
    '.cl-body{padding:14px 23px 22px}.cl-search{width:100%;min-height:44px;border-radius:6px;border:1px solid #45403a;background:#0f0f0f;color:#f4f1ec;padding:0 12px;font-size:14px;box-sizing:border-box}' +
    '.cl-row{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center;padding:13px 0;border-bottom:1px solid #ffffff12}' +
    '.cl-row b{color:#f4f1ec}.cl-row small{display:block;color:#a9a097;font-size:12px;margin-top:3px}.cl-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.cl-acts a{text-decoration:none}' +
    '.cl-dots{display:flex;gap:4px;margin-top:7px;flex-wrap:wrap;align-items:center}.cl-dots i{width:11px;height:11px;border-radius:50%;background:#ffffff1c}.cl-dots i.on{background:#e7bb8b}.cl-dots small{margin:0 0 0 4px!important}' +
    '.cl-msg{min-height:18px;font-size:12.5px;color:#f3a29b;margin-top:10px}.cl-msg.okm{color:#a9d6b7}' +
    '.cl-add{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-top:10px}.cl-add input{min-height:42px;border-radius:6px;border:1px solid #45403a;background:#0f0f0f;color:#f4f1ec;padding:0 10px}' +
    '.cl-form{display:grid;grid-template-columns:1fr 1fr;gap:4px 18px;padding:0 23px 24px}.cl-form .wide{grid-column:1/-1}' +
    '@media(max-width:700px){.cl-kpis{grid-template-columns:repeat(2,1fr)}.cl-form{grid-template-columns:1fr}.cl-add{grid-template-columns:1fr}.cl-row{grid-template-columns:1fr}.cl-acts{justify-content:flex-start}}';
  document.head.appendChild(st);

  function getJSON(path, method, body) {
    return fetch('/api/' + path, { method: method || 'GET', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var x = new Error(d.error || 'No se pudo completar'); x.status = r.status; throw x; } return d; }); });
  }

  if (ADMIN) panel(); else page();

  // =====================================================================
  // PÁGINA DE RESERVAS
  // =====================================================================
  function page() {
    var card = null, useReward = false, openOnLoad = false;

    // links: ?club=<token> abre la tarjeta, ?ref=<token> viene invitado por un amigo
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('club')) { ls.set(TK, q.get('club')); openOnLoad = true; }
      if (q.get('ref') && q.get('ref') !== ls.get(TK)) ls.set(RK, q.get('ref'));
      if (q.has('club') || q.has('ref')) { q.delete('club'); q.delete('ref'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
    } catch (x) {}

    function loadCard() {
      var t = ls.get(TK);
      if (!t || !on()) { card = null; return Promise.resolve(null); }
      return getJSON('club/card/' + encodeURIComponent(t)).then(function (d) { card = d.card; return card; }, function (x) { if (x.status === 404) { ls.set(TK, ''); card = null; } return card; });
    }
    var stampsHtml = function (c) {
      var h = '';
      for (var i = 0; i < c.goal; i++) { var last = i === c.goal - 1, done = i < Math.min(c.stamps, c.goal); h += '<i class="' + (done ? 'on ' : '') + (last ? 'gift' : '') + '">' + (last ? '🎁' : done ? '✦' : '') + '</i>'; }
      return h;
    };
    function chip() {
      var el = document.getElementById('club-chip');
      if (!card || !on()) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement('button'); el.type = 'button'; el.id = 'club-chip'; el.className = 'club-chip'; el.addEventListener('click', openCard); document.body.appendChild(el); }
      el.classList.toggle('ready', !!card.ready);
      el.setAttribute('aria-label', 'Abrir mi tarjeta del club');
      el.innerHTML = card.ready ? '🎁 <span><b>¡Premio listo!</b> Usalo en tu turno</span>' : '⭐ <span>Club <b>' + card.stamps + '/' + card.goal + '</b></span>';
    }
    function overlay(html) {
      var o = document.getElementById('club-overlay');
      if (!o) {
        o = document.createElement('div'); o.className = 'overlay'; o.id = 'club-overlay'; o.setAttribute('role', 'presentation');
        o.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="club-title"><button class="close" type="button" aria-label="Cerrar" data-close><svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><use href="#i-close"></use></svg></button><div id="club-content"></div></div>';
        document.body.appendChild(o);
      }
      document.querySelectorAll('.overlay.open').forEach(function (x) { x.classList.remove('open'); });
      document.getElementById('club-content').innerHTML = html;
      o.classList.add('open'); document.body.style.overflow = 'hidden';
      return o;
    }
    function close() { var o = document.getElementById('club-overlay'); if (o) o.classList.remove('open'); document.body.style.overflow = ''; }
    window.clubOpenCard = openCard;
    function openCard() {
      loadCard().then(function () {
        chip();
        if (!card) return;
        var c = card, left = Math.max(0, c.goal - c.stamps);
        overlay('<p class="eyebrow">CLUB ÁMBAR</p><div class="club-card"><div class="ck">TU TARJETA DE SELLOS</div><h3 id="club-title">Hola, ' + e(first(c.name)) + '</h3><div class="club-stamps">' + stampsHtml(c) + '</div>' +
          '<div class="club-prog">' + (c.ready ? '🎁 <b>¡Completaste la tarjeta!</b><br>Tu premio: ' + e(c.reward) + '. Marcalo al reservar tu próximo turno.'
            : '<b>' + c.stamps + '</b> de ' + c.goal + ' sellos · ' + plural(left, 'te falta 1', 'te faltan ' + left) + ' para: ' + e(c.reward)) + '</div></div>' +
          '<p class="club-mini">Sumás 1 sello por cada turno que pagás en el salón' + (c.minOrder ? ' desde ' + money(c.minOrder) : '') + '. Visitas: ' + c.visits + ' · premios: ' + c.redeemed + '</p>' +
          (c.refBonus ? '<div class="club-box">🤝 <b>Invitá a un amigo:</b> cuando pague su primer turno, ganan <b>+' + c.refBonus + '</b> ' + plural(c.refBonus, 'sello', 'sellos') + ' los dos.<button type="button" class="button secondary" id="club-invite">INVITÁ A UN AMIGO</button></div>' : '') +
          (c.review ? '<a class="button secondary" style="width:100%;margin-bottom:10px" href="' + e(c.review) + '" target="_blank" rel="noopener">⭐ DEJANOS TU RESEÑA EN GOOGLE</a>' : '') +
          '<button type="button" class="button" style="width:100%" id="club-book">' + (c.ready ? 'RESERVAR Y USAR MI PREMIO' : 'RESERVAR UN TURNO') + '</button>');
        var inv = document.getElementById('club-invite');
        if (inv) inv.addEventListener('click', function () {
          var url = SITE + '?ref=' + c.token, text = 'Te paso Estudio Ámbar para reservar tu turno ✨ Si reservás con mi link, cuando te atiendan ganamos un sello los dos en el club:';
          if (navigator.share) navigator.share({ title: 'Estudio Ámbar', text: text, url: url }).catch(function () {});
          else window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
        });
        document.getElementById('club-book').addEventListener('click', function () { close(); var r = document.getElementById('reservas'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      });
    }

    // ---------- reserva: casilla del premio, datos que viajan con el turno y aviso final ----------
    window.clubBookingBox = function () {
      useReward = false;
      if (!on()) return;
      var form = document.getElementById('booking-form'), acts = form && form.querySelector('.modal-actions');
      if (!acts) return;
      var c = cfg(), box = document.createElement('div'); box.className = 'club-box'; box.id = 'club-ck';
      if (card && card.ready) box.innerHTML = '<label><input type="checkbox" id="club-use"> <span>🎁 Usar mi premio del club<small>' + e(card.reward) + ' · sin cargo en este turno. Reservá con el mismo teléfono de tu tarjeta.</small></span></label>';
      else box.innerHTML = '⭐ <b>Club Ámbar:</b> ' + (card ? 'con este turno sumás 1 sello (vas ' + card.stamps + '/' + card.goal + ')' : 'con este turno empezás tu tarjeta de sellos') + (c.minOrder ? ' si el servicio es desde ' + money(c.minOrder) : '') + '. Con ' + c.goal + ' te llevás: ' + e(c.reward) + '.';
      acts.parentNode.insertBefore(box, acts);
      var cb = document.getElementById('club-use');
      if (cb) cb.addEventListener('change', function () { useReward = cb.checked; });
    };
    window.clubExtra = function () {
      if (!on()) return {};
      var x = {};
      if (ls.get(TK)) x.clubToken = ls.get(TK);
      if (useReward) x.useReward = true;
      if (ls.get(RK)) x.ref = ls.get(RK);
      return x;
    };
    window.clubAfterBooking = function (c, booking) {
      useReward = false;
      if (!c) return;
      if (c.token) ls.set(TK, c.token);
      if (c.isNew) ls.set(RK, '');
      var content = document.getElementById('modal-content'); if (!content) return;
      var box = document.createElement('div'); box.className = 'club-box';
      box.innerHTML = c.rewardUsed ? '🎁 <b>¡Usás tu premio del club!</b> ' + e(c.reward) + ' va sin cargo en este turno.'
        : '⭐ <b>Club Ámbar:</b> cuando pagues tu turno en el salón se suma tu sello' + (c.minOrder ? ' (servicios desde ' + money(c.minOrder) + ')' : '') + '.' + (c.stamps != null ? ' Vas a quedar en ' + Math.min(c.stamps + 1, c.goal) + '/' + c.goal + '.' : '') + ' Con ' + c.goal + ' sellos te llevás: ' + e(c.reward) + '.';
      var p = content.querySelector('p:not(.eyebrow)'); if (p) p.after(box); else content.appendChild(box);
      loadCard().then(function () {
        chip();
        if (card) { var b = document.createElement('button'); b.type = 'button'; b.className = 'button secondary'; b.textContent = 'VER MI TARJETA DEL CLUB'; b.addEventListener('click', openCard); box.appendChild(b); }
      });
    };

    // arranque: la agenda ya cargó (sg-store.js) con los ajustes del club
    loadCard().then(function () { chip(); if (openOnLoad && card) openCard(); });
  }

  // =====================================================================
  // PANEL
  // =====================================================================
  function panel() {
    var cdata = null, cfilter = '', cview = 'todos';
    var waNum = function (p) { p = String(p || '').replace(/\D/g, '').replace(/^0/, ''); return p.startsWith('54') ? p : p.length === 10 ? '549' + p : p; };
    var cardLink = function (t) { return SITE + '?club=' + t; };

    // ---------- en cada turno ----------
    window.clubBookingBadge = function (b) {
      if (!b.club || !on()) return '';
      var c = cfg(), ready = b.club.stamps >= c.goal;
      return '<div>' + (b.reward ? '<span class="club-tag gift">🎁 Usa su premio' + (b.rewardName ? ': ' + e(b.rewardName) : '') + '</span>' : '') +
        '<span class="club-tag">⭐ Club: ' + b.club.stamps + '/' + c.goal + (ready ? ' · ¡tiene premio!' : '') + '</span></div>';
    };
    // aviso en el cuadro de cobro: si este cobro suma sello y cómo queda la tarjeta
    window.clubPayNote = function (b, amount) {
      if (!b.club || !on()) return '';
      var c = cfg();
      if (b.status === 'attended') return '⭐ Este turno ya sumó su sello. La clienta tiene ' + b.club.stamps + '/' + c.goal + '.';
      if (amount < c.minOrder) return '⭐ No suma sello: el club pide cobros desde ' + money(c.minOrder) + '.';
      var next = b.club.stamps + 1;
      return '⭐ Suma 1 sello en el club: queda en ' + Math.min(next, c.goal) + '/' + c.goal + (next >= c.goal ? '. ¡Completa la tarjeta y gana ' + c.reward + '!' : '.');
    };
    window.clubConfirmLine = function (b) {
      if (!b.club || !on()) return '';
      var c = cfg(), link = cardLink(b.club.token);
      if (b.reward) return '\n\n🎁 Usás tu premio del club: ' + (b.rewardName || c.reward) + ', sin cargo.\nTu tarjeta: ' + link;
      if (b.status === 'attended') return '\n\n⭐ Tenés ' + b.club.stamps + '/' + c.goal + ' sellos en el Club Ámbar.\nTu tarjeta: ' + link;
      var next = Math.min(b.club.stamps + 1, c.goal);
      return '\n\n⭐ Con esto sumás un sello, vas a quedar en ' + next + '/' + c.goal + '.' + (next >= c.goal ? ' ¡Y completás la tarjeta: ' + c.reward + '!' : '') + '\nTu tarjeta del club: ' + link;
    };

    // ---------- pestaña Club ----------
    document.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-tab="club"]')) { load(); return; }
      var v = ev.target.closest('[data-cview]'); if (v) { cview = v.dataset.cview; paint(); return; }
      var a = ev.target.closest('[data-cact]');
      if (a) {
        var act = a.dataset.cact, cid = a.dataset.cid;
        if (act === 'redeem') { window.sgConfirm({ title: '¿Entregar el premio?', text: 'Se descuentan ' + cfg().goal + ' sellos de la tarjeta. Podés deshacerlo durante 10 minutos.', ok: 'SÍ, CANJEAR', cancel: 'NO' }).then(function (ok) { if (ok) action(act, cid); }); return; }
        a.disabled = true; action(act, cid);
      }
    });
    function load() {
      var box = document.getElementById('club-panel'); if (!box) return;
      if (!cdata) box.innerHTML = '<div class="surface"><div class="empty"><strong>Cargando el club…</strong></div></div>';
      getJSON('admin/club').then(function (d) { cdata = d; SGS.club = d.club; paint(); }, function (x) { box.innerHTML = '<div class="surface"><div class="empty"><strong>' + e(x.message) + '</strong></div></div>'; });
    }
    var isLost = function (x, now) { return x.visits >= 2 && now - x.last > 45 * DAY && now - x.last < 240 * DAY; };
    function paint() {
      var box = document.getElementById('club-panel'); if (!box || !cdata) return;
      var c = Object.assign({}, cfg(), cdata.club), cs = cdata.customers, now = Date.now();
      var m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
      var monthStamps = cdata.events.filter(function (x) { return x.type === 'stamp' && x.ts >= +m0; }).length;
      var monthGifts = cdata.events.filter(function (x) { return x.type === 'redeem' && x.ts >= +m0; }).length;
      var back = cs.filter(function (x) { return x.visits >= 2; }).length;
      var list = cs.filter(function (x) { return (x.name + ' ' + x.phone).toLowerCase().indexOf(cfilter.toLowerCase()) >= 0; });
      if (cview === 'premio') list = list.filter(function (x) { return x.stamps >= c.goal; });
      if (cview === 'recuperar') list = list.filter(function (x) { return isLost(x, now); }).sort(function (a, b) { return b.visits - a.visits; });
      var svcs = (window.ambarAdmin ? ambarAdmin.services() : []).filter(function (s) { return s.active !== false; });
      var ri = c.rewardItem ? c.rewardItem.id : '';
      box.innerHTML =
        '<div class="surface"><div class="surface-title"><div><h2>Club de clientes</h2><p>Cada turno que marcás como <b>💲 Cobrado</b> suma un sello en la tarjeta de la clienta. Con ' + c.goal + ' sellos gana: <b>' + e(c.reward) + '</b>, que usa al reservar. El link de su tarjeta va en el WhatsApp de confirmación.</p></div><span class="chip ' + (c.enabled ? 'confirmed' : 'cancelled') + '">' + (c.enabled ? 'Activo' : 'Apagado') + '</span></div>' +
        '<div class="cl-kpis"><div><b>' + cs.length + '</b><span>clientes en el club</span></div><div><b>' + (cs.length ? Math.round(back / cs.length * 100) : 0) + '%</b><span>volvieron (' + back + ')</span></div><div><b>' + monthStamps + '</b><span>sellos este mes</span></div><div><b>' + monthGifts + '</b><span>premios este mes</span></div></div></div>' +
        '<div class="surface"><div class="surface-title"><div><h2>Clientes</h2><p>Se suman solos con su primera reserva.</p></div></div>' +
        '<div class="cl-seg">' + [['todos', 'Todos'], ['premio', '🎁 Con premio'], ['recuperar', '💤 Para recuperar']].map(function (k) { return '<button type="button" class="' + (cview === k[0] ? 'sel' : '') + '" data-cview="' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>' +
        '<div class="cl-body"><input class="cl-search" id="club-q" placeholder="Buscar por nombre o teléfono" value="' + e(cfilter) + '">' +
        (cview === 'recuperar' ? '<p class="club-mini">Clientas que venían seguido y hace más de 45 días que no vuelven. Un mensaje a tiempo las trae de vuelta.</p>' : '') +
        '<div id="club-list">' + (list.slice(0, 200).map(function (x) { return row(x, c, isLost(x, now)); }).join('') || '<div class="empty" style="margin-top:12px"><strong>No hay clientes acá todavía</strong>Se suman solos con su primera reserva.</div>') + '</div>' +
        '<details style="margin-top:14px"><summary class="club-mini" style="cursor:pointer">+ Cargar un cliente a mano (vino sin reservar por la página)</summary>' +
        '<form id="club-add" class="cl-add"><input id="club-n" placeholder="Nombre" required maxlength="80"><input id="club-p" placeholder="WhatsApp" required inputmode="tel" maxlength="30"><button class="button" type="submit">AGREGAR</button></form></details>' +
        '<div class="cl-msg" id="club-msg"></div></div></div>' +
        '<form class="surface" id="club-set"><div class="surface-title"><div><h2>Ajustes del club</h2><p>Los cambios se ven al instante en la página y en las tarjetas.</p></div></div><div class="cl-form">' +
        '<label class="switchline wide"><input type="checkbox" id="club-on" ' + (c.enabled ? 'checked' : '') + '> Club de clientes activo</label>' +
        '<div class="field"><label for="club-goal">Sellos para el premio</label><input id="club-goal" type="number" min="3" max="20" value="' + c.goal + '"></div>' +
        '<div class="field"><label for="club-reward">Premio (lo que ve la clienta)</label><input id="club-reward" maxlength="90" value="' + e(c.reward) + '"></div>' +
        '<div class="field"><label for="club-item">Servicio sin cargo al usar el premio</label><select id="club-item"><option value="">— Ninguno (solo el texto del premio) —</option>' + svcs.map(function (s) { return '<option value="' + e(s.id) + '" ' + (ri === s.id ? 'selected' : '') + '>' + e(s.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="club-min">Monto mínimo cobrado para sumar sello (0 = todos)</label><input id="club-min" type="number" min="0" step="1000" value="' + c.minOrder + '"></div>' +
        '<div class="field"><label for="club-ref">Sellos por recomendar a una amiga (para las dos; 0 = sin referidos)</label><input id="club-ref" type="number" min="0" max="5" value="' + c.refBonus + '"></div>' +
        '<div class="field"><label for="club-rev">Link para dejar reseña en Google (opcional)</label><input id="club-rev" placeholder="https://g.page/r/..." value="' + e(c.reviewUrl || '') + '"></div>' +
        '<div class="field"><label for="club-revn">Pedir la reseña desde la visita n.º</label><input id="club-revn" type="number" min="1" max="50" value="' + c.reviewAfter + '"></div>' +
        '<div class="wide"><button class="button" type="submit">GUARDAR AJUSTES DEL CLUB</button><div class="cl-msg" id="club-smsg"></div></div></div></form>';
      var q = document.getElementById('club-q');
      q.addEventListener('input', function () { cfilter = q.value; var pos = q.selectionStart; paint(); var n = document.getElementById('club-q'); n.focus(); n.setSelectionRange(pos, pos); });
      document.getElementById('club-add').addEventListener('submit', function (ev) {
        ev.preventDefault();
        action('add', null, { name: document.getElementById('club-n').value, phone: document.getElementById('club-p').value }).then(function (r) { if (r) msg('✓ Cliente agregado.', true); });
      });
      document.getElementById('club-set').addEventListener('submit', save);
    }
    function row(x, c, lost) {
      var days = Math.floor((Date.now() - x.last) / DAY), link = cardLink(x.token), n = first(x.name);
      var text = x.stamps >= c.goal ? '¡Hola ' + n + '! 🎁 Completaste tu tarjeta del Club Ámbar: tenés ' + c.reward + '. Usalo cuando reserves tu próximo turno:\n' + link
        : lost ? '¡Hola ' + n + '! ✨ Hace rato que no te vemos por Estudio Ámbar. Vas ' + x.stamps + '/' + c.goal + ' sellos en el club, te ' + plural(c.goal - x.stamps, 'falta 1', 'faltan ' + (c.goal - x.stamps)) + ' para ' + c.reward + '. ¿Reservamos tu próximo turno?\n' + link
          : '¡Hola ' + n + '! Tu tarjeta del Club Ámbar (' + x.stamps + '/' + c.goal + ' sellos):\n' + link;
      var dots = '';
      for (var i = 0; i < c.goal; i++) dots += '<i class="' + (i < Math.min(x.stamps, c.goal) ? 'on' : '') + '"></i>';
      return '<div class="cl-row"><div><b>' + e(x.name) + '</b><small>' + e(x.phone) + ' · ' + x.visits + ' ' + plural(x.visits, 'visita', 'visitas') + ' · última ' + (days <= 0 ? 'hoy' : days === 1 ? 'ayer' : 'hace ' + days + ' días') + (x.redeemed ? ' · ' + x.redeemed + ' 🎁' : '') + '</small>' +
        '<div class="cl-dots">' + dots + (x.stamps > c.goal ? '<small>+' + (x.stamps - c.goal) + '</small>' : '') + '</div></div>' +
        '<div class="cl-acts"><button type="button" class="mini" data-cact="stamp" data-cid="' + e(x.id) + '">+1 sello</button>' +
        (x.stamps >= c.goal ? '<button type="button" class="mini ok" data-cact="redeem" data-cid="' + e(x.id) + '">Canjear 🎁</button>' : '') +
        '<a class="mini" href="https://wa.me/' + waNum(x.phone) + '?text=' + encodeURIComponent(text) + '" target="_blank" rel="noopener">WhatsApp</a></div></div>';
    }
    function msg(t, ok) { var m = document.getElementById('club-msg'); if (m) { m.className = 'cl-msg' + (ok ? ' okm' : ''); m.textContent = t; } }
    function action(act, cid, extra) {
      return getJSON('admin/club', 'POST', Object.assign({ action: act, cid: cid }, extra || {})).then(function (r) {
        var cu = r.customer;
        if (cu) { var i = cdata.customers.findIndex(function (x) { return x.id === cu.id; }); if (i >= 0) cdata.customers[i] = Object.assign({}, cdata.customers[i], cu); else cdata.customers.unshift(cu); }
        if (act === 'stamp' || act === 'redeem') cdata.events.unshift({ type: act, ts: Date.now() });
        paint();
        if (act === 'stamp' || act === 'redeem') undo(cid, act === 'stamp' ? '✓ Sello sumado.' : '🎁 Premio canjeado.');
        if (act === 'undo') getJSON('admin/club').then(function (d) { cdata = d; paint(); msg('Listo, se deshizo.', true); });
        SGS.reload(); if (window.ambarAdmin) ambarAdmin.render();
        return r;
      }, function (x) { paint(); msg(x.message); });
    }
    function undo(cid, text) {
      var m = document.getElementById('club-msg'); if (!m) return;
      m.className = 'cl-msg okm'; m.innerHTML = e(text) + ' <button type="button" class="mini" id="club-undo" style="margin-left:6px">Deshacer</button>';
      document.getElementById('club-undo').addEventListener('click', function () { action('undo', cid); });
    }
    function save(ev) {
      ev.preventDefault();
      var b = ev.target.querySelector('button[type=submit]'); b.disabled = true;
      var item = document.getElementById('club-item').value, sm = document.getElementById('club-smsg');
      var club = { enabled: document.getElementById('club-on').checked, goal: +document.getElementById('club-goal').value, reward: document.getElementById('club-reward').value.trim(), rewardItem: item ? { id: item } : null,
        minOrder: +document.getElementById('club-min').value || 0, refBonus: +document.getElementById('club-ref').value || 0, reviewUrl: document.getElementById('club-rev').value.trim(), reviewAfter: +document.getElementById('club-revn').value || 3 };
      getJSON('admin/club-settings', 'PUT', club).then(function (r) {
        cdata.club = r.club; SGS.club = r.club; paint();
        var m = document.getElementById('club-smsg'); m.className = 'cl-msg okm'; m.textContent = 'Ajustes guardados.';
        if (window.ambarAdmin) ambarAdmin.render();
      }, function (x) { sm.className = 'cl-msg'; sm.textContent = x.message; b.disabled = false; });
    }
    // el tab Club se oculta si el panel no tiene club (la API no lo devuelve)
    var tab = document.getElementById('club-tab');
    if (tab && !(window.SGS && SGS.club)) tab.hidden = true;
    // la agenda se dibujó antes de cargar este archivo: se vuelve a dibujar con los datos del club
    if (window.ambarAdmin) ambarAdmin.render();
  }
})();

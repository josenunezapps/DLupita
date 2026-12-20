/* Seguimiento del pedido para el cliente: ?pedido=<código> abre una pantalla que se actualiza sola. */
(function () {
  var timer = null, current = '';
  var STEPS = [['pendiente', 'Recibido', 'El local ya tiene tu pedido.'], ['confirmado', 'Confirmado', 'Lo están preparando.'], ['entregado', 'Entregado', '¡Que lo disfrutes!']];
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Number(n || 0).toLocaleString('es-AR'); }
  function view(o) {
    var cancelled = o.status === 'cancelado', idx = Math.max(0, STEPS.findIndex(function (s) { return s[0] === o.status; }));
    var head = cancelled ? '<h2>Pedido #' + o.id + ' cancelado</h2><p class="muted">El local canceló este pedido. Escribile por WhatsApp si tenés dudas.</p>'
      : '<h2>Pedido #' + o.id + '</h2><p class="muted" aria-live="polite">' + esc(STEPS[idx][2]) + (o.mode === 'Delivery' && o.status === 'confirmado' ? ' En camino cuando esté listo.' : '') + (o.mode === 'Retiro' && o.status === 'confirmado' ? ' Te esperamos para retirarlo.' : '') + '</p>';
    var steps = cancelled ? '' : '<ol style="list-style:none;padding:0;margin:14px 0;display:grid;gap:10px">' + STEPS.map(function (s, i) {
      var done = i <= idx;
      return '<li style="display:flex;gap:10px;align-items:center;opacity:' + (done ? 1 : .45) + '"><span style="width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:' + (done ? '#d92218' : '#444') + ';color:#fff">' + (done ? '✓' : i + 1) + '</span><b>' + s[1] + '</b></li>';
    }).join('') + '</ol>';
    var pay = o.paid ? '<p>✅ Pago acreditado' + (o.online ? ' (Mercado Pago)' : '') + '</p>' : o.online ? '<p>⏳ Esperando la acreditación del pago online…</p>' : '<p class="muted">Pagás al ' + (o.mode === 'Delivery' ? 'recibirlo' : 'retirarlo') + '.</p>';
    var items = '<ul style="padding-left:18px;line-height:1.7">' + o.items.map(function (i) { return '<li>' + i.qty + ' × ' + esc(i.name) + (i.variant && i.variant !== 'Única' && i.variant !== 'Porción' ? ' (' + esc(i.variant) + ')' : '') + (i.reward ? ' 🎁' : '') + '</li>'; }).join('') + '</ul>';
    var wa = o.phone ? '<a class="dark full btnlink" target="_blank" rel="noopener" href="https://wa.me/' + esc(o.phone) + '?text=' + encodeURIComponent('Hola! Consulto por mi pedido #' + o.id) + '">Escribir al local ↗</a>' : '';
    return head + steps + pay + items + '<p><b>Total: ' + money(o.total) + '</b></p>' + wa + '<button class="dark full" onclick="closeTrack()">Cerrar</button>';
  }
  async function load() {
    var box = document.getElementById('trackBox'); if (!box) return stop();
    try {
      var r = await fetch((typeof API !== 'undefined' ? API : '') + '/api/track/' + encodeURIComponent(current)), j = await r.json();
      if (!r.ok) { box.innerHTML = '<h2>No encontramos tu pedido</h2><p class="muted">' + esc(j.error || 'Revisá el link.') + '</p><button class="dark full" onclick="closeTrack()">Cerrar</button>'; return stop(); }
      box.innerHTML = view(j);
      if (j.status === 'entregado' || j.status === 'cancelado') stop();
    } catch (e) { /* sin conexión: reintenta */ }
  }
  function stop() { clearInterval(timer); timer = null; }
  window.closeTrack = function () { stop(); if (/[?&]pedido=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash); if (window.closeModal) closeModal(); };
  window.openTrack = function (token) {
    current = String(token || ''); stop();
    if (!window.modal) return;
    modal('<div id="trackBox"><p class="muted">Buscando tu pedido…</p></div>');
    load(); timer = setInterval(load, 15000);
  };
  var q = new URLSearchParams(location.search).get('pedido');
  if (q) setTimeout(function () { openTrack(q); }, 400);
})();

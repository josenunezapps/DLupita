// Plan Pro (Pedidos Pro): informes del panel. El plan lo define Zenix; con el plan base la pestaña muestra qué incluye el Pro.
// Usa las variables globales del panel (api, data, e, money, $) y los estilos del club (fa-box, fa-ckpis).
(function momsPro() {
  const ZENIX_WA = '5492901471353';
  const plan = () => (data && data.settings && data.settings.plan === 'pro' ? 'pro' : 'base');
  const waNum = p => { p = String(p || '').replace(/\D/g, '').replace(/^0/, ''); return p.startsWith('54') ? p : p.length === 10 ? '549' + p : p; };
  const day = t => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
  const st = document.createElement('style');
  st.textContent = `
  .fa-pro{display:inline-block;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:800;background:linear-gradient(135deg,#ffc35a,#ff7a2b);color:#1a0d00;letter-spacing:.04em}
  .pro-big{font-size:34px;font-weight:900;line-height:1.1;margin:6px 0 2px}.pro-big small{font-size:16px;font-weight:700;opacity:.7}
  .pro-bar{height:10px;border-radius:8px;background:#ffffff14;overflow:hidden;margin:10px 0 4px}.pro-bar i{display:block;height:100%;background:linear-gradient(90deg,#ffc35a,#ff7a2b)}
  .pro-row{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:10px 0;border-top:1px solid #ffffff14;align-items:center}
  .pro-row b{font-size:15px}.pro-row span{font-size:12px;opacity:.7}.pro-row .r{text-align:right;font-weight:800}
  .pro-row a{grid-column:1/-1;justify-self:start;margin-top:4px;font-size:13px;font-weight:800;color:#25d366;text-decoration:none}
  .pro-cmp{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}.pro-cmp div{border:1px solid #ffffff1f;border-radius:14px;padding:12px}.pro-cmp div.pro{border-color:#ffc35a88;background:#ffc35a10}
  .pro-cmp h4{margin:0 0 8px;font-size:14px}.pro-cmp ul{margin:0;padding-left:16px;font-size:13px;line-height:1.5}`;
  document.head.appendChild(st);

  const money0 = n => (typeof money === 'function' ? money(n) : '$' + Math.round(n).toLocaleString('es-AR'));

  function locked(box) {
    const msg = encodeURIComponent('Hola Zenix! Quiero pasar mi tienda al plan Pedidos Pro.');
    box.innerHTML = `
    <div class="fa-box"><div class="fa-row"><h3>📊 Informe</h3><span class="fa-pro">PRO</span></div>
      <p class="fa-hint">Tu plan actual es <b>Pedidos</b>. El plan <b>Pedidos Pro</b> suma informes para saber cómo le va a tu negocio, empezando por cuántos clientes vuelven a comprar.</p>
      <div class="pro-cmp">
        <div><h4>Pedidos</h4><ul><li>Tienda online</li><li>Panel de pedidos</li><li>Club de clientes</li><li>Referidos</li></ul></div>
        <div class="pro"><h4>Pedidos Pro <span class="fa-pro">PRO</span></h4><ul><li>Todo lo de Pedidos</li><li><b>Clientes que vuelven</b> (últimos 30 días)</li><li>Cuánto gasta cada cliente fiel</li></ul></div>
      </div>
      <a class="red full" style="display:block;text-align:center;text-decoration:none" target="_blank" rel="noopener" href="https://api.whatsapp.com/send?phone=${ZENIX_WA}&text=${msg}">Quiero el plan Pro</a>
    </div>`;
  }

  window.proPanel = async () => {
    const box = document.getElementById('fa-pro'); if (!box) return;
    if (plan() !== 'pro') return locked(box);
    box.innerHTML = '<p class="fa-hint">Calculando informe…</p>';
    let r;
    try { r = await api('admin/report/returning'); } catch (x) { box.innerHTML = `<p class="fa-error">${e(x.message)}</p>`; return; }
    const empty = !r.customers;
    box.innerHTML = `
    <div class="fa-box"><div class="fa-row"><h3>📊 ¿Cuántos clientes vuelven?</h3><span class="fa-pro">PRO</span></div>
      <p class="fa-hint">Últimos ${r.days} días (desde el ${day(r.since)}). Cuenta solo pedidos cobrados: no entran los cancelados ni los que todavía no marcaste como cobrados. Un cliente es la misma persona por su teléfono.</p>
      ${empty ? '<p class="fa-hint"><b>Todavía no hay pedidos cobrados en este período.</b> Cuando marques pedidos con «💵 Cobrado», el informe se arma solo.</p>' : `
      <div class="pro-big">${r.returning} <small>de ${r.customers} clientes volvieron a comprar</small></div>
      <div class="pro-bar"><i style="width:${Math.min(100, r.pct)}%"></i></div>
      <p class="fa-hint"><b>${String(r.pct).replace('.', ',')}%</b> de tus clientes hizo 2 o más pedidos cobrados.</p>
      <div class="fa-ckpis"><div><b>${money0(r.spentReturning)}</b><span>gastaron los que vuelven</span></div><div><b>${String(r.revenueShare).replace('.', ',')}%</b><span>de lo cobrado en total</span></div><div><b>${money0(r.avgReturning)}</b><span>por cliente fiel</span></div></div>`}
    </div>
    ${r.top.length ? `<div class="fa-box"><h3>Tus clientes fieles</h3>${r.top.map(c => `
      <div class="pro-row"><div><b>${e(c.name)}</b><br><span>${c.orders} pedidos · último cobro ${day(c.last)}</span></div><div class="r">${money0(c.spent)}</div>
        <a target="_blank" rel="noopener" href="https://api.whatsapp.com/send?phone=${waNum(c.phone)}&text=${encodeURIComponent('Hola ' + c.name + '! Gracias por elegirnos siempre 🍔 Te mandamos un saludo de parte de Mom’s Burger.')}">💬 Escribirle por WhatsApp</a></div>`).join('')}</div>` : ''}`;
  };
})();

// ---- Avisos al celular, agotado, informe de ventas y cobro online (Mercado Pago) ----
(function momsExtras() {
  const isPro = () => data && data.settings && data.settings.plan === 'pro';
  const b64u = k => { const p = '='.repeat((4 - k.length % 4) % 4), s = (k + p).replace(/-/g, '+').replace(/_/g, '/'), r = atob(s); return Uint8Array.from(r, c => c.charCodeAt(0)); };
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const setMsg = t => { const m = document.getElementById('pushMsg'); if (m) m.textContent = t; };

  // tarjeta "Avisos de pedidos" en Configuración
  window.proPushHtml = () => `<div class="fa-box"><h3>🔔 Avisos de pedidos</h3>
    <p class="fa-hint">Recibí una notificación en este celular cada vez que entra un pedido, aunque tengas el panel cerrado.${isIOS && !standalone ? ' <b>En iPhone primero instalá la app</b> (Compartir → Agregar a inicio) y abrila desde el ícono.' : ''}</p>
    <div id="pushBtns">${pushOk() ? '<button class="red full" onclick="faPushOn()">Activar avisos en este dispositivo</button>' : '<p class="fa-error">Este navegador no permite avisos.</p>'}</div><p id="pushMsg" class="fa-hint"></p></div>`;
  async function refreshPush() {
    const box = document.getElementById('pushBtns'); if (!box || !pushOk()) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
      if (sub && Notification.permission === 'granted') box.innerHTML = '<p>✅ Avisos activados en este dispositivo.</p><button class="dark full" onclick="faPushTest()">Mandar aviso de prueba</button><button class="dark full" onclick="faPushOff()">Desactivar</button>';
    } catch (x) { /* queda el botón de activar */ }
  }
  window.faPushOn = async () => {
    try {
      setMsg('Pidiendo permiso…');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return setMsg('No diste permiso. Activalo en los ajustes del navegador para este sitio.');
      const reg = await navigator.serviceWorker.ready, { key } = await api('admin/push/key');
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
      await api('admin/push/subscribe', 'POST', { subscription: sub.toJSON() });
      await refreshPush(); setMsg('Listo. Mandá un aviso de prueba para ver cómo llega.');
    } catch (x) { setMsg('No se pudo activar: ' + x.message); }
  };
  window.faPushTest = async () => { try { const r = await api('admin/push/test', 'POST', {}); setMsg(r.sent ? 'Aviso enviado. Debería llegarte en unos segundos.' : 'No hay dispositivos suscriptos.'); } catch (x) { setMsg(x.message); } };
  window.faPushOff = async () => {
    try { const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); if (sub) { await api('admin/push/unsubscribe', 'POST', { endpoint: sub.endpoint }); await sub.unsubscribe(); } location.reload(); } catch (x) { setMsg(x.message); }
  };

  // Medios de pago: cada local activa y configura los suyos desde acá. Para sumar un proveedor nuevo, se agrega una entrada a METHODS
  // (y su conexión en el servidor); el resto de la pantalla no cambia.
  const METHODS = [
    { id: 'cash', icon: '💵', name: 'Efectivo / al recibir', always: true, desc: 'El cliente paga cuando recibe o retira. Siempre disponible.' },
    { id: 'transfer', icon: '🏦', name: 'Transferencia bancaria', toggle: 'payTransfer', desc: 'Sin comisión. El cliente transfiere desde la app de su banco y vos marcás «Cobrado» al ver el comprobante.',
      fields: () => `<label class="field">Alias<input id="mpAlias" maxlength="60" autocapitalize="off" placeholder="ej: moms" value="${e(data.settings.mpAlias || '')}"></label>
        <label class="field">CBU / CVU (opcional)<input id="payCbu" inputmode="numeric" maxlength="22" placeholder="22 números" value="${e(data.settings.payCbu || '')}"></label>
        <label class="field">Titular de la cuenta (opcional)<input id="payHolder" maxlength="80" value="${e(data.settings.payHolder || '')}"></label>` },
    { id: 'mp', icon: '💳', name: 'Tarjeta online (Mercado Pago)', toggle: 'payMp', pro: true, desc: 'Crédito, débito y dinero en cuenta. El pedido queda cobrado solo. Mercado Pago cobra una comisión al local por cada venta.',
      fields: () => { const open = !!data.openPanel; return `<label class="field">Access Token de Mercado Pago ${data.mpConfigured ? '<span class="fa-pro">✓ configurado</span>' : ''}<input id="mpToken" type="password" autocomplete="off" autocapitalize="off" placeholder="${data.mpConfigured ? 'Dejalo vacío para no cambiarlo' : 'APP_USR-…'}" ${open ? 'disabled' : ''}></label>
        <p class="fa-hint">${open ? 'Esta demo tiene el panel abierto: no se pueden guardar claves de cobro acá.' : 'Lo sacás de Mercado Pago → Tu negocio → Credenciales.'}</p>
        ${data.mpConfigured && !open ? '<label class="field"><input type="checkbox" id="mpClear"> Quitar la clave de Mercado Pago</label>' : ''}`; } },
  ];
  window.proSettingsHtml = () => `<div class="fa-box" style="margin:14px 0;padding:12px"><h3>💳 Medios de pago</h3>
    <p class="fa-hint">Elegí cómo pueden pagarte tus clientes. Activás o apagás cada uno cuando quieras.</p>
    ${METHODS.map(m => {
      const locked = m.pro && !isPro(), on = m.always || (m.toggle && data.settings[m.toggle] !== false);
      return `<div style="border-top:1px solid #ffffff14;padding:10px 0"><div class="fa-row"><b>${m.icon} ${m.name}${m.pro ? ' <span class="fa-pro">PRO</span>' : ''}</b>${m.always || locked ? '' : `<label style="font-size:13px"><input type="checkbox" id="${m.toggle}" ${on ? 'checked' : ''}> Activado</label>`}</div>
        <p class="fa-hint">${locked ? 'Disponible en el plan Pedidos Pro.' : m.desc}</p>${!locked && m.fields ? m.fields() : ''}</div>`;
    }).join('')}</div>`;
  window.proSettingsExtra = () => {
    const g = id => document.getElementById(id), o = {};
    for (const m of METHODS) if (m.toggle && g(m.toggle)) o[m.toggle] = g(m.toggle).checked;
    if (g('payCbu')) o.payCbu = g('payCbu').value; if (g('payHolder')) o.payHolder = g('payHolder').value;
    if (g('mpClear')?.checked) o.mpTokenClear = true; else if (g('mpToken')?.value.trim()) o.mpToken = g('mpToken').value.trim();
    return o;
  };

  // botón "Agotado / Reactivar"
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-stock]'); if (!b) return;
    const p = data.products.find(x => x.id === b.dataset.stock); if (!p) return;
    b.disabled = true;
    try { await api('admin/stock', 'PUT', { id: p.id, soldOut: !p.soldOut }); p.soldOut = !p.soldOut; if (window.faList) faList(); } catch (x) { alert(x.message); b.disabled = false; }
  });

  // informe de ventas dentro de la pestaña Informe
  const prev = window.proPanel;
  window.proPanel = async () => {
    await prev();
    const box = document.getElementById('fa-pro'); if (!box || !isPro()) return;
    const sec = document.createElement('div'); sec.id = 'fa-sales'; sec.innerHTML = '<div class="fa-box"><p class="fa-hint">Calculando ventas…</p></div>'; box.prepend(sec);
    let r; try { r = await api('admin/report/sales'); } catch (x) { sec.innerHTML = `<p class="fa-error">${e(x.message)}</p>`; return; }
    const money1 = n => '$' + Math.round(n).toLocaleString('es-AR'), pct = c => c === null ? 'sin datos del período anterior' : (c >= 0 ? '▲ ' : '▼ ') + Math.abs(c).toString().replace('.', ',') + '% vs. los 30 días anteriores';
    const maxD = Math.max(1, ...r.byDay.map(d => d.total)), maxH = Math.max(1, ...r.byHour), maxW = Math.max(1, ...r.byWeekday);
    const WD = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const hours = r.byHour.map((n, h) => ({ n, h })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.h + ' hs');
    const empty = !r.current.orders;
    sec.innerHTML = `<div class="fa-box"><div class="fa-row"><h3>💰 Ventas de los últimos ${r.days} días</h3><span class="fa-pro">PRO</span></div>
      <p class="fa-hint">Solo pedidos cobrados y no cancelados. Los premios del club no cuentan como venta.</p>
      ${empty ? '<p class="fa-hint"><b>Todavía no hay ventas cobradas en este período.</b></p>' : `
      <div class="pro-big">${money1(r.current.total)}</div><p class="fa-hint">${pct(r.change.total)}</p>
      <div class="fa-ckpis"><div><b>${r.current.orders}</b><span>pedidos cobrados</span></div><div><b>${money1(r.current.avg)}</b><span>ticket promedio</span></div><div><b>${hours.join(' · ') || '—'}</b><span>horas de más pedidos</span></div></div>
      <h4 style="margin:14px 0 6px">Ventas por día</h4>
      <div style="display:flex;align-items:flex-end;gap:2px;height:70px" role="img" aria-label="Ventas por día">${r.byDay.map(d => `<i title="${d.day}: ${money1(d.total)}" style="flex:1;min-width:2px;border-radius:3px 3px 0 0;background:linear-gradient(#ffc35a,#ff7a2b);height:${Math.max(d.total ? 6 : 2, Math.round(d.total / maxD * 70))}px;opacity:${d.total ? 1 : .25}"></i>`).join('')}</div>
      <h4 style="margin:14px 0 6px">Días de la semana</h4>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;font-size:11px">${r.byWeekday.map((n, i) => `<div><div style="height:46px;display:flex;align-items:flex-end"><i style="display:block;width:100%;border-radius:3px;background:#ffc35a;height:${Math.max(n ? 5 : 2, Math.round(n / maxW * 46))}px;opacity:${n ? 1 : .25}"></i></div>${WD[i]}<br><b>${n}</b></div>`).join('')}</div>
      <h4 style="margin:14px 0 6px">Lo más vendido</h4>
      ${r.top.map(p => `<div class="pro-row"><div><b>${e(p.name)}</b><br><span>${p.qty} unidades</span></div><div class="r">${money1(p.total)}</div></div>`).join('')}`}</div>`;
  };
  new MutationObserver(() => refreshPush()).observe(document.body, { childList: true, subtree: true });
})();

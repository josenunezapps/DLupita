/* Panel del comercio de Tadeo Minimarket · se abre en /#admin y habla con el Worker (/api/admin/*). */
(function () {
  'use strict';
  const API = window.TRAKTOR_API || '';
  const TOKEN_KEY = 'tadeo-admin-token';
  const CATS = ['Combos familiares', 'Pollo', 'Carne y hamburguesas', 'Milanesas', 'Fiestas', 'Kiosco y bebidas', 'Almacén'];
  const BUILTIN = ["combo1", "combo2", "combo3", "combo4", "combo5", "combo6", "combo7", "combo8", "patamuslo", "alitas", "pechugas", "carne", "hambcarne", "hambpollo", "milpollo", "milcarne", "pandulce", "bebidas", "snacks", "golosinas", "hielo", "almacen", "promopan"];
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0], DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const STORE_URL = 'https://tadeo.zenix.com.ar/';
  const QR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" class="segno"><path fill="#fff" d="M0 0h33v33h-33z"/><path class="qrline" stroke="#111" d="M2 2.5h7m1 0h1m1 0h1m4 0h6m1 0h7m-29 1h1m5 0h1m1 0h2m2 0h1m2 0h2m3 0h1m1 0h1m5 0h1m-29 1h1m1 0h3m1 0h1m2 0h3m1 0h1m1 0h2m1 0h3m1 0h1m1 0h3m1 0h1m-29 1h1m1 0h3m1 0h1m2 0h2m3 0h2m1 0h1m1 0h2m1 0h1m1 0h3m1 0h1m-29 1h1m1 0h3m1 0h1m6 0h1m2 0h1m1 0h3m1 0h1m1 0h3m1 0h1m-29 1h1m5 0h1m3 0h2m1 0h1m1 0h2m1 0h1m1 0h1m1 0h1m5 0h1m-29 1h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7m-20 1h1m1 0h6m1 0h1m-18 1h1m4 0h3m1 0h2m1 0h2m3 0h1m2 0h1m5 0h2m-29 1h1m2 0h3m1 0h1m3 0h1m2 0h3m1 0h3m2 0h2m2 0h1m-28 1h1m1 0h1m1 0h3m4 0h1m1 0h1m2 0h1m4 0h3m1 0h1m-26 1h1m1 0h4m1 0h3m1 0h4m1 0h1m2 0h1m2 0h2m1 0h1m-25 1h1m1 0h1m2 0h1m1 0h1m10 0h4m4 0h1m-28 1h5m2 0h1m2 0h1m6 0h4m1 0h1m1 0h2m2 0h1m-27 1h2m1 0h4m2 0h4m2 0h1m4 0h2m-22 1h1m4 0h1m1 0h1m1 0h1m3 0h4m2 0h2m1 0h3m-26 1h2m1 0h3m6 0h4m3 0h2m3 0h2m1 0h1m-29 1h1m1 0h2m3 0h1m2 0h5m2 0h4m1 0h3m1 0h1m1 0h1m-29 1h5m1 0h1m2 0h1m2 0h4m3 0h1m5 0h2m1 0h1m-29 1h1m2 0h1m3 0h1m3 0h3m7 0h2m1 0h1m2 0h2m-29 1h1m1 0h6m2 0h1m1 0h1m2 0h1m1 0h2m1 0h5m1 0h3m-21 1h1m2 0h1m1 0h1m1 0h1m2 0h3m3 0h3m-27 1h7m1 0h1m1 0h6m2 0h3m1 0h1m1 0h1m-25 1h1m5 0h1m4 0h2m2 0h1m3 0h2m3 0h2m1 0h1m-28 1h1m1 0h3m1 0h1m3 0h1m2 0h2m1 0h9m3 0h1m-29 1h1m1 0h3m1 0h1m2 0h1m2 0h1m1 0h1m1 0h2m1 0h2m2 0h1m1 0h3m-28 1h1m1 0h3m1 0h1m2 0h1m1 0h1m5 0h1m1 0h6m1 0h2m-28 1h1m5 0h1m1 0h2m1 0h5m2 0h1m2 0h1m2 0h3m1 0h1m-29 1h7m2 0h1m1 0h3m2 0h2m1 0h1m1 0h2m1 0h1m1 0h1"/></svg>`;
  let clubRes = '', clubPhone = '';
  const money = n => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hhmm = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const toMin = v => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const imgSrc = k => String(k).startsWith('/api/') ? API + k : ((window.TRAKTOR_IMAGES || {})[k] || (window.TRAKTOR_IMAGES || {}).milpollo || '');

  const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - String(s).length % 4) % 4)), c => c.charCodeAt(0));
  let offerDraft = null, pushSt = 'checking', pollSig = '', token = null; try { token = localStorage.getItem(TOKEN_KEY); } catch (e) {}
  const setToken = t => { token = t; try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} };
  let booting = false, root, data = null, orders = { pending: [], done: [] }, tab = 'pedidos', view = 'pending', search = '', editing = null, confirming = null, msg = '', timer = null, seen = null, dirtyStore = false, loginError = '', busy = false;

  async function call(path, method = 'GET', payload) {
    let r;
    try { r = await fetch(API + '/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload) }); }
    catch (e) { throw Error('No hay conexión con el servidor. Probá de nuevo.'); }
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && path.startsWith('admin/')) { setToken(null); data = null; render(); }
    if (!r.ok) throw Error(j.error || 'Error del servidor (' + r.status + ').');
    return j;
  }

  const css = `
.ta{position:fixed;inset:0;z-index:300;overflow:auto;background:var(--paper);color:var(--text);font-family:Arial,Helvetica,sans-serif;--tcard:#fff;--tsoft:#eef0f2}
[data-theme=dark] .ta{--tcard:#15171d;--tsoft:#1d2028}
.ta *{box-sizing:border-box}.ta h1,.ta h2,.ta h3,.ta p{margin:0}
.ta-wrap{max-width:1320px;margin:auto;padding:16px 16px 90px}
.ta-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
.ta-top h1{font-size:22px;letter-spacing:-.5px}.ta-top small{display:block;color:var(--muted);font-size:12px;font-weight:400;letter-spacing:0}
.ta-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px 0 10px;position:sticky;top:0;background:var(--paper);z-index:2}
.ta-tab{white-space:nowrap;border:1px solid var(--line);background:var(--tcard);color:var(--text);border-radius:999px;padding:11px 16px;font-weight:700;font-size:14px;cursor:pointer;position:relative}
.ta-tab.on{background:var(--orange);border-color:var(--orange);color:#fff}
@media(max-width:640px){.ta-tabs{display:grid;grid-template-columns:repeat(3,1fr);overflow:visible}.ta-tab{padding:10px 4px;text-align:center;font-size:13px}}
.ta-dot{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:10px;background:#fff;color:var(--orange);font-size:11px;font-weight:800;margin-left:6px;padding:0 5px}
.ta-tab:not(.on) .ta-dot{background:var(--orange);color:#fff}
.ta-btn{border:0;border-radius:10px;padding:12px 16px;font-weight:800;font-size:14px;cursor:pointer;background:var(--orange);color:#fff;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:7px;text-decoration:none}
.ta-btn.soft{background:var(--tsoft);color:var(--text)}.ta-btn.out{background:transparent;border:1px solid var(--line);color:var(--text)}.ta-btn.green{background:#16974b}.ta-btn.danger{background:#c8102e}.ta-btn.sm{padding:8px 12px;min-height:36px;font-size:13px}
.ta-btn:disabled{opacity:.55;cursor:not-allowed}
.ta-card{background:var(--tcard);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:10px}
.ta-row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.ta-muted{color:var(--muted);font-size:13px}.ta-h{font-size:18px;font-weight:800;margin:6px 0 10px}
.ta input,.ta select,.ta textarea{width:100%;border:1px solid var(--line);border-radius:10px;padding:11px;font:inherit;background:var(--tcard);color:var(--text);margin-top:4px;min-height:44px}
.ta textarea{min-height:76px;resize:vertical}.ta label{display:block;font-size:13px;font-weight:700;margin-top:10px}
.ta input[type=checkbox],.ta input[type=radio]{width:20px;height:20px;min-height:0;margin:0}
.ta-check{display:flex;gap:10px;align-items:center;font-size:14px;font-weight:700;margin-top:10px}.ta-check input{flex:none}
.ta-sw{display:flex;align-items:center;justify-content:space-between;gap:12px}.ta-sw button{flex:none;position:relative;width:62px;height:34px;border-radius:999px;border:0;background:#b9bcc4;cursor:pointer;transition:background .2s}.ta-sw button::after{content:'';position:absolute;top:4px;left:4px;width:26px;height:26px;border-radius:50%;background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.35)}.ta-sw button.on{background:#1c9c4b}.ta-sw button.on::after{transform:translateX(28px)}
.ta-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ta-grid3{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}
@media(max-width:560px){.ta-grid{grid-template-columns:1fr}}
.ta-msg{padding:11px 14px;border-radius:10px;font-weight:700;font-size:14px;margin-bottom:10px;background:#e3f7ea;color:#0d6b33}.ta-msg.err{background:#fde6ea;color:#a5112a}
[data-theme=dark] .ta-msg{background:#12301e;color:#6ee7a0}[data-theme=dark] .ta-msg.err{background:#3a121b;color:#ff8ea2}
.ta-chip{display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:800;background:var(--tsoft)}.ta-chip.pend{background:#ffe9b0;color:#6b4a00}.ta-chip.conf{background:#d4ecff;color:#0a4a80}.ta-chip.ok{background:#d6f5e1;color:#0d6b33}.ta-chip.off{background:#fde6ea;color:#a5112a}
.ta-prod{display:grid;grid-template-columns:64px 1fr auto;gap:12px;align-items:center}.ta-prod img{width:64px;height:64px;border-radius:10px;object-fit:cover}
.ta-prod.paused{opacity:.55}
.ta-photo{border:2px solid transparent;border-radius:10px;padding:0;background:none;cursor:pointer;overflow:hidden;aspect-ratio:1}.ta-photo img{width:100%;height:100%;object-fit:cover;display:block}.ta-photo.on{border-color:var(--orange)}
.ta-lines{margin:8px 0;padding:0;list-style:none;font-size:14px}.ta-lines li{padding:2px 0}
.ta-login{max-width:380px;margin:12vh auto 0}.ta-login h1{font-size:26px;margin-bottom:6px}
.ta-day{display:grid;grid-template-columns:110px 1fr;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}.ta-day .ta-times{display:flex;gap:8px;align-items:center}.ta-day input[type=time]{margin:0;min-width:0;width:100%;padding-left:8px;padding-right:6px}.ta-day .ta-times>input{flex:1 1 0;min-width:0}.ta-day{grid-template-columns:96px minmax(0,1fr)}@media(max-width:420px){.ta-day input[type=time]{font-size:14px;padding:0 4px}.ta-day input[type=time]::-webkit-calendar-picker-indicator{display:none}}
.ta-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.ta-seg label{margin:0;border:1px solid var(--line);border-radius:10px;padding:12px 6px;text-align:center;cursor:pointer;background:var(--tcard);font-size:13px}.ta-seg label:has(input:checked){border-color:var(--orange);background:#e8092c14;color:var(--orange)}.ta-seg input{position:absolute;opacity:0;width:1px;height:1px}
.ta-save{position:sticky;bottom:0;padding:10px 0;background:linear-gradient(transparent,var(--paper) 30%)}@media(min-width:1000px){form[data-form=config]{display:grid;grid-template-columns:1fr 1fr;gap:0 16px;align-items:start}form[data-form=config] .ta-save{grid-column:1/-1}}
`;

  function mount() {
    if (root) return;
    const st = document.createElement('style'); st.id = 'taStyle'; st.textContent = css; document.head.appendChild(st);
    root = document.createElement('div'); root.className = 'ta'; root.id = 'taRoot'; root.hidden = true; document.body.appendChild(root);
    root.addEventListener('click', onClick);
    root.addEventListener('submit', e => { e.preventDefault(); onSubmit(e.target); });
    root.addEventListener('change', onChange);
  }

  const notify = (m, err) => { msg = m ? { m, err: !!err } : ''; };
  const msgHtml = () => msg ? `<div class="ta-msg ${msg.err ? 'err' : ''}" role="status">${esc(msg.m)}</div>` : '';

  /* ---------- Avisos al celular (Web Push) ---------- */
  async function pushReg() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return null;
    return (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.register('sw.js');
  }
  async function pushCheck() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) pushSt = /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : 'unsupported';
    else if (Notification.permission === 'denied') pushSt = 'denied';
    else { try { const reg = await pushReg(); const sub = reg && await (await navigator.serviceWorker.ready).pushManager.getSubscription(); pushSt = sub ? 'on' : 'off'; } catch (e) { pushSt = 'off'; } }
    if (root && !root.hidden && tab === 'config' && data) render();
  }
  async function pushEnable() {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { pushSt = perm === 'denied' ? 'denied' : 'off'; throw Error('No diste permiso para mostrar avisos. Podés activarlo desde los ajustes del navegador.'); }
    await pushReg(); const reg = await navigator.serviceWorker.ready;
    const key = (await call('admin/push/key')).key;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
    await call('admin/push/subscribe', 'POST', { subscription: sub.toJSON() });
    pushSt = 'on';
  }
  async function pushDisable() {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { try { await call('admin/push/unsubscribe', 'POST', { endpoint: sub.endpoint }); } catch (e) {} await sub.unsubscribe(); }
    pushSt = 'off';
  }
  function pushCard() {
    const t = {
      checking: '<p class="ta-muted">Revisando…</p>',
      unsupported: '<p class="ta-muted">Este navegador no permite avisos. Probá con Chrome o Edge, o instalá la app.</p>',
      ios: '<p class="ta-muted">En iPhone, primero instalá la app: tocá Compartir y elegí “Agregar a pantalla de inicio”. Abrí el panel desde ese ícono y activá los avisos acá.</p>',
      denied: '<p class="ta-muted">Los avisos están bloqueados en este dispositivo. Activalos desde los permisos del sitio en el navegador y volvé acá.</p>',
      off: '<p class="ta-muted">Recibí un aviso en este celular o computadora cada vez que llegue un pedido, aunque el panel esté cerrado.</p><div style="margin-top:10px"><button class="ta-btn" type="button" data-act="push-on">Activar avisos en este dispositivo</button></div>',
      on: '<p class="ta-msg" style="margin:0 0 10px">Los avisos están activados en este dispositivo.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ta-btn soft" type="button" data-act="push-test">Enviar aviso de prueba</button><button class="ta-btn out" type="button" data-act="push-off">Desactivar</button></div>',
    }[pushSt];
    return `<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Avisos de pedidos nuevos</h2>${t}</div>`;
  }

  /* ---------- Vistas ---------- */
  function couponRow(c) {
    const ps = [5, 10, 15, 20, 25, 30, 40, 50]; if (c && c.percent && !ps.includes(c.percent)) { ps.push(c.percent); ps.sort((x, y) => x - y); }
    const p = c && c.percent ? c.percent : 10;
    return `<div class="ta-crow" style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input name="cp_code" type="text" maxlength="20" placeholder="Código (ej: FIESTAS)" autocapitalize="characters" autocomplete="off" value="${esc(c ? c.code : '')}" style="flex:1;min-width:0;text-transform:uppercase"><select name="cp_pct" aria-label="Porcentaje de descuento" style="width:96px;flex:none">${ps.map(n => `<option value="${n}" ${n === p ? 'selected' : ''}>${n}%</option>`).join('')}</select><button type="button" class="ta-btn out sm" data-act="coupon-del" aria-label="Quitar cupón" style="flex:none">✕</button></div>`;
  }
  function loginView() {
    return `<div class="ta-wrap ta-login"><h1>Panel de Tadeo Minimarket</h1><p class="ta-muted">Ingresá con la contraseña del comercio.</p>
<form id="loginForm"><label for="pw">Contraseña</label><input id="pw" type="password" autocomplete="current-password" required>${loginError ? `<div class="ta-msg err" style="margin-top:10px" role="alert">${esc(loginError)}</div>` : ''}
<div style="display:flex;gap:8px;margin-top:14px"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Entrando…' : 'Entrar'}</button><a class="ta-btn out" href="#inicio" data-act="close">Volver a la tienda</a></div></form></div>`;
  }

  function shell(body) {
    const pend = orders.pending.filter(o => o.status === 'pendiente').length;
    const tabs = [['pedidos', 'Pedidos', pend], ['productos', 'Productos'], ['ofertas', 'Ofertas'], ['horario', 'Horario'], ['promos', 'Promociones'], ['config', 'Configuración']];
    return `<div class="ta-wrap"><div class="ta-top"><h1>Panel de Tadeo Minimarket<small>Los cambios se ven al instante en la tienda</small></h1><div style="display:flex;gap:8px"><a class="ta-btn out sm" href="#inicio" data-act="close">Ver tienda</a><button class="ta-btn soft sm" data-act="logout">Salir</button></div></div>
<div class="ta-tabs" role="tablist">${tabs.map(([k, n, c]) => `<button class="ta-tab ${tab === k ? 'on' : ''}" role="tab" data-tab="${k}">${n}${c ? `<span class="ta-dot">${c}</span>` : ''}</button>`).join('')}</div>
${msgHtml()}${body}</div>`;
  }

  /* Pedidos */
  function waPhone(raw) {
    let d = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
    if (d.startsWith('54')) return d;
    if (d.length === 12) for (const n of [2, 3, 4]) if (d.slice(n, n + 2) === '15') { d = d.slice(0, n) + d.slice(n + 2); break; }
    return d.length === 10 ? '549' + d : d;
  }
  function waConfirm(o) {
    const lines = o.items.map(i => `• ${i.qty} × ${i.name}`).join('\n');
    const env = o.mode === 'envio' ? `\nEnvío: ${o.delivery == null ? 'a confirmar' : money(o.delivery)}` : '\nRetiro en el local';
    const t = (data && data.settings && data.settings.transfer) || {};
    const tr = o.pay === 'transferencia' ? `\nPagás por transferencia:${t.alias ? '\nAlias: ' + t.alias : ''}${t.cbu ? '\nCBU/CVU: ' + t.cbu : ''}${t.holder ? '\nTitular: ' + t.holder : ''}${t.bank ? '\nBanco: ' + t.bank : ''}\nMandanos el comprobante por acá.` : '';
    const txt = `Hola ${o.name}, ¡tu pedido #${o.id} de Tadeo Minimarket está confirmado!\n${lines}${env}${o.discount ? '\nDescuento ' + o.coupon + ': −' + money(o.discount) : ''}\nTotal: ${money(o.total)}${o.eta ? '\nTiempo estimado: ' + o.eta : ''}${tr}\n¡Gracias!`;
    return `https://wa.me/${waPhone(o.phone)}?text=${encodeURIComponent(txt)}`;
  }
  function orderCard(o) {
    const when = new Date(o.created).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const chip = { pendiente: ['pend', 'Pendiente'], confirmado: ['conf', 'Confirmado'], entregado: ['ok', 'Entregado'], cancelado: ['off', 'Cancelado'] }[o.status];
    const env = o.mode === 'envio';
    let actions = '';
    if (o.status === 'pendiente') actions = confirming === o.id
      ? `<form class="ta-card" style="margin:10px 0 0" data-form="confirm" data-id="${o.id}"><h3 class="ta-h" style="font-size:16px;margin-top:0">Confirmar pedido #${o.id}</h3>
${env ? `<label>Costo de envío ($)<input name="delivery" type="number" min="0" step="50" inputmode="numeric" value="${o.delivery ?? ''}" placeholder="Ej: 1500"></label>` : ''}
<label>Tiempo estimado<input name="eta" type="text" maxlength="60" value="${esc(o.eta || (env ? '40 a 50 minutos' : '15 minutos'))}"></label>
<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="ta-btn green" type="submit">Confirmar</button><button class="ta-btn soft" type="button" data-act="cancel-confirm">Volver</button></div></form>`
      : `<button class="ta-btn green sm" data-act="confirm" data-id="${o.id}">Confirmar</button> <button class="ta-btn danger sm" data-act="order" data-status="cancelado" data-id="${o.id}">Cancelar</button>`;
    else if (o.status === 'confirmado') actions = `<a class="ta-btn green sm" target="_blank" rel="noopener noreferrer" href="${waConfirm(o)}">Avisar por WhatsApp</a> <button class="ta-btn sm" data-act="order" data-status="entregado" data-id="${o.id}">Marcar entregado</button> <button class="ta-btn danger sm" data-act="order" data-status="cancelado" data-id="${o.id}">Cancelar</button>`;
    else actions = `<button class="ta-btn soft sm" data-act="order" data-status="pendiente" data-id="${o.id}">Volver a pendiente</button>`;
    return `<div class="ta-card"><div class="ta-row"><strong>#${o.id} · ${esc(o.name)}</strong><span class="ta-chip ${chip[0]}">${chip[1]}</span></div>
<div class="ta-muted">${when}${o.done_at ? (o.status === 'entregado' ? ' · Entregado ' : ' · Cancelado ') + new Date(o.done_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''} · ${env ? 'Envío' : 'Retiro en el local'} · <strong>${o.pay === 'transferencia' ? '🏦 Transferencia' : '💵 Efectivo'}</strong> · <a href="https://wa.me/${esc(o.phone)}" target="_blank" rel="noopener noreferrer">${esc(o.phone)}</a></div>
${env ? `<div style="margin-top:6px">📍 ${esc(o.address)}${o.zone ? ' <span class="ta-muted">(Zona ' + esc(o.zone) + ')</span>' : ''}</div>` : ''}
<ul class="ta-lines">${o.items.map(i => `<li>${i.qty} × ${esc(i.name)} <span class="ta-muted">${money(i.price * i.qty)}</span></li>`).join('')}</ul>
${o.notes ? `<div class="ta-muted">📝 ${esc(o.notes)}</div>` : ''}
${o.discount ? `<div class="ta-muted">🏷 Cupón ${esc(o.coupon)}: −${money(o.discount)}</div>` : ''}
<div class="ta-row" style="margin-top:8px"><strong>Total ${money(o.total)}${env && o.delivery == null ? ' <span class="ta-muted">+ envío a confirmar</span>' : ''}</strong><span class="ta-muted">${o.eta ? '⏱ ' + esc(o.eta) : ''}</span></div>
<div style="margin-top:10px">${actions}</div></div>`;
  }
  function statsHtml() {
    const s = orders.stats; if (!s) return '';
    const card = (t, v, sub) => `<div class="ta-card" style="margin:0;padding:12px"><div class="ta-muted">${t}</div><div style="font-size:21px;font-weight:800;letter-spacing:-.5px;margin-top:2px">${money(v.total)}</div><div class="ta-muted">${sub}</div></div>`;
    const cnt = n => n + (n === 1 ? ' pedido' : ' pedidos');
    const max = Math.max(1, ...s.days.map(d => d.total));
    const dn = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
    return `<div class="ta-card"><div class="ta-row"><strong>Ventas de la página (pedidos entregados)</strong><span class="ta-muted">Solo suma lo entregado</span></div>
<div class="ta-grid" style="margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${card('Hoy', s.today, cnt(s.today.n))}${card('Últimos 7 días', s.week, cnt(s.week.n))}${card('Este mes', s.month, cnt(s.month.n))}${card('Total acumulado', s.all, cnt(s.all.n))}</div>
<div class="ta-row" style="margin-top:10px"><span class="ta-muted">Por cobrar (confirmados, sin entregar)</span><strong>${money(s.toCollect.total)} <span class="ta-muted" style="font-weight:400">· ${cnt(s.toCollect.n)}</span></strong></div>
<div style="display:flex;gap:4px;align-items:flex-end;height:64px;margin-top:12px" role="img" aria-label="Ventas de los últimos 14 días">${s.days.map(d => `<div title="${d.day}: ${money(d.total)}" style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%"><div style="width:100%;border-radius:4px 4px 0 0;background:var(--orange);opacity:${d.total ? 1 : .18};height:${Math.max(4, Math.round(d.total / max * 52))}px"></div><span class="ta-muted" style="font-size:10px;margin-top:2px">${dn[new Date(d.day + 'T12:00:00Z').getUTCDay()]}</span></div>`).join('')}</div>
<p class="ta-muted" style="margin-top:8px">Los totales se conservan aunque los pedidos viejos se borren a los 90 días. El envío a confirmar se suma cuando lo confirmás.</p></div>`;
  }
  function weekOrders(off) { const hi = Date.now() - (off || 0) * 7 * 86400000, from = hi - 7 * 86400000; return orders.done.filter(o => o.status === 'entregado' && (o.done_at || 0) >= from && (o.done_at || 0) < hi); }
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  function reportData() {
    const w = weekOrders(), prev = weekOrders(1), total = w.reduce((a, o) => a + o.total, 0), ptotal = prev.reduce((a, o) => a + o.total, 0), top = {}, pay = { efectivo: 0, transferencia: 0 }, hours = {}, days = {};
    let envios = 0, cupones = 0, descuento = 0;
    w.forEach(o => { pay[o.pay === 'transferencia' ? 'transferencia' : 'efectivo']++; if (o.mode === 'envio') envios++; if (o.coupon) { cupones++; descuento += o.discount || 0; } const h = new Date(o.created).getHours(); hours[h] = (hours[h] || 0) + 1; const d = new Date(o.done_at || o.created).getDay(); days[d] = (days[d] || 0) + o.total; o.items.forEach(i => { const t = top[i.name] || (top[i.name] = { qty: 0, sum: 0 }); t.qty += i.qty; t.sum += i.qty * (i.price || 0); }); });
    const best = Object.entries(top).sort((x, y) => y[1].qty - x[1].qty).slice(0, 5), peak = Object.entries(hours).sort((x, y) => y[1] - x[1])[0], bestDay = Object.entries(days).sort((x, y) => y[1] - x[1])[0];
    const before = new Set(orders.done.filter(o => o.status === 'entregado' && (o.done_at || 0) < Date.now() - 7 * 86400000).map(o => String(o.phone || '').replace(/\D/g, '').slice(-10)));
    const back = new Set(w.map(o => String(o.phone || '').replace(/\D/g, '').slice(-10)).filter(p => p && before.has(p))).size;
    const prods = (data && data.products) || [], sold = new Set(Object.keys(top));
    const low = prods.filter(p => p.active !== false && Number.isInteger(p.stock) && p.stock <= 5).map(p => p.name).slice(0, 4);
    const idle = prods.filter(p => p.active !== false && !p.soldOut && !sold.has(p.name)).map(p => p.name).slice(0, 4);
    const tips = [];
    if (w.length && peak) tips.push(`Tené todo listo entre las ${peak[0]} y las ${(+peak[0] + 1) % 24} hs: ahí entran más pedidos.`);
    if (low.length) tips.push(`Reponé pronto: ${low.join(', ')}.`);
    if (w.length && idle.length) tips.push(`No se vendieron: ${idle.join(', ')}. Ponelos en promo o sacalos para no tener stock parado.`);
    if (w.length && pay.transferencia * 2 >= w.length) tips.push('Más de la mitad pagó por transferencia: menos efectivo para contar y guardar.');
    return { n: w.length, total, avg: w.length ? Math.round(total / w.length) : 0, best, pay, peak, bestDay, envios, cupones, descuento, back, prevTotal: ptotal, prevN: prev.length, tips: tips.slice(0, 3) };
  }
  function vsPrev(r) { if (!r.prevN) return ''; const p = Math.round((r.total - r.prevTotal) / (r.prevTotal || 1) * 100); return (p >= 0 ? '+' : '') + p + '% vs la semana anterior'; }
  function reportText() {
    const r = reportData();
    if (!r.n) return 'Resumen de la semana de Tadeo Minimarket: todavía no hay pedidos entregados en los últimos 7 días.';
    const L = ['Resumen de la semana · Tadeo Minimarket', `Pedidos entregados: ${r.n}`, `Ventas: ${money(r.total)}${vsPrev(r) ? ' (' + vsPrev(r) + ')' : ''}`, `Ticket promedio: ${money(r.avg)}`];
    if (r.bestDay) L.push(`Mejor día: ${DIAS[r.bestDay[0]]}`);
    if (r.peak) L.push(`Hora más pedida: ${r.peak[0]} hs`);
    L.push(`Envío: ${r.envios} · Retiro: ${r.n - r.envios}`, `Transferencia: ${r.pay.transferencia} · Efectivo: ${r.pay.efectivo}`);
    if (r.back) L.push(`Clientes que volvieron a comprar: ${r.back}`);
    if (r.cupones) L.push(`Cupones usados: ${r.cupones} (${money(r.descuento)} de descuento)`);
    L.push('Lo más pedido:', ...r.best.map(([n, t], i) => (i + 1) + '. ' + n + ' (' + t.qty + ')'));
    if (r.tips.length) L.push('', 'Para ahorrar tiempo y plata:', ...r.tips.map(t => '• ' + t));
    return L.join('\n');
  }
  function clientMsg() {
    const r = reportData(), today = new Date().toISOString().slice(0, 10), s = (data && data.settings) || {};
    const offers = (s.offers || []).filter(o => !o.until || o.until >= today).slice(0, 3), cp = (s.coupons || [])[0];
    const L = ['¡Hola! Esto es lo que hay en Tadeo Minimarket 🛒', ''];
    if (offers.length) { L.push('🔥 Promos de la semana:', ...offers.map(o => '• ' + o.title + (o.price ? ' — ' + money(o.price) : ''))); L.push(''); }
    if (r.best.length) { L.push('⭐ Lo más pedido esta semana:', ...r.best.slice(0, 3).map(([n]) => '• ' + n)); L.push(''); }
    if (cp) { L.push(`🎟️ Con el cupón ${cp.code} tenés ${cp.percent}% de descuento.`); L.push(''); }
    L.push('Pedí desde la tienda, sin esperar a que te atiendan:', STORE_URL);
    return L.join('\n');
  }
  function reportHtml() {
    const r = reportData(), cm = clientMsg();
    return `<div class="ta-card"><div class="ta-row"><strong>Resumen de la semana</strong><span class="ta-muted">Últimos 7 días</span></div>
${r.n ? `<div class="ta-grid" style="margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))"><div><div class="ta-muted">Pedidos</div><strong style="font-size:20px">${r.n}</strong></div><div><div class="ta-muted">Ventas</div><strong style="font-size:20px">${money(r.total)}</strong>${vsPrev(r) ? `<div class="ta-muted" style="font-size:12px">${esc(vsPrev(r))}</div>` : ''}</div><div><div class="ta-muted">Ticket promedio</div><strong style="font-size:20px">${money(r.avg)}</strong></div></div>
<div class="ta-muted" style="margin-top:10px">Lo más pedido</div><ol style="margin:4px 0 0;padding-left:20px">${r.best.map(([n, t]) => `<li>${esc(n)} <span class="ta-muted">× ${t.qty}</span></li>`).join('')}</ol>
<div class="ta-muted" style="margin-top:8px">Envío: ${r.envios} · Retiro: ${r.n - r.envios} · Transferencia: ${r.pay.transferencia} · Efectivo: ${r.pay.efectivo}${r.bestDay ? ' · Mejor día: ' + DIAS[r.bestDay[0]] : ''}${r.peak ? ' · Hora más pedida: ' + r.peak[0] + ' hs' : ''}${r.back ? ' · Volvieron a comprar: ' + r.back : ''}</div>
${r.tips.length ? `<div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:#fff7e6"><strong>Para ahorrar tiempo y plata</strong><ul style="margin:4px 0 0;padding-left:18px">${r.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}` : '<p class="ta-muted" style="margin:10px 0 0">Todavía no hay pedidos entregados en los últimos 7 días.</p>'}
<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="ta-btn green sm" type="button" data-act="report-wa">Compartir por WhatsApp</button><button class="ta-btn soft sm" type="button" data-act="report-copy">Copiar resumen</button></div></div>
<div class="ta-card"><div class="ta-row"><strong>Mensaje para tus clientes</strong><span class="ta-muted">Listo para mandar</span></div>
<p class="ta-muted" style="margin:6px 0 8px">Se arma solo con tus promos, lo más pedido y tu cupón. Mandalo por WhatsApp o subilo al estado: es la forma más rápida de conseguir pedidos sin gastar en publicidad.</p>
<pre style="white-space:pre-wrap;font:inherit;background:#f4f4f1;border-radius:10px;padding:10px 12px;margin:0">${esc(cm)}</pre>
<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="ta-btn green sm" type="button" data-act="client-wa">Mandar por WhatsApp</button><button class="ta-btn soft sm" type="button" data-act="client-copy">Copiar mensaje</button></div></div>`;
  }
  function ordersView() {
    const done = orders.done.filter(o => o.status === 'entregado'), canc = orders.done.filter(o => o.status === 'cancelado');
    const list = view === 'pending' ? orders.pending : view === 'delivered' ? done : canc;
    const tabBtn = (k, t, n) => `<button class="ta-btn ${view === k ? '' : 'soft'} sm" data-view="${k}">${t} (${n})</button>`;
    const empty = { pending: 'No hay pedidos pendientes. Cuando llegue uno suena un aviso.', delivered: 'Todavía no hay pedidos entregados.', cancelled: 'No hay pedidos cancelados.' }[view];
    const dlv = data.settings.delivery !== false;
    const swCard = `<div class="ta-card ta-sw"><div><strong>Envíos a domicilio</strong><div class="ta-muted">${dlv ? 'Activados: el cliente puede elegir envío o retiro.' : 'Desactivados: la tienda ofrece solo retiro en el local.'}</div></div><button type="button" class="${dlv ? 'on' : ''}" data-act="toggle-delivery" role="switch" aria-checked="${dlv}" aria-label="Envíos a domicilio" ${busy ? 'disabled' : ''}></button></div>`;
    return `<div class="ta-row" style="margin-bottom:10px"><div style="display:flex;gap:6px;flex-wrap:wrap">${tabBtn('pending', 'Activos', orders.pending.length)}${tabBtn('delivered', 'Entregados', done.length)}${tabBtn('cancelled', 'Cancelados', canc.length)}</div><button class="ta-btn out sm" data-act="reload-orders">Actualizar</button></div>
${list.length ? list.map(orderCard).join('') : `<div class="ta-card ta-muted" style="text-align:center;padding:30px">${empty}</div>`}
<p class="ta-muted">Los pedidos se borran solos a los 90 días; el total de ventas no.</p>${reportHtml()}${statsHtml()}`;
  }

  /* Productos */
  function productsView() {
    if (editing) return productForm(editing);
    const q = search.trim().toLowerCase();
    const list = data.products.filter(p => !q || (p.name + ' ' + p.category).toLowerCase().includes(q));
    return `<div class="ta-row" style="margin-bottom:10px"><input id="psearch" type="search" placeholder="Buscar producto…" value="${esc(search)}" style="flex:1;margin:0;min-width:160px"><button class="ta-btn" data-act="new-product">+ Nuevo producto</button></div>
${list.map(p => `<div class="ta-card"><div class="ta-prod ${p.active ? '' : 'paused'}"><img src="${esc(imgSrc(p.image))}" alt=""><div><strong>${esc(p.name)}</strong><div class="ta-muted">${esc(p.category)} · ${money(p.price)}${p.stock != null ? ' · Quedan ' + p.stock : ''}</div><div>${p.featured ? '<span class="ta-chip pend">Destacado</span> ' : ''}${p.soldOut ? '<span class="ta-chip off">Sin stock</span> ' : ''}${p.active ? '' : '<span class="ta-chip off">Oculto</span>'}</div></div>
<div style="display:flex;flex-direction:column;gap:6px"><button class="ta-btn sm" data-act="edit" data-id="${esc(p.id)}">Editar</button><button class="ta-btn soft sm" data-act="stock" data-id="${esc(p.id)}">${p.soldOut ? 'Hay stock' : 'Sin stock'}</button><button class="ta-btn soft sm" data-act="toggle" data-id="${esc(p.id)}">${p.active ? 'Ocultar' : 'Mostrar'}</button></div></div></div>`).join('') || '<div class="ta-card ta-muted" style="text-align:center;padding:24px">No hay productos.</div>'}`;
  }
  function productForm(p) {
    const isNew = !data.products.some(x => x.id === p.id);
    return `<form class="ta-card" data-form="product"><h2 class="ta-h" style="margin-top:0">${isNew ? 'Nuevo producto' : 'Editar producto'}</h2>
<label>Nombre<input name="name" type="text" maxlength="80" required value="${esc(p.name)}"></label>
<div class="ta-grid"><label>Categoría<select name="category">${CATS.map(c => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
<label>Precio ($)<input name="price" type="number" min="1" step="1" inputmode="numeric" required value="${p.price || ''}"></label></div>
<label>Descripción corta<textarea name="description" maxlength="300">${esc(p.description)}</textarea></label>
<label>Foto</label><div class="ta-grid3">${BUILTIN.map(k => `<button type="button" class="ta-photo ${p.image === k ? 'on' : ''}" data-act="pick-photo" data-key="${k}" aria-label="Foto ${k}"><img src="${esc(imgSrc(k))}" alt=""></button>`).join('')}
${String(p.image).startsWith('data:') || String(p.image).startsWith('/api/') ? `<button type="button" class="ta-photo on" aria-label="Foto actual"><img src="${esc(imgSrc(p.image))}" alt=""></button>` : ''}</div>
<label>…o subí una foto propia<input id="photoFile" type="file" accept="image/*"></label>
<div class="ta-check"><input id="f_feat" name="featured" type="checkbox" ${p.featured ? 'checked' : ''}><label for="f_feat" style="margin:0">Destacado (aparece en la portada, hasta 8)</label></div>
<label>Cantidad en stock (dejalo vacío si no querés controlarlo)<input name="stock" type="number" min="0" step="1" inputmode="numeric" value="${p.stock ?? ''}"></label>
<p class="ta-note" style="margin:0 0 6px">Si cargás una cantidad, baja sola con cada pedido y al llegar a 0 queda “Sin stock”. Si se cancela un pedido, se devuelve.</p>
<div class="ta-check"><input id="f_so" name="soldOut" type="checkbox" ${p.soldOut ? 'checked' : ''}><label for="f_so" style="margin:0">Sin stock (se ve gris en la tienda y no se puede pedir)</label></div>
<div class="ta-check"><input id="f_act" name="active" type="checkbox" ${p.active ? 'checked' : ''}><label for="f_act" style="margin:0">Visible en la tienda (destildalo para ocultar la tarjeta)</label></div>
<div class="ta-row" style="margin-top:16px"><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar'}</button><button class="ta-btn soft" type="button" data-act="cancel-edit">Cancelar</button></div>
${isNew ? '' : `<button class="ta-btn danger sm" type="button" data-act="delete" data-id="${esc(p.id)}">${p.__del ? '¿Seguro? Tocá de nuevo' : 'Eliminar'}</button>`}</div></form>`;
  }

  /* Horario */
  function scheduleView() {
    const s = data.settings;
    return `<form data-form="hours"><div class="ta-card"><h2 class="ta-h" style="margin-top:0">Estado de la tienda</h2>
<div class="ta-seg">${[['auto', 'Automático (según horario)'], ['open', 'Abierto ahora'], ['closed', 'Cerrado ahora']].map(([v, t]) => `<label><input type="radio" name="status" value="${v}" ${s.status === v ? 'checked' : ''}>${t}</label>`).join('')}</div>
<label>Aviso para los clientes (opcional, se muestra arriba en la tienda)<input name="notice" type="text" maxlength="140" value="${esc(s.notice)}" placeholder="Ej: Hoy cerramos a las 22"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Horario semanal</h2><p class="ta-muted">Si el cierre es menor que la apertura, cierra al día siguiente (ej. 08:00 a 02:00).</p>
${DAY_ORDER.map(d => { const w = s.hours[d]; return `<div class="ta-day"><div class="ta-check" style="margin:0"><input type="checkbox" id="d${d}" data-day="${d}" ${w ? 'checked' : ''}><label for="d${d}" style="margin:0">${DAY_NAMES[d]}</label></div>
<div class="ta-times">${w ? `<input type="time" name="o${d}" value="${hhmm(w[0])}" required><span>a</span><input type="time" name="c${d}" value="${hhmm(w[1])}" required>` : '<span class="ta-muted">Cerrado</span>'}</div></div>`; }).join('')}
<div class="ta-check"><input id="hconf" type="checkbox" name="hoursConfirmed" ${s.hoursConfirmed ? 'checked' : ''}><label for="hconf" style="margin:0">Este es el horario real (quita el cartel “horario de ejemplo”)</label></div></div>
<div class="ta-save"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar horario'}</button></div></form>`;
  }

  /* Promociones */
  function promosView() {
    const b = data.settings.banners;
    return `<form data-form="promos"><div class="ta-card"><h2 class="ta-h" style="margin-top:0">Banner de combos</h2><label>Título<input name="t0" type="text" maxlength="40" value="${esc(b[0].title)}"></label><label>Texto<input name="p0" type="text" maxlength="120" value="${esc(b[0].text)}"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Banner de envíos y avisos</h2><label>Título<input name="t1" type="text" maxlength="40" value="${esc(b[1].title)}"></label><label>Texto<input name="p1" type="text" maxlength="120" value="${esc(b[1].text)}"></label>
<p class="ta-muted" style="margin-top:8px">El botón de este banner abre un WhatsApp al local para consultar las ofertas.</p></div>
<div class="ta-save"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar promociones'}</button></div></form>`;
  }

  /* Ofertas */
  function readOffers() {
    const f = root.querySelector('form[data-form=offers]'); if (!f || !offerDraft) return;
    offerDraft = offerDraft.map((o, i) => ({ title: f.elements['t' + i].value, text: f.elements['x' + i].value, price: f.elements['p' + i].value, until: f.elements['u' + i].value, image: o.image || '' }));
  }
  function offersView() {
    if (!offerDraft) offerDraft = (data.settings.offers || []).map(o => ({ ...o, price: o.price ?? '', image: o.image || '' }));
    const today = new Date(), iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    return `<form data-form="offers"><div class="ta-card"><h2 class="ta-h" style="margin-top:0">Ofertas</h2><p class="ta-muted">Aparecen en la tienda con un cartel destacado y se ocultan solas cuando pasa la fecha de vencimiento. Hasta 6.</p></div>
${offerDraft.map((o, i) => `<div class="ta-card"><div class="ta-row"><strong>Oferta ${i + 1}</strong>${o.until && o.until < iso ? '<span class="ta-chip off">Vencida</span>' : ''}<button class="ta-btn danger sm" type="button" data-act="offer-del" data-i="${i}">Quitar</button></div>
<div class="ta-row" style="margin-top:10px;align-items:flex-start">${o.image ? `<img src="${esc(imgSrc(o.image))}" alt="" style="width:120px;height:75px;object-fit:cover;border-radius:10px">` : '<div class="ta-muted" style="width:120px;height:75px;border:1px dashed var(--line);border-radius:10px;display:grid;place-items:center;font-size:12px">Sin foto</div>'}
<div style="flex:1;min-width:180px"><label style="margin-top:0">Foto de la oferta (opcional)<input type="file" accept="image/*" data-offer-photo="${i}"></label>${o.image ? `<button class="ta-btn soft sm" type="button" data-act="offer-nophoto" data-i="${i}" style="margin-top:6px">Quitar foto</button>` : ''}</div></div>
<div class="ta-muted" style="margin-top:8px">O elegí una foto de la tienda:</div><div style="display:flex;gap:6px;overflow-x:auto;padding:6px 0">${BUILTIN.map(k => `<button type="button" class="ta-photo ${o.image === k ? 'on' : ''}" data-act="offer-pick" data-i="${i}" data-key="${k}" aria-label="Foto ${k}" style="flex:none;width:64px"><img src="${esc(imgSrc(k))}" alt=""></button>`).join('')}</div>
<label>Título<input name="t${i}" type="text" maxlength="60" required value="${esc(o.title)}" placeholder="Ej: Pan dulce + milanesas"></label>
<label>Detalle<input name="x${i}" type="text" maxlength="140" value="${esc(o.text)}" placeholder="Ej: Combo para llevar"></label>
<div class="ta-grid"><label>Precio ($, opcional)<input name="p${i}" type="number" min="1" step="1" inputmode="numeric" value="${esc(o.price)}"></label>
<label>Válida hasta (opcional)<input name="u${i}" type="date" value="${esc(o.until)}"></label></div></div>`).join('')}
${offerDraft.length < 6 ? '<button class="ta-btn soft" type="button" data-act="offer-add" style="margin-bottom:10px">+ Agregar oferta</button>' : ''}
<div class="ta-save"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar ofertas'}</button></div></form>`;
  }

  /* Configuración */
  function configView() {
    const s = data.settings;
    return pushCard() + `<form data-form="config"><div class="ta-card"><h2 class="ta-h" style="margin-top:0">Datos del comercio</h2>
<label>WhatsApp del local (con código de país, solo números)<input name="phone" type="tel" inputmode="numeric" value="${esc(s.phone)}" required></label>
<label>Dirección<input name="address" type="text" maxlength="150" value="${esc(s.address)}"></label>
<label>Instagram (sin @)<input name="instagram" type="text" maxlength="40" value="${esc(s.instagram)}"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Transferencia bancaria</h2>
<p class="ta-note" style="margin:0 0 8px">Si cargás el alias o el CBU, el cliente puede elegir pagar por transferencia y ve estos datos. Si lo dejás vacío, solo se ofrece efectivo.</p>
<label>Alias<input name="tr_alias" type="text" maxlength="40" autocapitalize="none" value="${esc((s.transfer || {}).alias)}"></label>
<label>CBU o CVU (22 números)<input name="tr_cbu" type="text" inputmode="numeric" maxlength="30" value="${esc((s.transfer || {}).cbu)}"></label>
<label>Titular<input name="tr_holder" type="text" maxlength="80" value="${esc((s.transfer || {}).holder)}"></label>
<label>Banco o billetera<input name="tr_bank" type="text" maxlength="60" value="${esc((s.transfer || {}).bank)}"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Envíos a domicilio</h2>
${(() => { const m = s.delivery === false ? 'none' : (s.freeShip ? 'free' : 'paid'); const r = (v, t, d) => `<label style="display:flex;gap:10px;align-items:flex-start;margin:0 0 10px;font-weight:700"><input type="radio" name="shipMode" value="${v}" ${m === v ? 'checked' : ''} style="margin-top:4px"><span>${t}<span class="ta-muted" style="display:block;font-weight:400">${d}</span></span></label>`; return r('none', 'No hago envíos', 'La tienda ofrece solo “Retiro en el local”. La opción de envío desaparece.') + r('free', 'Envío sin cargo', 'El cliente puede pedir envío y no paga nada. No se piden zonas.') + r('paid', 'Envío con cargo', 'El cliente elige envío y paga según su zona (o el costo único si no cargás zonas).'); })()}
<p class="ta-note" style="margin:0 0 8px">Lo que cargues abajo se guarda aunque elijas “No hago envíos” o “sin cargo”: no hace falta borrarlo.</p>
<p class="ta-note" style="margin:0 0 8px"><strong>Zonas (para “con cargo”):</strong> una por línea, con el precio después de los dos puntos. Ejemplo: <em>Centro: 1500</em>. Sin precio = “a confirmar”; con 0 = sin cargo.</p>
<textarea name="zones_txt" rows="5" placeholder="Centro: 1500&#10;Zona alta: 2500&#10;Andorra: 4000">${esc((s.zones || []).map(z => z.name + ': ' + (z.fee ?? '')).join('\n'))}</textarea>
<label>Costo de envío único ($) — se usa si no cargás zonas; vacío = a confirmar en cada pedido<input name="deliveryFee" type="number" min="0" step="50" inputmode="numeric" value="${s.deliveryFee ?? ''}"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Cupones de descuento</h2>
<p class="ta-note" style="margin:0 0 8px">Escribí el código y elegí el porcentaje. El descuento se aplica a los productos (no al envío). Con la X quitás un cupón.</p>
<div id="couponRows">${(s.coupons || []).map(couponRow).join('')}</div>
<button type="button" class="ta-btn soft sm" data-act="coupon-add" style="margin-top:6px">+ Agregar cupón</button></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Club de sellos</h2>
<div class="ta-check"><input id="club_en" type="checkbox" name="club_en" ${(s.club || {}).enabled ? 'checked' : ''}><label for="club_en" style="margin:0">Activar tarjeta de sellos (1 sello por pedido entregado)</label></div>
<label>Sellos para ganar el premio<input name="club_goal" type="number" min="2" max="30" inputmode="numeric" value="${(s.club || {}).goal || 8}"></label>
<label>Premio<input name="club_reward" type="text" maxlength="100" placeholder="Ej: una gaseosa de 1,5 L de regalo" value="${esc((s.club || {}).reward)}"></label></div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Pedidos</h2>
<div class="ta-check"><input id="wao" type="checkbox" name="whatsappOrders" ${s.whatsappOrders !== false ? 'checked' : ''}><label for="wao" style="margin:0">Ofrecer al cliente avisar el pedido también por WhatsApp</label></div></div>
<div class="ta-save"><button class="ta-btn" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Guardando…' : 'Guardar configuración'}</button></div></form>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Consultar sellos de un cliente</h2>
<label>WhatsApp del cliente<input id="clubPh" type="tel" inputmode="tel" maxlength="20" placeholder="Ej: 2901 123456" value="${esc(clubPhone)}"></label>
<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="ta-btn soft" type="button" data-act="club-look">Ver sellos</button><button class="ta-btn green" type="button" data-act="club-redeem">Canjear premio</button></div>
${clubRes ? `<p style="margin:10px 0 0"><strong>${esc(clubRes)}</strong></p>` : ''}</div>
<div class="ta-card"><h2 class="ta-h" style="margin-top:0">Compartir la tienda</h2>
<p class="ta-note" style="margin:0 0 8px">Imprimí el código QR y pegalo en el mostrador, en las bolsas o en el vidrio: el cliente lo escanea y pide.</p>
<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div style="width:150px;height:150px;flex:none;background:#fff;border-radius:10px;padding:4px">${QR_SVG}</div>
<div style="flex:1;min-width:180px"><div class="ta-muted" style="word-break:break-all">${STORE_URL}</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="ta-btn sm" type="button" data-act="share-copy">Copiar enlace</button><a class="ta-btn green sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent('Mirá la tienda de Tadeo Minimarket y pedí por WhatsApp: ' + STORE_URL)}">Mandar por WhatsApp</a><button class="ta-btn soft sm" type="button" data-act="qr-download">Descargar QR</button><button class="ta-btn soft sm" type="button" data-act="qr-print">Imprimir cartel</button></div></div></div></div>
<form class="ta-card" data-form="password"><h2 class="ta-h" style="margin-top:0">Cambiar contraseña</h2>
<label>Contraseña actual<input name="current" type="password" autocomplete="current-password" required></label>
<label>Nueva contraseña (mínimo 8 caracteres)<input name="next" type="password" autocomplete="new-password" minlength="8" required></label>
<div style="margin-top:12px"><button class="ta-btn soft" type="submit">Cambiar contraseña</button></div></form>`;
  }

  function render() {
    if (!root) return;
    const keep = root.scrollTop;
    if (token && !data && booting) { root.innerHTML = '<div class="ta-wrap" style="text-align:center;padding-top:30vh"><p class="ta-muted">Cargando panel…</p></div>'; }
    else if (!token || !data) { root.innerHTML = loginView(); }
    else {
      const body = tab === 'pedidos' ? ordersView() : tab === 'productos' ? productsView() : tab === 'horario' ? scheduleView() : tab === 'ofertas' ? offersView() : tab === 'promos' ? promosView() : configView();
      const active = document.activeElement && document.activeElement.id;
      root.innerHTML = shell(body);
      if (active === 'psearch') { const el = root.querySelector('#psearch'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
    }
    root.scrollTop = keep;
  }

  /* ---------- Acciones ---------- */
  async function loadAll() {
    const [cat, ord] = await Promise.all([call('admin/catalog'), call('admin/orders')]);
    data = cat; orders = ord; checkNew();
  }
  function checkNew() {
    const ids = orders.pending.filter(o => o.status === 'pendiente').map(o => o.id);
    if (seen && ids.some(id => !seen.has(id))) { beep(); notify('¡Llegó un pedido nuevo!'); }
    seen = new Set(ids);
  }
  function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.setValueAtTime(.18, c.currentTime); o.start(); o.stop(c.currentTime + .25); setTimeout(() => c.close(), 400); } catch (e) {} }
  async function poll() {
    if (!token || !data || !root || root.hidden || document.hidden) return;
    try {
      const o = await call('admin/orders'), sig = JSON.stringify(o);
      if (sig === pollSig) return;
      pollSig = sig; orders = o; checkNew();
      if (tab === 'pedidos' && !confirming) render();
      else { const n = orders.pending.filter(x => x.status === 'pendiente').length, t = root.querySelector('[data-tab=pedidos]'); if (t) { let d = t.querySelector('.ta-dot'); if (n && !d) { d = document.createElement('span'); d.className = 'ta-dot'; t.appendChild(d); } if (d) { n ? d.textContent = n : d.remove(); } } }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  async function save(fn, okMsg) {
    busy = true; notify(''); render();
    try { await fn(); notify(okMsg); dirtyStore = true; } catch (e) { notify(e.message, true); }
    busy = false; render();
  }
  const settingsCall = s => call('admin/settings', 'PUT', { settings: s }).then(d => { data = d; });

  async function onSubmit(f) {
    const kind = f.id === 'loginForm' ? 'login' : f.dataset.form;
    const fd = new FormData(f);
    if (kind === 'login') {
      busy = true; loginError = ''; render();
      try { const r = await call('login', 'POST', { password: f.querySelector('#pw').value }); setToken(r.token); try { localStorage.setItem('tadeo-yo', '1'); } catch (e) {} await loadAll(); tab = 'pedidos'; notify(''); pushCheck(); }
      catch (e) { loginError = e.message; setToken(null); data = null; }
      busy = false; render(); return;
    }
    if (kind === 'confirm') {
      const id = Number(f.dataset.id);
      return save(async () => { await call('admin/order/' + id, 'PUT', { status: 'confirmado', delivery: fd.get('delivery'), eta: fd.get('eta') }); confirming = null; orders = await call('admin/orders'); }, 'Pedido confirmado. Tocá “Avisar por WhatsApp” para escribirle al cliente.');
    }
    if (kind === 'product') {
      const p = { ...editing, name: fd.get('name'), category: fd.get('category'), price: fd.get('price'), description: fd.get('description'), featured: fd.has('featured'), active: fd.has('active'), soldOut: fd.has('soldOut'), stock: fd.get('stock') };
      return save(async () => { data = await call('admin/product', 'PUT', { product: p }); editing = null; }, 'Producto guardado.');
    }
    if (kind === 'hours') {
      const hours = [];
      for (let d = 0; d < 7; d++) {
        if (!f.querySelector('#d' + d).checked) { hours[d] = null; continue; }
        const o = toMin(fd.get('o' + d)), c = toMin(fd.get('c' + d));
        if (o === null || c === null) { notify('Completá la hora de apertura y cierre de ' + DAY_NAMES[d] + '.', true); return render(); }
        hours[d] = [o, c <= o ? c + 1440 : c];
      }
      return save(() => settingsCall({ hours, status: fd.get('status'), notice: fd.get('notice'), hoursConfirmed: fd.has('hoursConfirmed') }), 'Horario guardado.');
    }
    if (kind === 'offers') {
      readOffers();
      return save(async () => { await settingsCall({ offers: offerDraft.map(o => ({ title: o.title, text: o.text, price: o.price === '' ? null : o.price, until: o.until, image: o.image || '' })) }); offerDraft = null; }, 'Ofertas guardadas. Ya se ven en la tienda.');
    }
    if (kind === 'promos') {
      return save(() => settingsCall({ banners: [{ title: fd.get('t0'), text: fd.get('p0') }, { title: fd.get('t1'), text: fd.get('p1') }] }), 'Promociones guardadas.');
    }
    if (kind === 'config') {
      return save(() => settingsCall({ phone: fd.get('phone'), address: fd.get('address'), instagram: fd.get('instagram'), deliveryFee: fd.get('deliveryFee'), whatsappOrders: fd.has('whatsappOrders'), freeShip: fd.get('shipMode') === 'free', delivery: fd.get('shipMode') !== 'none', zones: String(fd.get('zones_txt') || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const i = l.lastIndexOf(':'); return i < 0 ? { name: l, fee: null } : { name: l.slice(0, i).trim(), fee: l.slice(i + 1).replace(/[^0-9]/g, '') === '' ? null : Number(l.slice(i + 1).replace(/[^0-9]/g, '')) }; }), coupons: fd.getAll('cp_code').map((c, i) => ({ code: String(c).trim(), percent: Number(fd.getAll('cp_pct')[i]) })).filter(c => c.code), club: { enabled: fd.has('club_en'), goal: fd.get('club_goal'), reward: fd.get('club_reward') }, transfer: { alias: fd.get('tr_alias'), cbu: fd.get('tr_cbu'), holder: fd.get('tr_holder'), bank: fd.get('tr_bank') } }), 'Configuración guardada.');
    }
    if (kind === 'password') {
      return save(async () => { await call('admin/password', 'POST', { current: fd.get('current'), next: fd.get('next') }); }, 'Contraseña cambiada.');
    }
  }

  async function onChange(e) {
    const t = e.target;
    if (t.dataset && t.dataset.offerPhoto !== undefined && t.files[0]) {
      try { readOffers(); const i = Number(t.dataset.offerPhoto); offerDraft[i].image = await shrink(t.files[0]); render(); } catch (err) { notify(err.message, true); render(); }
    }
    if (t.id === 'photoFile' && t.files[0]) {
      try { editing.image = await shrink(t.files[0]); syncForm(); render(); } catch (err) { notify(err.message, true); render(); }
    }
    if (t.dataset && t.dataset.day !== undefined) { syncForm(); const d = +t.dataset.day; data.settings.hours[d] = t.checked ? [480, 1560] : null; render(); }
  }
  // conserva lo escrito en el formulario de producto/horario al re-dibujar
  function syncForm() {
    const f = root.querySelector('form[data-form=product]');
    if (f && editing) { const fd = new FormData(f); Object.assign(editing, { name: fd.get('name'), category: fd.get('category'), price: fd.get('price'), description: fd.get('description'), featured: fd.has('featured'), active: fd.has('active'), soldOut: fd.has('soldOut'), stock: fd.get('stock') }); }
  }
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const max = 900, k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let out = c.toDataURL('image/webp', .82); if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', .82);
        out.length > 1_900_000 ? reject(Error('La foto es muy pesada. Probá con otra.')) : resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(Error('No se pudo leer la foto.')); };
      img.src = url;
    });
  }

  async function onClick(e) {
    const tabBtn = e.target.closest('[data-tab]'); if (tabBtn) { tab = tabBtn.dataset.tab; offerDraft = null; editing = null; confirming = null; notify(''); render(); return; }
    const v = e.target.closest('[data-view]'); if (v) { view = v.dataset.view; render(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'share-copy') { try { await navigator.clipboard.writeText(STORE_URL); notify('Enlace copiado.'); } catch (x) { notify(STORE_URL); } render(); return; }
    if (act === 'qr-download') { const blob = new Blob([QR_SVG.replace('<svg ', '<svg width="600" height="600" ')], { type: 'image/svg+xml' }), u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = 'Tadeo-QR-tienda.svg'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); return; }
    if (act === 'qr-print') { const w = window.open('', '_blank'); if (!w) { notify('El navegador bloqueó la ventana. Permitila e intentá de nuevo.', true); render(); return; } w.document.write('<!doctype html><title>Cartel QR</title><body style="font-family:Arial,sans-serif;text-align:center;margin:0;padding:40px"><h1 style="font-size:54px;margin:0 0 6px">Tadeo Minimarket</h1><p style="font-size:26px;margin:0 0 24px">Escaneá y pedí desde tu celular</p><div style="width:420px;height:420px;margin:0 auto">' + QR_SVG + '</div><p style="font-size:20px;margin-top:20px">' + STORE_URL.replace(/^https:\/\//, '') + '</p><script>onload=function(){print()}<\/script>'); w.document.close(); return; }
    if (act === 'club-look' || act === 'club-redeem') {
      clubPhone = (root.querySelector('#clubPh') || {}).value || '';
      try {
        if (act === 'club-look') { const r = await call('admin/club?phone=' + encodeURIComponent(clubPhone)); clubRes = r.stamps + ' de ' + r.goal + ' sellos' + (r.stamps >= r.goal ? ' · ¡Premio disponible!' : ''); }
        else { const r = await call('admin/club/redeem', 'POST', { phone: clubPhone }); clubRes = 'Premio canjeado. Le quedan ' + r.stamps + ' sellos.'; }
      } catch (x) { clubRes = x.message; }
      render(); return;
    }
    if (act === 'client-wa' || act === 'client-copy') { const t = clientMsg(); if (act === 'client-copy') { try { await navigator.clipboard.writeText(t); notify('Mensaje copiado.'); } catch (x) { notify(t); } render(); } else window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank', 'noopener,noreferrer'); return; }
    if (act === 'report-wa' || act === 'report-copy') { const t = reportText(); if (act === 'report-copy') { try { await navigator.clipboard.writeText(t); notify('Resumen copiado.'); } catch (x) { notify(t); } render(); } else window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank', 'noopener'); return; }
    if (act === 'close') { return; }                       // el enlace cambia el hash y el tablero se cierra solo
    if (act === 'logout') { try { await call('logout', 'POST', {}); } catch (x) {} setToken(null); data = null; notify(''); render(); return; }
    if (act === 'reload-orders') { try { orders = await call('admin/orders'); checkNew(); } catch (x) { notify(x.message, true); } render(); return; }
    if (act === 'push-on') return save(pushEnable, 'Avisos activados. Te mandamos uno de prueba en unos segundos.').then(() => call('admin/push/test', 'POST', {}).catch(() => {}));
    if (act === 'push-off') return save(pushDisable, 'Avisos desactivados en este dispositivo.');
    if (act === 'push-test') return save(async () => { const r = await call('admin/push/test', 'POST', {}); if (!r.sent) throw Error('No se pudo enviar. Probá desactivar y activar de nuevo.'); }, 'Aviso de prueba enviado.');
    if (act === 'offer-add') { readOffers(); offerDraft.push({ title: '', text: '', price: '', until: '', image: '' }); render(); return; }
    if (act === 'offer-pick') { readOffers(); offerDraft[Number(b.dataset.i)].image = b.dataset.key; render(); return; }
    if (act === 'offer-nophoto') { readOffers(); offerDraft[Number(b.dataset.i)].image = ''; render(); return; }
    if (act === 'offer-del') { readOffers(); offerDraft.splice(Number(b.dataset.i), 1); render(); return; }
    if (act === 'coupon-add') { const box = root.querySelector('#couponRows'); if (box.children.length >= 10) { return; } box.insertAdjacentHTML('beforeend', couponRow(null)); const inp = box.lastElementChild.querySelector('input'); inp && inp.focus(); return; }
    if (act === 'coupon-del') { b.closest('.ta-crow').remove(); return; }
    if (act === 'toggle-delivery') { const next = data.settings.delivery === false; return save(() => settingsCall({ delivery: next }), next ? 'Envíos activados.' : 'Envíos desactivados: la tienda ofrece solo retiro.'); }
    if (act === 'confirm') { confirming = Number(id); render(); return; }
    if (act === 'cancel-confirm') { confirming = null; render(); return; }
    if (act === 'order') { return save(async () => { await call('admin/order/' + id, 'PUT', { status: b.dataset.status }); orders = await call('admin/orders'); }, 'Pedido actualizado.'); }
    if (act === 'new-product') { editing = { id: 'p' + Date.now().toString(36), name: '', category: CATS[0], price: '', description: '', image: 'combo1', featured: false, active: true }; notify(''); render(); return; }
    if (act === 'edit') { editing = { ...data.products.find(p => p.id === id) }; notify(''); render(); return; }
    if (act === 'cancel-edit') { editing = null; render(); return; }
    if (act === 'pick-photo') { syncForm(); editing.image = b.dataset.key; render(); return; }
    if (act === 'stock') { const p = data.products.find(x => x.id === id); return save(async () => { data = await call('admin/product', 'PUT', { product: { ...p, soldOut: !p.soldOut } }); }, p.soldOut ? 'Producto otra vez con stock.' : 'Producto marcado sin stock: se ve gris y no se puede pedir.'); }
    if (act === 'toggle') { const p = data.products.find(x => x.id === id); return save(async () => { data = await call('admin/product', 'PUT', { product: { ...p, active: !p.active } }); }, p.active ? 'Producto oculto de la tienda.' : 'Producto visible de nuevo.'); }
    if (act === 'delete') {
      if (!editing.__del) { syncForm(); editing.__del = true; render(); return; }
      return save(async () => { data = await call('admin/product/' + encodeURIComponent(id), 'DELETE'); editing = null; }, 'Producto eliminado.');
    }
  }

  /* ---------- API pública ---------- */
  async function open() {
    mount(); root.hidden = false; document.body.style.overflow = 'hidden';
    loginError = ''; booting = !!token && !data; render();
    if (token) { try { await loadAll(); } catch (e) { data = null; } booting = false; render(); pushCheck(); }
    clearInterval(timer); timer = setInterval(poll, 10000);
  }
  function close() {
    if (!root || root.hidden) return;
    root.hidden = true; document.body.style.overflow = ''; clearInterval(timer);
    editing = null; confirming = null; notify('');
    if (dirtyStore && window.TraktorStore) { dirtyStore = false; window.TraktorStore.reload(); }
  }
  window.TraktorAdmin = { open, close };
})();

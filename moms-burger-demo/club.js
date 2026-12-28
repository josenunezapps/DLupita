// Club Mom’s: tarjeta de sellos integrada en la tienda y en el panel (motor de Zenix Club).
// Usa las variables globales de la tienda (data, cart, draft, API, modal, toast, money, e, $) y del panel (api, admin).
(function momsClub() {
  const TK = 'moms-club', RK = 'moms-ref';
  const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
  const STORE = (API || location.origin) + (API ? '/' : location.pathname.replace(/\/panel\/?$/, '/'));
  const cfg = () => ({ enabled: true, goal: 8, reward: 'Una hamburguesa simple de regalo', minOrder: 0, refBonus: 1, ...(data.settings.club || {}) });
  const on = () => cfg().enabled !== false;
  let card = null, useReward = false;

  // ---------- estilos ----------
  const st = document.createElement('style');
  st.textContent = `
  .club-chip{position:fixed;left:12px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:20;display:flex;align-items:center;gap:8px;padding:9px 14px 9px 10px;border-radius:30px;border:1px solid #ffc35a66;background:linear-gradient(135deg,#2a1d12,#120d0a);color:#ffedc9;font-weight:800;font-size:13px;box-shadow:0 8px 24px #000a;cursor:pointer}
  .club-chip b{color:#ffc35a}.club-chip.ready{border-color:#ffc35a;animation:clubGlow 2s ease-in-out infinite}
  @keyframes clubGlow{50%{box-shadow:0 0 0 6px #ffc35a22,0 8px 24px #000a}}
  .club-card{position:relative;overflow:hidden;border-radius:18px;padding:18px;margin:6px 0 14px;background:radial-gradient(120% 90% at 100% 0%,#e51c1655,transparent 60%),linear-gradient(150deg,#2b1a12,#0d0b0a);border:1px solid #ffc35a44;box-shadow:0 18px 40px -20px #000}
  .club-card .ck{font-size:11px;letter-spacing:.16em;color:#ffc35a;font-weight:900}.club-card h3{margin:4px 0 12px;font-size:20px}
  .club-stamps{display:grid;grid-template-columns:repeat(auto-fill,minmax(38px,1fr));gap:8px}
  .club-stamps i{aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:19px;border:2px dashed #ffffff33;color:#ffffff44}
  .club-stamps i.on{border:2px solid #ffc35a;background:radial-gradient(#ffc35a33,#ffc35a11)}.club-stamps i.gift{border-style:solid;border-color:#e51c16}
  .club-prog{margin-top:12px;font-size:14px}.club-prog b{color:#ffc35a;font-size:18px}
  .club-box{border:1px solid #ffc35a55;background:#ffc35a12;border-radius:12px;padding:12px 14px;margin:12px 0;font-size:14px;line-height:1.45}
  .club-box label{display:flex;gap:10px;align-items:flex-start;font-weight:800;cursor:pointer}.club-box input{width:20px;height:20px;accent-color:#e51c16;margin-top:1px}
  .club-row{display:flex;gap:8px;margin-top:10px}.club-row>*{flex:1}
  .club-mini{font-size:12px;color:#c5aa97;margin:6px 0 0}
  .fa-club-tag{display:inline-block;margin-top:6px;padding:3px 9px;border-radius:20px;font-size:12px;font-weight:800;background:#ffc35a1c;color:#ffc35a;border:1px solid #ffc35a44}
  .fa-club-tag.gift{background:#e51c1622;color:#ff9b8f;border-color:#e51c1666}
  .fa-cl{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid #ffffff12}
  .fa-cl small{display:block;color:#baad9e;font-size:12px;margin-top:3px}.fa-cl .acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
  .fa-cl .acts button,.fa-cl .acts a{padding:8px 10px;font-size:12px;border-radius:9px;text-decoration:none;font-weight:800}
  .fa-dots{display:flex;gap:3px;margin-top:6px;flex-wrap:wrap}.fa-dots i{width:10px;height:10px;border-radius:50%;background:#ffffff22}.fa-dots i.on{background:#ffc35a}
  .fa-ckpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.fa-ckpis div{background:#1d1a18;border-radius:12px;padding:12px}.fa-ckpis b{display:block;font-size:22px;color:#ffc35a}.fa-ckpis span{font-size:11px;color:#baad9e}
  @media(max-width:640px){.fa-ckpis{grid-template-columns:repeat(2,1fr)}}`;
  document.head.appendChild(st);

  // ---------- links: ?club=<token> abre la tarjeta, ?ref=<token> viene invitado por un amigo ----------
  let openOnLoad = false;
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('club')) { ls.set(TK, q.get('club')); openOnLoad = true; }
    if (q.get('ref') && q.get('ref') !== ls.get(TK)) ls.set(RK, q.get('ref'));
    if (q.has('club') || q.has('ref')) { q.delete('club'); q.delete('ref'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
  } catch {}

  async function loadCard() {
    const t = ls.get(TK); if (!t) { card = null; return null; }
    try {
      const r = await fetch(API + '/api/club/card/' + encodeURIComponent(t));
      if (r.status === 404) { ls.set(TK, ''); card = null; return null; }
      card = r.ok ? (await r.json()).card : card;
    } catch {}
    return card;
  }
  const stampsHtml = c => Array.from({ length: c.goal }, (_, i) => `<i class="${i < Math.min(c.stamps, c.goal) ? 'on' : ''} ${i === c.goal - 1 ? 'gift' : ''}">${i === c.goal - 1 ? '🎁' : i < c.stamps ? '🍔' : ''}</i>`).join('');
  function chip() {
    let el = document.getElementById('clubChip');
    if (location.hash === '#admin' || !card || !on()) { el?.remove(); return; }
    if (!el) { el = document.createElement('button'); el.id = 'clubChip'; el.className = 'club-chip'; el.onclick = openCard; document.body.appendChild(el); }
    el.classList.toggle('ready', card.ready);
    el.innerHTML = card.ready ? '🎁 <span><b>¡Premio listo!</b> Usalo en tu pedido</span>' : `⭐ <span>Club Mom’s <b>${card.stamps}/${card.goal}</b></span>`;
  }
  window.clubOpenCard = openCard;
  async function openCard() {
    await loadCard(); chip();
    if (!card) return;
    const c = card, left = Math.max(0, c.goal - c.stamps), invite = STORE + '?ref=' + c.token;
    modal(`<div class="club-card"><div class="ck">CLUB SMASH</div><h3>Hola, ${e(c.name.split(' ')[0])} 👋</h3><div class="club-stamps">${stampsHtml(c)}</div>
      <div class="club-prog">${c.ready ? `🎁 <b>¡Completaste la tarjeta!</b><br>Tu premio: ${e(c.reward)}. Marcalo en tu próximo pedido.` : `<b>${c.stamps}</b> de ${c.goal} sellos · te ${left === 1 ? 'falta' : 'faltan'} ${left} para: ${e(c.reward)}`}</div></div>
      <p class="muted">Sumás 1 sello por cada pedido cobrado${c.minOrder ? ` desde ${money(c.minOrder)}` : ''}. Pedidos hechos: ${c.visits} · premios: ${c.redeemed}</p>
      ${c.refBonus ? `<div class="club-box">🤝 <b>Invitá a un amigo:</b> cuando reciba su primer pedido, ganan <b>+${c.refBonus}</b> ${c.refBonus === 1 ? 'sello' : 'sellos'} los dos.<div class="club-row"><button class="red" onclick="clubInvite()">Invitar</button></div></div>` : ''}
      ${c.review ? `<a class="dark full btnlink" href="${e(c.review)}" target="_blank" rel="noopener">⭐ Dejanos tu reseña en Google</a>` : ''}
      <button class="red full" onclick="closeModal();location.hash='#menu'">${c.ready ? 'Pedir y usar mi premio' : 'Hacer un pedido'}</button>`);
    window.clubInvite = async () => {
      const text = `Pedí en Mom’s Burger con mi link 🍔 y cuando te llegue el primer pedido ganamos un sello los dos en el club:`;
      if (navigator.share) { try { await navigator.share({ title: 'Mom’s Burger', text, url: invite }); } catch {} }
      else open('https://api.whatsapp.com/send?text=' + encodeURIComponent(text + '\n' + invite), '_blank', 'noopener');
    };
  }

  // ---------- tienda: checkout, pedido y mensaje ----------
  const origCheckout = checkout;
  checkout = function () {
    origCheckout.apply(this, arguments);
    if (!on()) return;
    useReward = false;
    const box = document.createElement('div'); box.className = 'club-box'; box.id = 'clubCk';
    const c = cfg();
    if (card?.ready) box.innerHTML = `<label><input type="checkbox" id="clubUse" onchange="clubToggle(this.checked)"> <span>🎁 Usar mi premio del club<br><small class="muted">${e(card.reward)} · sin cargo en este pedido</small></span></label>`;
    else box.innerHTML = `⭐ <b>Club Mom’s:</b> al cobrar este pedido ${card ? `sumás 1 sello (vas ${card.stamps}/${card.goal})` : `empezás tu tarjeta de sellos`}${c.minOrder ? ` si supera ${money(c.minOrder)}` : ''}. Con ${c.goal} te llevás: ${e(c.reward)}.`;
    const tot = $('#ckTotals'); tot?.parentNode.insertBefore(box, tot);
  };
  window.clubToggle = v => { useReward = v; };
  window.clubExtra = () => on() ? { clubToken: ls.get(TK) || undefined, useReward: useReward || undefined, ref: ls.get(RK) || undefined } : {};
  window.clubWaLine = () => useReward && card ? `\n🎁 Uso mi premio del club: ${card.reward}` : '';
  window.clubAfterOrder = async order => {
    const c = order?.club; useReward = false;
    if (!c) return;
    if (c.token) ls.set(TK, c.token);
    if (c.isNew) ls.set(RK, '');
    await loadCard(); chip();
    const panel = document.querySelector('#overlay .panel'); if (!panel) return;
    const box = document.createElement('div'); box.className = 'club-box';
    box.innerHTML = c.rewardUsed ? `🎁 <b>¡Usaste tu premio del club!</b> Va sin cargo en este pedido.`
      : `⭐ <b>Club Mom’s:</b> cuando el local cobre tu pedido se suma tu sello${c.minOrder ? ` (pedidos desde ${money(c.minOrder)})` : ''}.${card ? ` Vas ${card.stamps}/${card.goal}.` : ''}`;
    if (card) { const b = document.createElement('button'); b.className = 'dark full'; b.textContent = 'Ver mi tarjeta del club'; b.onclick = openCard; box.appendChild(b); }
    const h = panel.querySelector('p.muted'); h ? h.after(box) : panel.appendChild(box);
  };

  // ---------- panel ----------
  window.clubOrderBadge = o => {
    if (!o.club || !on()) return '';
    const c = cfg(), gift = o.reward || o.items.some(i => i.reward);
    return `<div>${gift ? `<span class="fa-club-tag gift">🎁 Usa su premio del club (va sin cargo)</span> ` : ''}<span class="fa-club-tag">⭐ Club: ${o.club.stamps}/${c.goal}${o.club.stamps >= c.goal ? ' · ¡tiene premio!' : ''}</span></div>`;
  };
  window.clubConfirmLine = o => {
    if (!o.club || !on()) return '';
    const c = cfg(), link = STORE + '?club=' + o.club.token;
    const gift = o.reward || o.items.some(i => i.reward);
    if (gift) return `\n\n🎁 Va tu premio del club sin cargo. ¡Gracias por elegirnos siempre!`;
    if (o.paid_at) return `\n\n⭐ Ya sumaste tu sello en el Club Mom’s: vas ${o.club.stamps}/${c.goal}.\nTu tarjeta: ${link}`;
    const next = Math.min(o.club.stamps + 1, c.goal);
    return `\n\n⭐ Cuando se cobre este pedido sumás un sello en el Club Mom’s: vas a quedar en ${next}/${c.goal}.${next >= c.goal ? ` ¡Y completás la tarjeta: ${c.reward}!` : ''}\nTu tarjeta: ${link}`;
  };

  const DAY = 864e5, waNum = p => { p = String(p || '').replace(/\D/g, '').replace(/^0/, ''); return p.startsWith('54') ? p : p.length === 10 ? '549' + p : p; };
  let cdata = null, cfilter = '', cview = 'todos';
  window.clubPanel = async () => {
    const box = document.getElementById('fa-club'); if (!box) return;
    box.innerHTML = '<p class="fa-hint">Cargando club…</p>';
    try { cdata = await api('admin/club'); } catch (x) { box.innerHTML = `<p class="fa-error">${e(x.message)}</p>`; return; }
    paint();
  };
  function paint() {
    const box = document.getElementById('fa-club'); if (!box || !cdata) return;
    const c = { ...cfg(), ...cdata.club }, cs = cdata.customers, now = Date.now();
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
    const monthStamps = cdata.events.filter(x => x.type === 'stamp' && x.ts >= +m0).length, monthGifts = cdata.events.filter(x => x.type === 'redeem' && x.ts >= +m0).length;
    const back = cs.filter(x => x.visits >= 2).length;
    const lost = x => x.visits >= 2 && now - x.last > 21 * DAY && now - x.last < 150 * DAY;
    let list = cs.filter(x => (x.name + ' ' + x.phone).toLowerCase().includes(cfilter.toLowerCase()));
    if (cview === 'premio') list = list.filter(x => x.stamps >= c.goal);
    if (cview === 'recuperar') list = list.filter(lost).sort((a, b) => b.visits - a.visits);
    const prods = data.products.filter(p => p.active !== false && !['Bebidas'].includes(p.category));
    const ri = c.rewardItem ? `${c.rewardItem.id}|${c.rewardItem.variant}` : '';
    box.innerHTML = `
    <div class="fa-box"><div class="fa-row"><h3>⭐ Club de clientes</h3><span class="fa-club-tag">${c.enabled ? 'Activo' : 'Apagado'}</span></div>
      <p class="fa-hint">Cada pedido cobrado suma un sello (el local toca «💵 Cobrado» en el pedido) en la tarjeta del cliente. Con ${c.goal} sellos gana: <b>${e(c.reward)}</b>, que usa directo desde el carrito. El link de su tarjeta va en el mensaje de confirmación.</p>
      <div class="fa-ckpis"><div><b>${cs.length}</b><span>clientes en el club</span></div><div><b>${cs.length ? Math.round(back / cs.length * 100) : 0}%</b><span>volvieron a pedir</span></div><div><b>${monthStamps}</b><span>sellos este mes</span></div><div><b>${monthGifts}</b><span>premios este mes</span></div></div></div>
    <div class="fa-box"><div class="fa-seg">${[['todos', 'Todos'], ['premio', '🎁 Con premio'], ['recuperar', '💤 Para recuperar']].map(([k, t]) => `<button class="${cview === k ? 'sel' : ''}" data-cview="${k}">${t}</button>`).join('')}</div>
      <input class="fa-search" id="clubQ" placeholder="Buscar por nombre o teléfono" value="${e(cfilter)}">
      ${cview === 'recuperar' ? '<p class="fa-hint">Clientes que pedían seguido y hace más de 3 semanas que no piden. Un mensaje a tiempo los trae de vuelta.</p>' : ''}
      <div id="clubList">${list.slice(0, 200).map(x => row(x, c, lost(x))).join('') || '<p class="fa-hint" style="margin-top:12px">No hay clientes acá todavía. Se suman solos con su primer pedido.</p>'}</div>
      <details style="margin-top:12px"><summary class="fa-hint" style="cursor:pointer">+ Cargar un cliente a mano (venta en el mostrador)</summary>
        <form onsubmit="clubAdd(event)" class="club-row" style="margin-top:8px"><input id="clubN" placeholder="Nombre" required maxlength="80"><input id="clubP" placeholder="WhatsApp" required inputmode="tel"><button class="red">Agregar</button></form></details>
      <p id="clubMsg" class="fa-error"></p></div>
    <form class="fa-box" onsubmit="clubSave(event)"><h3>Ajustes del club</h3>
      <label class="field"><input type="checkbox" id="clubOn" ${c.enabled ? 'checked' : ''}> Club de clientes activo</label>
      <label class="field">Sellos para el premio<input id="clubGoal" type="number" min="3" max="20" value="${c.goal}"></label>
      <label class="field">Premio (lo que ve el cliente)<input id="clubReward" maxlength="90" value="${e(c.reward)}"></label>
      <label class="field">Producto que se agrega sin cargo al usar el premio<select id="clubItem"><option value="">— Ninguno (solo el texto del premio) —</option>${prods.flatMap(p => p.variants.map(v => `<option value="${e(p.id + '|' + v.name)}" ${ri === p.id + '|' + v.name ? 'selected' : ''}>${e(p.name)} · ${e(v.name)}</option>`)).join('')}</select></label>
      <label class="field">Monto mínimo del pedido para sumar sello (0 = todos)<input id="clubMin" type="number" min="0" step="500" value="${c.minOrder}"></label>
      <label class="field">Sellos de regalo por recomendar a un amigo (para los dos, 0 = sin referidos)<input id="clubRef" type="number" min="0" max="5" value="${c.refBonus}"></label>
      <label class="field">Link para dejar reseña en Google (opcional)<input id="clubRev" placeholder="https://g.page/r/..." value="${e(c.reviewUrl || '')}"></label>
      <label class="field">Mostrar el pedido de reseña desde el pedido n.º<input id="clubRevN" type="number" min="1" max="50" value="${c.reviewAfter}"></label>
      <button class="red full">Guardar ajustes del club</button><p id="clubSMsg" class="fa-error"></p></form>`;
    const q = document.getElementById('clubQ'); q.oninput = () => { cfilter = q.value; const l = document.getElementById('clubList'); const pos = q.selectionStart; paint(); const n = document.getElementById('clubQ'); n.focus(); n.setSelectionRange(pos, pos); void l; };
  }
  function row(x, c, isLost) {
    const days = Math.floor((Date.now() - x.last) / DAY), link = STORE + '?club=' + x.token;
    const msg = x.stamps >= c.goal ? `¡Hola ${x.name.split(' ')[0]}! 🎁 Completaste tu tarjeta del Club Mom’s: tenés ${c.reward}. Usalo en tu próximo pedido:\n${link}`
      : isLost ? `¡Hola ${x.name.split(' ')[0]}! 🍔 Hace rato que no pedís en Mom’s Burger. Vas ${x.stamps}/${c.goal} sellos en el club, te faltan ${c.goal - x.stamps} para ${c.reward}. ¿Te tentás hoy?\n${link}`
        : `¡Hola ${x.name.split(' ')[0]}! Tu tarjeta del Club Mom’s (${x.stamps}/${c.goal} sellos):\n${link}`;
    return `<div class="fa-cl"><div><b>${e(x.name)}</b><small>${e(x.phone)} · ${x.visits} ${x.visits === 1 ? 'pedido' : 'pedidos'} · último ${days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`}${x.redeemed ? ` · ${x.redeemed} 🎁` : ''}</small>
      <div class="fa-dots">${Array.from({ length: c.goal }, (_, i) => `<i class="${i < Math.min(x.stamps, c.goal) ? 'on' : ''}"></i>`).join('')}${x.stamps > c.goal ? `<small>+${x.stamps - c.goal}</small>` : ''}</div></div>
      <div class="acts"><button class="dark" data-cact="stamp" data-cid="${x.id}">+1 sello</button>${x.stamps >= c.goal ? `<button class="red" data-cact="redeem" data-cid="${x.id}">Canjear 🎁</button>` : ''}<a class="dark" href="https://api.whatsapp.com/send?phone=${waNum(x.phone)}&text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp</a></div></div>`;
  }
  async function act(action, cid, extra = {}) {
    const msg = document.getElementById('clubMsg');
    try {
      const r = await api('admin/club', 'POST', { action, cid, ...extra });
      const i = cdata.customers.findIndex(x => x.id === r.customer?.id);
      if (i >= 0) cdata.customers[i] = { ...cdata.customers[i], ...r.customer }; else if (r.customer?.id) cdata.customers.unshift(r.customer);
      if (action === 'stamp' || action === 'redeem') cdata.events.unshift({ type: action, ts: Date.now() });
      paint();
      if (action !== 'undo' && action !== 'add' && typeof toast === 'function') toast(action === 'stamp' ? '✓ Sello sumado' : '🎁 Premio canjeado');
      if (action === 'stamp' || action === 'redeem') showUndo(cid);
      return r;
    } catch (x) { if (msg) msg.textContent = x.message; }
  }
  function showUndo(cid) {
    const m = document.getElementById('clubMsg'); if (!m) return;
    m.innerHTML = `Listo. <button class="dark" style="padding:6px 10px;margin-left:6px" id="clubUndo">Deshacer</button>`;
    document.getElementById('clubUndo').onclick = async () => { await act('undo', cid); cdata = await api('admin/club'); paint(); };
  }
  window.clubAdd = async ev => { ev.preventDefault(); const r = await act('add', null, { name: document.getElementById('clubN').value, phone: document.getElementById('clubP').value }); if (r && typeof toast === 'function') toast('✓ Cliente agregado'); };
  window.clubSave = async ev => {
    ev.preventDefault(); const b = ev.target.querySelector('button.red'); b.disabled = true;
    const [id, variant] = (document.getElementById('clubItem').value || '').split('|');
    const club = { enabled: document.getElementById('clubOn').checked, goal: +document.getElementById('clubGoal').value, reward: document.getElementById('clubReward').value.trim(), rewardItem: id ? { id, variant } : null,
      minOrder: +document.getElementById('clubMin').value || 0, refBonus: +document.getElementById('clubRef').value || 0, reviewUrl: document.getElementById('clubRev').value.trim(), reviewAfter: +document.getElementById('clubRevN').value || 3 };
    try { data = await api('admin/settings', 'POST', { settings: { ...data.settings, club } }); cdata.club = data.settings.club || club; paint(); document.getElementById('clubSMsg').textContent = 'Ajustes guardados.'; }
    catch (x) { document.getElementById('clubSMsg').textContent = x.message; } finally { b.disabled = false; }
  };
  document.addEventListener('click', ev => {
    const v = ev.target.closest('[data-cview]'); if (v) { cview = v.dataset.cview; paint(); return; }
    const a = ev.target.closest('[data-cact]');
    if (a) { if (a.dataset.cact === 'redeem' && !confirm('¿Entregar el premio y descontar los sellos?')) return; a.disabled = true; act(a.dataset.cact, a.dataset.cid); }
  });

  // ---------- arranque ----------
  const tick = () => setTimeout(chip, 0);
  addEventListener('hashchange', tick);
  (async () => {
    // espera a que la tienda cargue el catálogo real (con los ajustes del club)
    for (let i = 0; i < 40 && !data.settings.club && !document.querySelector('.card'); i++) await new Promise(r => setTimeout(r, 150));
    await loadCard(); chip();
    if (openOnLoad && card && location.hash !== '#admin') openCard();
  })();
})();

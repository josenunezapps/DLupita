// Plan Pro (Pedidos Pro): informes del panel. El plan lo define Zenix; con el plan base la pestaña muestra qué incluye el Pro.
// Usa las variables globales del panel (api, data, e, money, $) y los estilos del club (fa-box, fa-ckpis).
(function braseroPro() {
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
      <a class="red full" style="display:block;text-align:center;text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/${ZENIX_WA}?text=${msg}">Quiero el plan Pro</a>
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
        <a target="_blank" rel="noopener" href="https://wa.me/${waNum(c.phone)}?text=${encodeURIComponent('Hola ' + c.name + '! Gracias por elegirnos siempre 🍔 Te mandamos un saludo de parte de Brasero Burgers.')}">💬 Escribirle por WhatsApp</a></div>`).join('')}</div>` : ''}`;
  };
})();

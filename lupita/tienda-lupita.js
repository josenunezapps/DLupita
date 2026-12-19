/* Doña Lupita · tienda conectada al panel (copia del panel de Brasero).
   Se carga en todas las páginas después de app-lupita-vXX.js y reemplaza:
   - la carta: productos, precios y fotos salen de la API (lo que el dueño edita en el panel);
   - el carrito: con variantes (unidad / docena…), precios y total;
   - el pedido: llega al panel (/api/order) y, si el local lo activa, también se manda por WhatsApp;
   - el club de clientes: tarjeta de sellos, premio y link para invitar. */
(function () {
  'use strict';
  const BASE = new URL('.', document.currentScript.src).href;          // .../dlupita/
  const API = BASE + 'api/';
  const CART = 'lupita-cart-v2', TK = 'lupita-club', RK = 'lupita-ref', CACHE = 'lupita-catalog';
  const SLUG = { 'Pizzas': 'pizzas', 'Empanadas': 'empanadas', 'Minutas': 'minutas', 'Menú': 'menu', 'Bebidas': 'bebidas' };
  const slug = c => SLUG[c] || String(c).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Number(n).toLocaleString('es-AR');
  const pic = s => /^\/api\/img\/[A-Za-z0-9_-]+$/.test(s || '') ? API + s.slice(5) : /^(https:\/\/|assets\/|img\/)/.test(s || '') ? s : 'assets/pizza_compartir.webp';
  const DEF = { phone: '5492901559998', whatsappOrders: false, deliveryFee: null, club: { enabled: true, goal: 8, reward: 'Una pizza muzzarella de regalo', minOrder: 0, refBonus: 1 } };

  let data = null;            // {products, settings}
  try { data = JSON.parse(sessionStorage.getItem(CACHE) || 'null'); } catch {}
  const S = () => ({ ...DEF, ...(data?.settings || {}) });
  const club = () => ({ ...DEF.club, ...(S().club || {}) });
  const products = () => (data?.products || []).filter(p => p.active !== false);
  const byId = id => products().find(p => p.id === id);

  // ---------- links del club: ?club=<token> abre la tarjeta, ?ref=<token> llega invitado ----------
  let openCardOnLoad = false;
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('club')) { ls.set(TK, q.get('club')); openCardOnLoad = true; }
    if (q.get('ref') && q.get('ref') !== ls.get(TK)) ls.set(RK, q.get('ref'));
    if (q.has('club') || q.has('ref')) { q.delete('club'); q.delete('ref'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
  } catch {}

  // ---------- carrito: [{id, variant, qty}] ----------
  const readCart = () => { try { const c = JSON.parse(localStorage.getItem(CART) || '[]'); return Array.isArray(c) ? c.filter(x => x && x.id && x.qty > 0) : []; } catch { return []; } };
  const writeCart = c => { try { localStorage.setItem(CART, JSON.stringify(c)); } catch {} count(); };
  // carrito viejo {id: cantidad} → primera variante
  try { const old = JSON.parse(localStorage.getItem('lupita-cart') || 'null'); if (old && typeof old === 'object' && !Array.isArray(old)) { const c = readCart(); Object.entries(old).forEach(([id, n]) => { if (Number(n) > 0 && !c.some(x => x.id === id)) c.push({ id, variant: '', qty: Number(n) }); }); localStorage.setItem(CART, JSON.stringify(c)); localStorage.removeItem('lupita-cart'); } } catch {}
  // completa nombre y precio con la carta actual; descarta lo que ya no existe
  function lines() {
    if (!data) return readCart().map(x => ({ ...x, name: x.name || x.id, price: 0 }));
    return readCart().flatMap(x => { const p = byId(x.id); if (!p) return []; const v = p.variants.find(v => v.name === x.variant) || (!x.variant && p.variants[0]); if (!v) return [];
      if (x.half) { const h = byId(x.half), hv = h?.variants.find(y => y.name === v.name); if (!hv) return []; const [a, b] = [p.name, h.name].sort((m, n) => m.localeCompare(n, 'es'));
        return [{ id: p.id, half: h.id, variant: v.name, qty: x.qty, name: `½ ${a} + ½ ${b}`, category: p.category, price: Math.max(v.price, hv.price), image: p.image, demo: p.demo || h.demo, soldOut: !!(p.soldOut || h.soldOut) }]; }
      return [{ id: p.id, variant: v.name, qty: x.qty, name: p.name, category: p.category, price: v.price, image: p.image, demo: p.demo, soldOut: !!p.soldOut }]; });
  }
  const subtotal = () => lines().reduce((a, x) => a + x.price * x.qty, 0);
  function count() { if (data) { const ok = lines(), c = readCart(); if (ok.length !== c.length) { const keep = c.filter(x => ok.some(y => y.id === x.id && (y.half || '') === (x.half || '') && (y.variant === x.variant || !x.variant))); try { localStorage.setItem(CART, JSON.stringify(keep)); } catch {} } } const n = readCart().reduce((a, x) => a + x.qty, 0); document.querySelectorAll('.cartcount').forEach(el => el.textContent = String(n)); }
  const sameLine = (x, id, variant, half) => x.id === id && (x.half || '') === (half || '') && (x.variant === variant || !x.variant);
  function addLine(p, v, qty = 1, h = null) {
    const c = readCart(), i = c.findIndex(x => sameLine(x, p.id, v.name, h?.id));
    if (i >= 0) { c[i].qty += qty; c[i].variant = v.name; } else c.push(h ? { id: p.id, variant: v.name, qty, half: h.id } : { id: p.id, variant: v.name, qty });
    writeCart(c); fly(); bar();
    toast((qty > 1 ? qty + ' × ' : '') + (h ? `½ ${p.name} + ½ ${h.name}` : p.name) + (p.variants.length > 1 ? ' (' + v.name + ')' : '') + ' agregado al carrito');
  }
  // animación: la foto vuela al carrito y el contador rebota
  let flyFrom = null;
  document.addEventListener('pointerdown', ev => { const card = ev.target.closest('.variety-card, .lp-top-card, .lp-sheet'); const img = card && card.querySelector('img'); if (img) flyFrom = img; }, true);
  function fly() {
    const img = flyFrom; flyFrom = null;
    const target = [...document.querySelectorAll('#lp-bar .lp-bar-cart, header a.iconbtn[href="carrito.html"], header .iconbtn')].find(el => { const r = el.getBoundingClientRect(); return r.width && r.top >= 0 && r.top < innerHeight; });
    document.querySelectorAll('.cartcount').forEach(el => { el.classList.remove('lp-bump'); void el.offsetWidth; el.classList.add('lp-bump'); });
    if (!img || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = img.getBoundingClientRect(), b = target.getBoundingClientRect(); if (!a.width) return;
    const g = img.cloneNode(); g.className = 'lp-fly'; const sz = Math.min(a.width, a.height, 120);
    Object.assign(g.style, { left: a.left + a.width / 2 - sz / 2 + 'px', top: a.top + a.height / 2 - sz / 2 + 'px', width: sz + 'px', height: sz + 'px' });
    document.body.appendChild(g);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    g.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${dx * .55}px,${dy * .55 - 60}px) scale(.55)`, opacity: .95, offset: .55 }, { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: .2 }], { duration: 650, easing: 'cubic-bezier(.45,.05,.4,1)' }).onfinish = () => g.remove();
  }
  function toast(m) { if (typeof window.notify === 'function') return window.notify(m); }

  // ---------- estilos ----------
  const css = document.createElement('style');
  css.textContent = `
  .lp-price{display:block;margin-top:7px;font:600 15px/1.2 'DM Sans',Arial,sans-serif;color:#f0cf9c;letter-spacing:.01em}
  .lp-price small{display:block;margin-top:3px;font-size:9px;font-weight:600;letter-spacing:1.2px;color:#ffffff99;text-transform:uppercase}
  .lp-until{display:block;margin-top:5px;font:600 11px/1.3 'DM Sans',Arial,sans-serif;color:#ffd79a}
  .lp-promo-pill{display:inline-flex;align-items:center;gap:6px;margin:0 auto 16px;padding:9px 16px;border-radius:30px;background:#a8612fe6;color:#fff8ec;font:500 13px/1.3 'DM Sans',Arial,sans-serif;text-decoration:none;box-shadow:0 10px 30px #0008;border:1px solid #f0cf9c88;max-width:92vw;animation:lpGlow 2.4s ease-in-out infinite}
  .lp-promo-pill b{font-weight:700}
  .lp-promo-card{outline:2px solid #d5ad75;outline-offset:-2px}
  .lp-dialog{border:0;padding:0;border-radius:18px;max-width:430px;width:calc(100% - 28px);background:#1b1612;color:#faf6ef;box-shadow:0 30px 80px #000c}
  .lp-dialog::backdrop{background:#0c0907c7;backdrop-filter:blur(3px)}
  .lp-dialog .in{padding:52px 20px 18px;max-height:85vh;overflow:auto}
  .lp-dialog img.top{width:100%;height:170px;object-fit:cover;border-radius:12px;margin-bottom:12px}
  .lp-dialog h3{font:400 28px/1.1 'Playfair Display',Georgia,serif;margin:2px 0 6px}
  .lp-dialog p{color:#d9cdbd;font:14px/1.5 'DM Sans',Arial,sans-serif;margin:0 0 12px}
  .lp-dialog .x{position:absolute;right:12px;top:10px;width:36px;height:36px;border-radius:50%;border:1px solid #ffffff55;background:#00000066;color:#fff;font:22px/1 Arial;cursor:pointer}
  .lp-opts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:6px 0 14px}
  .lp-opts button{padding:12px 10px;border-radius:12px;border:1px solid #d5ad7566;background:#ffffff08;color:#faf6ef;font:600 14px 'DM Sans',Arial,sans-serif;cursor:pointer;line-height:1.35}
  .lp-opts button.on{border-color:#d5ad75;background:#d5ad7526;color:#ffe2b4}
  .lp-qty{display:flex;align-items:center;justify-content:center;gap:18px;margin:4px 0 14px;font:600 18px 'DM Sans',Arial,sans-serif}
  .lp-qty button{width:40px;height:40px;border-radius:50%;border:1px solid #d5ad75;background:transparent;color:#faf6ef;font-size:20px;cursor:pointer}
  .lp-btn{display:block;width:100%;text-align:center;padding:14px 16px;border-radius:12px;border:0;background:#a8612f;color:#fff8ec;font:700 14px 'DM Sans',Arial,sans-serif;letter-spacing:.04em;cursor:pointer;text-decoration:none;margin-top:8px}
  .lp-btn.ghost{background:transparent;border:1px solid #d5ad7599;color:#f0d6ad}
  .lp-btn.wa{background:#1f8f4e}
  .lp-chip{position:fixed;left:12px;bottom:14px;z-index:60;display:flex;align-items:center;gap:8px;padding:9px 14px 9px 11px;border-radius:30px;border:1px solid #d5ad7577;background:linear-gradient(135deg,#2a1f16,#120e0b);color:#faecd2;font:600 13px 'DM Sans',Arial,sans-serif;box-shadow:0 8px 24px #0009;cursor:pointer}
  .lp-chip b{color:#f0cf9c}.lp-chip.ready{border-color:#f0cf9c;animation:lpGlow 2s ease-in-out infinite}
  @keyframes lpGlow{50%{box-shadow:0 0 0 6px #f0cf9c22,0 8px 24px #0009}}
  .lp-card{border-radius:16px;padding:16px;margin:4px 0 12px;background:radial-gradient(120% 90% at 100% 0%,#a8612f55,transparent 60%),linear-gradient(150deg,#2b1d13,#0f0c0a);border:1px solid #d5ad7555}
  .lp-card .k{font:700 10px 'DM Sans',Arial,sans-serif;letter-spacing:.2em;color:#d5ad75}
  .lp-stamps{display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:8px;margin-top:10px}
  .lp-stamps i{aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:18px;border:2px dashed #ffffff33;color:#ffffff44}
  .lp-stamps i.on{border:2px solid #d5ad75;background:radial-gradient(#d5ad7533,#d5ad7511)}.lp-stamps i.gift{border-style:solid;border-color:#c9783f}
  .lp-club{border:1px solid #c8a26e;background:#f7ecdc;color:#3b2a1c;border-radius:12px;padding:12px 14px;margin:6px 0 14px;font:13px/1.5 'DM Sans',Arial,sans-serif}
  .lp-club label{display:flex;gap:10px;align-items:flex-start;font-weight:700;cursor:pointer}.lp-club input{width:19px;height:19px;accent-color:#a8612f;margin-top:1px}
  .lp-club button{margin-top:8px;background:none;border:0;padding:0;color:#8a4b22;font:700 13px 'DM Sans',Arial,sans-serif;text-decoration:underline;cursor:pointer}
  .lp-totals{margin:4px 0 14px;font:14px/1.5 'DM Sans',Arial,sans-serif;color:#3b2a1c}
  .lp-totals div{display:flex;justify-content:space-between;padding:3px 0}.lp-totals .t{font-weight:700;font-size:17px;border-top:1px solid #0002;margin-top:4px;padding-top:8px}
  .lp-totals small{color:#7a6a58}
  .cartitem .lp-sub{font-size:12px;color:#776b5e}.cartitem .lp-line{font:600 14px 'DM Sans',Arial,sans-serif;color:#3b2a1c;white-space:nowrap}
  .cartitem .lp-right{display:flex;flex-direction:column;align-items:flex-end;gap:6px}
  .lp-done{text-align:left}.lp-done h2{margin:4px 0 10px}.lp-done p{font:14px/1.6 'DM Sans',Arial,sans-serif;color:#4a3828!important}
  .lp-done .lp-btn.ghost{border-color:#a8612f;color:#8a4b22}
  .lp-dialog.lp-bottom{margin:auto auto 0;width:100%;max-width:520px;border-radius:22px 22px 0 0;animation:lpUp .28s cubic-bezier(.2,.8,.25,1)}
  .lp-dialog.lp-bottom .in{max-height:88vh;padding-bottom:calc(18px + env(safe-area-inset-bottom))}
  .lp-dialog.lp-bottom img.top{height:230px}
  @keyframes lpUp{from{transform:translateY(100%)}to{transform:none}}
  .lp-kicker{display:block;font:700 10px/1 'DM Sans',Arial,sans-serif;letter-spacing:2px;text-transform:uppercase;color:#e7a35f;margin-bottom:6px}
  .lp-sheet-price{font:600 20px/1 'DM Sans',Arial,sans-serif!important;color:#f0cf9c!important}.lp-sheet-price small{font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#ffffff88}
  .lp-half{display:flex;gap:10px;align-items:flex-start;background:#2a211a;border:1px solid #ffffff22;border-radius:12px;padding:12px;margin:4px 0 10px;cursor:pointer;font:14px/1.35 'DM Sans',Arial,sans-serif}
  .lp-half input{width:20px;height:20px;accent-color:#d8642b;margin-top:1px;flex:none}.lp-half small{display:block;color:#cbb9a3;font-size:12px;margin-top:2px}
  .lp-halves{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 12px}
  .lp-halves button{background:#231b15;border:1px solid #ffffff22;border-radius:12px;color:#f3e9dc;font:600 11.5px/1.2 'DM Sans',Arial,sans-serif;padding:6px 4px 8px;cursor:pointer}
  .lp-halves button img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;margin-bottom:5px}
  .lp-halves button.on{border-color:#e7863f;background:#3a2518;box-shadow:0 0 0 2px #e7863f55}
  .lp-btn[disabled]{opacity:.5}
  .lp-halfhint{display:inline-block;margin-top:6px;font:600 10px/1 'DM Sans',Arial,sans-serif;letter-spacing:.6px;color:#ffcf9a;border:1px solid #ffcf9a66;border-radius:20px;padding:4px 8px}
  .lp-card{cursor:pointer}
  .lp-fly{position:fixed;z-index:99999;border-radius:50%;object-fit:cover;pointer-events:none;box-shadow:0 8px 24px #0008;will-change:transform}
  .cartcount.lp-bump{animation:lpBump .5s cubic-bezier(.3,1.6,.5,1)}
  @keyframes lpBump{0%{transform:scale(1)}35%{transform:scale(1.7)}100%{transform:scale(1)}}
  #lp-bar{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:900;display:flex;align-items:center;gap:12px;padding:12px 16px;border-radius:16px;background:#d8642b;color:#fff!important;text-decoration:none;font:600 15px/1 'DM Sans',Arial,sans-serif;box-shadow:0 12px 34px #0009;transform:translateY(140%);transition:transform .35s cubic-bezier(.2,.8,.25,1);max-width:560px;margin:0 auto}
  #lp-bar.on{transform:none}
  .lp-bar-cart{position:relative;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#ffffff26}
  .lp-bar-cart svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .lp-bar-cart b{position:absolute;top:-5px;right:-6px;min-width:18px;height:18px;border-radius:9px;background:#fff;color:#b44b17;font:700 11px/18px 'DM Sans',Arial,sans-serif;text-align:center;padding:0 4px}
  .lp-bar-t{flex:1}.lp-bar-p{font-weight:700}
  body.lp-has-bar footer{padding-bottom:96px!important}
  .lp-carta .lp-tools{position:sticky;top:0;z-index:50;margin:18px -20px 6px;padding:10px 20px 8px;background:#120e0bee;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid #ffffff14}
  .lp-search{display:flex;align-items:center;gap:8px;background:#ffffff12;border:1px solid #ffffff24;border-radius:12px;padding:0 12px}
  .lp-search svg{width:18px;height:18px;fill:none;stroke:#e9d8c2;stroke-width:2;flex:none}
  .lp-search input{flex:1;min-width:0;background:transparent;border:0;outline:0;color:#fff;font:15px/1 'DM Sans',Arial,sans-serif;padding:12px 0}
  .lp-search input::placeholder{color:#ffffff80}
  .lp-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-top:10px;padding-bottom:2px}.lp-tabs::-webkit-scrollbar{display:none}
  .lp-tabs button{flex:none;border:1px solid #ffffff30;background:transparent;color:#f1e4d3;border-radius:20px;padding:8px 9px;font:600 12px/1 'DM Sans',Arial,sans-serif;cursor:pointer;transition:background .2s,color .2s}
  .lp-tabs button.on{background:#f3e7d6;color:#1b1410;border-color:#f3e7d6}
  .lp-carta-list.products{display:block!important}
  .lp-sec{scroll-margin-top:120px;margin-top:22px}
  .lp-sec-h{font:400 30px/1.1 'Playfair Display',Georgia,serif;margin:0 0 12px;color:#fff}
  .lp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
  .lp-empty{opacity:.75;padding:30px 0}
  .lp-repeat{display:flex;align-items:center;gap:12px;justify-content:space-between;border:1px solid #e7a35f66;background:#2a1d14;border-radius:14px;padding:12px 14px;margin:12px 0;color:#f6ead9}
  .lp-repeat small{display:block;font:700 10px/1.2 'DM Sans',Arial,sans-serif;letter-spacing:1.4px;text-transform:uppercase;color:#e7a35f;margin-bottom:4px}
  .lp-repeat b{font:500 14px/1.35 'DM Sans',Arial,sans-serif}
  .lp-repeat button{flex:none;border:0;border-radius:10px;background:#d8642b;color:#fff;font:700 13px/1 'DM Sans',Arial,sans-serif;padding:11px 12px;cursor:pointer}
  .lp-repeat.light{background:#fff4e8;border-color:#e2b98f;color:#3a2a1d}.lp-repeat.light small{color:#a8612f}
  .lp-top{background:#120e0b;color:#fff;padding:54px 20px 46px}
  .lp-top-h{max-width:1100px;margin:0 auto 18px}.lp-top-h h2{font:400 clamp(34px,8vw,54px)/1.02 'Playfair Display',Georgia,serif;margin:10px 0 0}
  .lp-top .lp-repeat{max-width:1100px;margin:0 auto 16px}
  .lp-top-row{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 20px 14px;margin:0 -20px;scrollbar-width:none}.lp-top-row::-webkit-scrollbar{display:none}
  .lp-top-card{position:relative;flex:none;width:min(72vw,250px);scroll-snap-align:start;background:#1e1712;border:1px solid #ffffff14;border-radius:18px;overflow:hidden;cursor:pointer}
  .lp-top-card img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}
  .lp-top-card>div{padding:12px 54px 14px 14px}.lp-top-card small{font:700 10px/1 'DM Sans',Arial,sans-serif;letter-spacing:1.4px;text-transform:uppercase;color:#e7a35f}
  .lp-top-card h3{font:400 21px/1.15 'Playfair Display',Georgia,serif;margin:6px 0 6px}.lp-top-card span:not(.lp-rank){font:600 14px/1 'DM Sans',Arial,sans-serif;color:#f0cf9c}
  .lp-rank{position:absolute;left:10px;top:10px;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:#120e0bcc;color:#fff;font:700 14px/1 'DM Sans',Arial,sans-serif;border:1px solid #ffffff40}
  .lp-top-card button{position:absolute;right:12px;bottom:14px;width:36px;height:36px;border-radius:50%;border:1px solid #ffffffcc;background:transparent;color:#fff;font:22px/1 Arial;cursor:pointer}
  .lp-top-all{display:block;max-width:1100px;margin:6px auto 0;color:#f0cf9c;font:600 15px/1 'DM Sans',Arial,sans-serif;text-decoration:none}
  @media (min-width:900px){.lp-top-row{max-width:1100px;margin:0 auto;padding:4px 0 14px}}
  .lp-trk ol{list-style:none;margin:14px 0 12px;padding:0;position:relative}
  .lp-trk li{display:flex;gap:12px;position:relative;padding-bottom:16px;color:#9d8f80;font:14px/1.3 'DM Sans',Arial,sans-serif}
  .lp-trk li:not(:last-child)::after{content:'';position:absolute;left:14px;top:30px;bottom:2px;width:2px;background:#ffffff22}
  .lp-trk li.ok::after{background:#d8642b}
  .lp-trk i{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font:700 13px/1 'DM Sans',Arial,sans-serif;font-style:normal;border:2px solid #ffffff33;color:#ffffff88}
  .lp-trk li.ok i{background:#d8642b;border-color:#d8642b;color:#fff}
  .lp-trk li.now i{border-color:#e7863f;color:#fff;background:#3a2518;box-shadow:0 0 0 0 #e7863f88;animation:lpPulse 1.8s infinite}
  .lp-trk li b{display:block;color:inherit;font-weight:700;padding-top:6px}.lp-trk li.ok,.lp-trk li.now{color:#fff}
  .lp-trk li small{display:block;color:#e8c9a6;margin-top:3px}.lp-trk li em{display:block;font-style:normal;font-size:12px;color:#9d8f80;margin-top:2px}
  @keyframes lpPulse{0%{box-shadow:0 0 0 0 #e7863f88}70%{box-shadow:0 0 0 10px #e7863f00}100%{box-shadow:0 0 0 0 #e7863f00}}
  .lp-trk-sum{display:flex;flex-direction:column;gap:4px;border-top:1px solid #ffffff1c;padding-top:12px;font:13px/1.4 'DM Sans',Arial,sans-serif;color:#d9cdbd}.lp-trk-sum b{color:#fff;margin-top:4px}
  .lp-trk-live{display:flex;align-items:center;gap:7px;font-size:12px!important;color:#9d8f80!important;margin:12px 0 0!important}.lp-trk-live span{width:7px;height:7px;border-radius:50%;background:#43c46b;animation:lpPulse 1.8s infinite}
  .lp-done .lp-trk-inline .lp-trk li{color:#a2978b}.lp-done .lp-trk-inline .lp-trk li.ok,.lp-done .lp-trk-inline .lp-trk li.now{color:#2b2018}
  .lp-done .lp-trk-inline .lp-trk li small{color:#a8612f}.lp-done .lp-trk-inline .lp-trk-sum{color:#4a3828;border-color:#0000001a}.lp-done .lp-trk-inline .lp-trk-sum b{color:#2b2018}
  .lp-done .lp-trk-inline .lp-trk i{border-color:#0000002a;color:#0000005a}.lp-done .lp-trk-inline .lp-trk li.now i{background:#fff1e4;color:#b44b17}.lp-done .lp-trk-inline .lp-trk li:not(:last-child)::after{background:#0000001a}
  #lp-trk-pill{position:fixed;left:50%;transform:translateX(-50%);top:calc(74px + env(safe-area-inset-top));z-index:901;display:flex;align-items:center;gap:8px;border:1px solid #ffffff40;background:#1b1612ee;color:#fff;border-radius:22px;padding:9px 15px;font:600 13px/1 'DM Sans',Arial,sans-serif;box-shadow:0 8px 24px #0008;cursor:pointer;white-space:nowrap;backdrop-filter:blur(6px)}
  #lp-trk-pill span{width:8px;height:8px;border-radius:50%;background:#43c46b;animation:lpPulse 1.8s infinite}
  #lp-demo-badge{display:inline-block;align-self:center;margin-left:8px;padding:3px 7px;border-radius:6px;border:1px solid #ffffff70;color:#fff;font:700 9.5px/1 'DM Sans',Arial,sans-serif;letter-spacing:1.5px;cursor:pointer;vertical-align:middle;background:#00000040}
  .lp-demo-note{background:#fff4e0;border:1px solid #e9c38c;color:#6b4316;border-radius:10px;padding:10px 12px;font:13px/1.45 'DM Sans',Arial,sans-serif;margin:0 0 14px}
  body.lp-has-bar #shop-toast,body.lp-has-bar .toast{bottom:calc(92px + env(safe-area-inset-bottom))!important}
  .lp-err{background:#fbe3dc;color:#8b2b18;border-radius:10px;padding:10px 12px;font:13px/1.45 'DM Sans',Arial,sans-serif;margin:0 0 12px}`;
  document.head.appendChild(css);

  // ---------- diálogo genérico ----------
  function dialog(html) {
    let d = document.getElementById('lp-dialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'lp-dialog'; d.className = 'lp-dialog'; document.body.appendChild(d); d.addEventListener('click', ev => { if (ev.target === d) d.close(); }); }
    d.className = 'lp-dialog';
    d.innerHTML = `<button class="x" type="button" aria-label="Cerrar" onclick="this.closest('dialog').close()">×</button><div class="in">${html}</div>`;
    if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
    return d;
  }
  const closeDialog = () => document.getElementById('lp-dialog')?.close();

  // ---------- carta ----------
  const fdt = ms => new Date(ms).toLocaleString('es-AR', { timeZone: 'America/Argentina/Ushuaia', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const untilHtml = p => p.until ? `<span class="lp-until">⏱ Válida hasta el ${e(fdt(p.until))}</span>` : '';
  const promos = () => products().filter(p => p.category === 'Promos' && !p.soldOut);
  // portada: aviso de promo activa arriba del título
  function promoPill() {
    const c = document.querySelector('main.full .center'); if (!c) return;
    document.getElementById('lp-promo-pill')?.remove();
    const L = promos(); if (!L.length) return;
    const a = document.createElement('a'); a.id = 'lp-promo-pill'; a.className = 'lp-promo-pill'; a.href = 'categoria.html?c=Promos';
    a.innerHTML = L.length === 1 ? `🔥 <b>Promo activa:</b> ${e(L[0].name)} · ${money(L[0].variants[0].price)} <span aria-hidden="true">→</span>` : `🔥 <b>${L.length} promos activas</b> · Ver <span aria-hidden="true">→</span>`;
    c.prepend(a);
  }
  const priceHtml = p => p.soldOut ? '<span class="lp-price" style="color:#ffb48a">Sin stock por ahora</span>' : p.variants?.length ? `<span class="lp-price">${p.variants.length > 1 ? 'Desde ' : ''}${money(Math.min(...p.variants.map(v => v.price)))}${p.demo ? '<small>Precio de ejemplo</small>' : ''}</span>` : '';
  window.renderVarieties = function () {
    const el = document.getElementById('variety-products'); if (!el) return;
    let raw = document.querySelector('[data-category]')?.getAttribute('data-category') || '';
    if (raw === '*') raw = new URLSearchParams(location.search).get('c') || '';
    const catId = raw === 'milanesas' ? 'minutas' : raw === 'pastas' ? 'menu' : raw;
    if (!data) { el.innerHTML = '<p style="opacity:.7">Cargando la carta…</p>'; return; }
    const list = products().filter(p => slug(p.category) === catId || p.category === catId);
    if (raw && !SLUG[Object.keys(SLUG).find(k => SLUG[k] === catId)] && list[0]) { const h = document.querySelector('main h1'); if (h) h.textContent = list[0].category + '.'; const bc = document.querySelector('.breadcrumbs span:last-child'); if (bc) bc.textContent = list[0].category; if (list[0].category === 'Promos') { const sub = document.querySelector('main h1 + p'); if (sub) sub.textContent = 'Promociones por tiempo limitado. Aprovechalas antes de que venzan.'; } document.title = list[0].category + ' | Doña Lupita'; }
    el.innerHTML = list.map(p => pcard(p)).join('') || '<p style="opacity:.7">Por ahora no hay productos en esta categoría.</p>'; if (0) el.innerHTML = list.map(p => `<article class="product variety-card"><img loading="lazy" decoding="async" src="${e(pic(p.image))}" alt="${e(p.name)}" onerror="this.onerror=null;this.src='assets/pizza_compartir.webp'"><div class="card-bottom" style="padding-left:7px!important;padding-right:11px!important"><div class="card-text" style="padding-left:0!important;margin-left:0!important"><h2>${e(p.name)}</h2><p>${e(p.description)}</p>${priceHtml(p)}${untilHtml(p)}</div><button type="button" class="add-plus" ${p.soldOut ? 'disabled aria-disabled="true"' : ''} style="${p.soldOut ? 'opacity:.35;' : ''}background:transparent!important;color:#fff!important;border:1px solid rgba(255,255,255,.82)!important;box-shadow:none!important;width:36px!important;height:36px!important;min-width:36px!important;max-width:36px!important;min-height:36px!important;padding:0!important" aria-label="Agregar ${e(p.name)} al carrito" onclick="add('${e(p.id)}')"><span aria-hidden="true">+</span></button></div></article>`).join('') || '<p style="opacity:.7">Por ahora no hay productos en esta categoría.</p>';
    document.querySelectorAll('.catalog-note').forEach(n => n.textContent = 'Los precios son de ejemplo y el local los confirma al recibir tu pedido. Las fotografías son ilustrativas.');
    document.querySelectorAll('.menu-source').forEach(n => n.remove());
  };
  function pcard(p, k = 9) {
    return `<article class="product variety-card lp-card" data-pid="${e(p.id)}" onclick="lpSheet('${e(p.id)}')"><img loading="${k < 4 ? 'eager' : 'lazy'}" decoding="async" src="${e(pic(p.image))}" alt="${e(p.name)}" onerror="this.onerror=null;this.src='assets/pizza_compartir.webp'"><div class="card-bottom" style="padding-left:7px!important;padding-right:11px!important"><div class="card-text" style="padding-left:0!important;margin-left:0!important"><h2>${e(p.name)}</h2><p>${e(p.description)}</p>${priceHtml(p)}${untilHtml(p)}${p.category === 'Pizzas' && !p.soldOut ? '<span class="lp-halfhint">Se puede mitad y mitad</span>' : ''}</div><button type="button" class="add-plus" ${p.soldOut ? 'disabled aria-disabled="true"' : ''} style="${p.soldOut ? 'opacity:.35;' : ''}background:transparent!important;color:#fff!important;border:1px solid rgba(255,255,255,.82)!important;box-shadow:none!important;width:36px!important;height:36px!important;min-width:36px!important;max-width:36px!important;min-height:36px!important;padding:0!important" aria-label="Agregar ${e(p.name)} al carrito" onclick="event.stopPropagation();add('${e(p.id)}')"><span aria-hidden="true">+</span></button></div></article>`;
  }
  const origCategories = window.renderCategories;
  window.renderCategories = function () {
    const el = document.getElementById('products'); if (!el) return;
    if (!data || typeof CATEGORIES === 'undefined') { origCategories?.(); return; }
    if (el.closest('.catalog-page')) return renderCarta(el);
    const cats = [...new Set(['Promos', ...(S().categories || []), ...products().map(p => p.category)])].filter(c => products().some(p => p.category === c));
    el.innerHTML = cats.map(c => {
      const known = CATEGORIES.find(x => x.id === slug(c)), first = products().find(p => p.category === c);
      const href = known ? known.href : 'categoria.html?c=' + encodeURIComponent(c), img = known ? known.image : pic(first?.image);
      if (c === 'Promos') { const n = products().filter(p => p.category === c).length; return `<a class="product category-card lp-promo-card" href="${e(href)}"><img loading="lazy" decoding="async" src="${e(img)}" alt="Promociones de Doña Lupita"><div class="card-bottom"><div class="card-text"><h2>🔥 Promos</h2><p>${n === 1 ? '1 promoción activa' : n + ' promociones activas'} · por tiempo limitado</p></div><span class="category-link">Ver promos <span aria-hidden="true">↗</span></span></div></a>`; }
      return `<a class="product category-card" href="${e(href)}"><img loading="lazy" decoding="async" src="${e(img)}" alt="Imagen ilustrativa de ${e(c)}"><div class="card-bottom"><div class="card-text"><h2>${e(c)}</h2><p>${e(known ? known.description : (first?.description || ''))}</p></div><span class="category-link">Ver variedades <span aria-hidden="true">↗</span></span></div></a>`;
    }).join('');
  };

  // ---------- carta completa en una sola página: pestañas fijas + buscador ----------
  let cartaQ = '';
  function cartaCats() { return [...new Set(['Promos', ...(S().categories || []), ...products().map(p => p.category)])].filter(c => products().some(p => p.category === c)); }
  function renderCarta(el) {
    const main = el.closest('.catalog-page');
    if (!main.dataset.lp) {
      main.dataset.lp = '1'; main.classList.add('lp-carta');
      const h = main.querySelector('h1'); if (h) h.textContent = 'Nuestra carta.';
      const p = main.querySelector('h1 + p'); if (p) p.textContent = 'Tocá un producto para ver el detalle. Las pizzas se pueden pedir mitad y mitad.';
      const tools = document.createElement('div'); tools.className = 'lp-tools';
      tools.innerHTML = `<div class="lp-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="lp-q" type="search" placeholder="Buscar en la carta: muzza, cordero, milanesa…" aria-label="Buscar en la carta" autocomplete="off"></div><nav class="lp-tabs" id="lp-tabs" aria-label="Categorías"></nav>`;
      el.before(tools);
      const rep = document.createElement('div'); rep.id = 'lp-repeat-slot'; tools.after(rep);
      document.getElementById('lp-q').addEventListener('input', ev => { cartaQ = ev.target.value; renderCarta(el); });
      document.getElementById('lp-tabs').addEventListener('click', ev => { const b = ev.target.closest('button[data-cat]'); if (!b) return; const sec = document.getElementById('cat-' + b.dataset.cat); if (!sec) return; const off = tools.getBoundingClientRect().height + 10; scrollTo({ top: sec.getBoundingClientRect().top + scrollY - off, behavior: 'smooth' }); });
      addEventListener('scroll', spy, { passive: true });
    }
    repeatSlot();
    const q = cartaQ.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const match = p => !q || (p.name + ' ' + p.description + ' ' + p.category).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q);
    const cats = cartaCats().filter(c => products().some(p => p.category === c && match(p)));
    document.getElementById('lp-tabs').innerHTML = cats.map((c, i) => `<button type="button" data-cat="${e(slug(c))}" class="${i ? '' : 'on'}">${c === 'Promos' ? '🔥 ' : ''}${e(c)}</button>`).join('');
    el.classList.add('lp-carta-list');
    el.innerHTML = cats.map(c => `<section class="lp-sec" id="cat-${e(slug(c))}"><h2 class="lp-sec-h">${c === 'Promos' ? '🔥 ' : ''}${e(c)}</h2><div class="lp-grid">${products().filter(p => p.category === c && match(p)).map((p, k) => pcard(p, c === cats[0] ? k : 9)).join('')}</div></section>`).join('') || `<p class="lp-empty">No encontramos «${e(cartaQ)}» en la carta.</p>`;
    spy();
  }
  function spy() {
    const tabs = document.getElementById('lp-tabs'); if (!tabs) return;
    const off = (document.querySelector('.lp-tools')?.getBoundingClientRect().height || 0) + 30;
    let cur = null; document.querySelectorAll('.lp-sec').forEach(s => { if (s.getBoundingClientRect().top - off <= 0) cur = s.id.slice(4); });
    cur = cur || document.querySelector('.lp-sec')?.id.slice(4);
    tabs.querySelectorAll('button').forEach(b => { const on = b.dataset.cat === cur; if (on && !b.classList.contains('on')) { const l = b.offsetLeft - tabs.clientWidth / 2 + b.offsetWidth / 2; tabs.scrollTo({ left: l, behavior: 'smooth' }); } b.classList.toggle('on', on); });
  }

  // ---------- ficha del producto (se abre desde abajo) ----------
  let sh = null;
  window.lpSheet = function (id) {
    const p = byId(id); if (!p) return;
    sh = { p, i: 0, q: 1, half: null, halfOn: false }; drawSheet();
  };
  function drawSheet() {
    const { p, i, q, half, halfOn } = sh, v = p.variants[i];
    const pizzas = p.category === 'Pizzas' ? products().filter(x => x.category === 'Pizzas' && x.id !== p.id && !x.soldOut && x.variants.some(y => y.name === v.name)) : [];
    const h = halfOn && half ? byId(half) : null, hv = h?.variants.find(y => y.name === v.name);
    const unit = hv ? Math.max(v.price, hv.price) : v.price;
    const d = dialog(`<div class="lp-sheet"><img class="top" src="${e(pic(p.image))}" alt="" onerror="this.onerror=null;this.src='assets/pizza_compartir.webp'"><span class="lp-kicker">${e(p.category)}</span><h3>${e(p.name)}</h3><p>${e(p.description)}</p>${untilHtml(p)}
      ${p.variants.length > 1 ? `<div class="lp-opts">${p.variants.map((x, k) => `<button type="button" class="${k === i ? 'on' : ''}" onclick="lpSh('i',${k})">${e(x.name)}<br>${money(x.price)}</button>`).join('')}</div>` : `<p class="lp-sheet-price">${money(v.price)}${p.demo ? ' <small>precio de ejemplo</small>' : ''}</p>`}
      ${pizzas.length ? `<label class="lp-half"><input type="checkbox" ${halfOn ? 'checked' : ''} onchange="lpSh('halfOn',this.checked)"> <span><b>Mitad y mitad</b><small>Elegí otro gusto para la otra mitad. Se cobra la más cara.</small></span></label>${halfOn ? `<div class="lp-halves">${pizzas.map(x => `<button type="button" class="${x.id === half ? 'on' : ''}" onclick="lpSh('half','${e(x.id)}')"><img src="${e(pic(x.image))}" alt="" loading="lazy">${e(x.name)}</button>`).join('')}</div>` : ''}` : ''}
      ${p.soldOut ? '<p class="lp-err">Sin stock por ahora.</p>' : `<div class="lp-qty"><button type="button" aria-label="Menos" onclick="lpSh('q',-1)">−</button>${q}<button type="button" aria-label="Más" onclick="lpSh('q',1)">+</button></div><button type="button" class="lp-btn" ${halfOn && !h ? 'disabled' : ''} onclick="lpShAdd()">${halfOn && !h ? 'Elegí la otra mitad' : 'Agregar · ' + money(unit * q)}</button>`}</div>`);
    d.classList.add('lp-bottom');
  }
  window.lpSh = (k, val) => { if (k === 'q') sh.q = Math.max(1, sh.q + val); else if (k === 'halfOn') { sh.halfOn = val; if (!val) sh.half = null; } else sh[k] = val; drawSheet(); };
  window.lpShAdd = () => { const { p, i, q, half, halfOn } = sh; const h = halfOn && half ? byId(half) : null; flyFrom = document.querySelector('#lp-dialog .lp-sheet img'); addLine(p, p.variants[i], q, h); closeDialog(); };

  // agregar: con una sola variante va directo; si hay varias (unidad / docena) se elige
  let pick = null;
  window.add = function (id) {
    const p = byId(id); if (!p) { toast('Ese producto ya no está disponible.'); return; }
    if (p.soldOut) { toast(p.name + ' está sin stock por ahora.'); return; }
    if (p.variants.length === 1) { addLine(p, p.variants[0]); return; }
    lpSheet(id);
  };
  function drawPick() {
    const { p, i, q } = pick;
    dialog(`<img class="top" src="${e(pic(p.image))}" alt=""><h3>${e(p.name)}</h3><p>${e(p.description)}</p><div class="lp-opts">${p.variants.map((v, k) => `<button type="button" class="${k === i ? 'on' : ''}" onclick="lpPick(${k})">${e(v.name)}<br>${money(v.price)}</button>`).join('')}</div><div class="lp-qty"><button type="button" aria-label="Menos" onclick="lpQty(-1)">−</button>${q}<button type="button" aria-label="Más" onclick="lpQty(1)">+</button></div><button type="button" class="lp-btn" onclick="lpAdd()">Agregar · ${money(p.variants[i].price * q)}</button>`);
  }
  window.lpPick = k => { pick.i = k; drawPick(); };
  window.lpQty = d => { pick.q = Math.max(1, pick.q + d); drawPick(); };
  window.lpAdd = () => { addLine(pick.p, pick.p.variants[pick.i], pick.q); closeDialog(); };

  // ---------- carrito ----------
  window.change = function (i, d) {
    const L = lines(); const x = L[i]; if (!x) return;
    const c = readCart(), j = c.findIndex(y => sameLine(y, x.id, x.variant, x.half));
    if (j < 0) return; c[j].variant = x.variant; c[j].qty += d; if (c[j].qty <= 0) c.splice(j, 1);
    writeCart(c); window.renderCart();
  };
  window.renderCart = function () {
    const el = document.getElementById('cartitems'); if (!el) return;
    const L = lines(), btn = document.getElementById('consultar');
    if (btn) btn.disabled = !L.length;
    if (!L.length) { el.innerHTML = '<p>Tu carrito está vacío. <a class="textlink" href="productos.html">Ver la carta →</a></p>' + repeatHtml('light'); totals(); return; }
    el.innerHTML = L.map((x, i) => `<div class="cartitem"><span><strong>${e(x.name)}</strong><small>${e(x.category || '')}${x.variant ? ' · ' + e(x.variant) : ''}${x.price ? ' · ' + money(x.price) : ''}</small>${x.soldOut ? '<small style="color:#b3401f;font-weight:700">⛔ Sin stock: sacalo para poder enviar el pedido</small>' : ''}</span><span class="lp-right"><span class="qty"><button type="button" aria-label="Quitar uno de ${e(x.name)}" onclick="change(${i},-1)">−</button><b>${x.qty}</b><button type="button" aria-label="Agregar uno de ${e(x.name)}" onclick="change(${i},1)">+</button></span>${x.price ? `<span class="lp-line">${money(x.price * x.qty)}</span>` : ''}</span></div>`).join('');
    totals();
  };
  const mode = () => document.getElementById('order-mode')?.value === 'delivery' ? 'Delivery' : 'Retiro';
  function totals() {
    const box = document.getElementById('lp-totals'); if (!box || !data) return;
    const sub = subtotal(), f = S().deliveryFee, del = mode() === 'Delivery';
    if (!sub) { box.innerHTML = ''; return; }
    box.innerHTML = `<div><span>Subtotal</span><span>${money(sub)}</span></div>${del ? `<div><span>Envío</span><span>${f === null || f === undefined ? 'a confirmar' : f === 0 ? 'gratis' : money(f)}</span></div>` : ''}<div class="t"><span>Total</span><span>${money(sub + (del && f ? f : 0))}${del && (f === null || f === undefined) ? ' + envío' : ''}</span></div>${lines().some(x => x.demo) ? '<small>Precios de ejemplo: el local te confirma el total.</small>' : ''}`;
  }

  // ---------- club ----------
  let card = null, useReward = false;
  const clubOn = () => club().enabled !== false;
  async function loadCard() {
    const t = ls.get(TK); if (!t) { card = null; return null; }
    try { const r = await fetch(API + 'club/card/' + encodeURIComponent(t)); if (r.status === 404) { ls.set(TK, ''); card = null; return null; } if (r.ok) card = (await r.json()).card; } catch {}
    return card;
  }
  function chip() {
    let el = document.getElementById('lp-chip');
    if (!card || !clubOn()) { el?.remove(); return; }
    if (!el) { el = document.createElement('button'); el.id = 'lp-chip'; el.type = 'button'; el.className = 'lp-chip'; el.onclick = openCard; document.body.appendChild(el); }
    el.classList.toggle('ready', !!card.ready);
    el.innerHTML = card.ready ? '🎁 <span><b>¡Premio listo!</b> Usalo en tu pedido</span>' : `⭐ <span>Club Lupita <b>${card.stamps}/${card.goal}</b></span>`;
    place();
  }
  // en la portada, el botón del club va arriba de la frase de la NASA para no taparla
  function place() {
    const el = document.getElementById('lp-chip'), n = document.querySelector('.home-nasa'); if (!el || !n) return;
    const r = n.getBoundingClientRect(); el.style.bottom = (r.height && r.top < innerHeight ? Math.max(14, innerHeight - r.top + 10) : 14) + 'px';
  }
  addEventListener('resize', place); addEventListener('scroll', place, { passive: true });
  const stampsHtml = c => Array.from({ length: c.goal }, (_, i) => `<i class="${i < Math.min(c.stamps, c.goal) ? 'on' : ''} ${i === c.goal - 1 ? 'gift' : ''}">${i === c.goal - 1 ? '🎁' : i < c.stamps ? '🍕' : ''}</i>`).join('');
  async function openCard() {
    await loadCard(); chip(); if (!card) return;
    const c = card, left = Math.max(0, c.goal - c.stamps), invite = BASE + '?ref=' + c.token;
    dialog(`<div class="lp-card"><div class="k">CLUB DOÑA LUPITA</div><h3>Hola, ${e(c.name.split(' ')[0])} 👋</h3><div class="lp-stamps">${stampsHtml(c)}</div><p style="margin:12px 0 0;color:#faf6ef">${c.ready ? `🎁 <b>¡Completaste la tarjeta!</b><br>Tu premio: ${e(c.reward)}. Marcalo en tu próximo pedido.` : `<b style="color:#f0cf9c;font-size:18px">${c.stamps}</b> de ${c.goal} sellos · te ${left === 1 ? 'falta' : 'faltan'} ${left} para: ${e(c.reward)}`}</p></div>
      <p>Sumás 1 sello por cada pedido cobrado${c.minOrder ? ` desde ${money(c.minOrder)}` : ''}. Pedidos hechos: ${c.visits} · premios: ${c.redeemed}</p>
      ${c.refBonus ? `<p>🤝 <b>Invitá a un amigo:</b> cuando reciba su primer pedido, ganan <b>+${c.refBonus}</b> ${c.refBonus === 1 ? 'sello' : 'sellos'} los dos.</p><button type="button" class="lp-btn ghost" onclick="lpInvite('${e(invite)}')">Invitar a un amigo</button>` : ''}
      ${c.review ? `<a class="lp-btn ghost" href="${e(c.review)}" target="_blank" rel="noopener">⭐ Dejanos tu reseña en Google</a>` : ''}
      <a class="lp-btn" href="${c.ready ? 'carrito.html' : 'productos.html'}">${c.ready ? 'Usar mi premio' : 'Hacer un pedido'}</a>`);
  }
  window.lpOpenCard = openCard;
  window.lpInvite = async url => {
    const text = 'Pedí en Doña Lupita con mi link 🍕 y cuando te llegue el primer pedido ganamos un sello los dos en el club:';
    if (navigator.share) { try { await navigator.share({ title: 'Doña Lupita', text, url }); } catch {} } else open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank', 'noopener');
  };
  function clubBox() {
    const box = document.getElementById('lp-club'); if (!box) return;
    if (!clubOn() || !data) { box.hidden = true; return; }
    const c = club(); box.hidden = false;
    if (card?.ready) box.innerHTML = `<label><input type="checkbox" id="lp-use" ${useReward ? 'checked' : ''}> <span>🎁 Usar mi premio del club<br><small style="font-weight:400">${e(card.reward)} · sin cargo en este pedido</small></span></label>`;
    else box.innerHTML = `⭐ <b>Club Doña Lupita:</b> cuando el local cobre este pedido ${card ? `sumás 1 sello (vas ${card.stamps}/${card.goal})` : 'empezás tu tarjeta de sellos'}${c.minOrder ? ` si supera ${money(c.minOrder)}` : ''}. Con ${c.goal} sellos te llevás: ${e(c.reward)}.${card ? '<br><button type="button" onclick="lpOpenCard()">Ver mi tarjeta</button>' : ''}`;
    const u = document.getElementById('lp-use'); if (u) u.onchange = () => { useReward = u.checked; };
  }

  // ---------- formulario de pedido (carrito.html) ----------
  function setupForm() {
    const form = document.getElementById('whatsapp-order-form'); if (!form) return;
    const modeSel = document.getElementById('order-mode'), wrap = document.getElementById('delivery-address-wrap'), addr = document.getElementById('order-address');
    const syncMode = () => { const d = modeSel.value === 'delivery'; wrap.hidden = !d; addr.required = d; totals(); };
    modeSel.addEventListener('change', syncMode); syncMode();
    // datos guardados del último pedido
    try { const d = JSON.parse(localStorage.getItem('lupita-datos') || '{}'); ['order-name', 'order-phone', 'order-address'].forEach(k => { const el = document.getElementById(k); if (el && d[k] && !el.value) el.value = d[k]; }); } catch {}
    const fb = document.getElementById('order-feedback');
    const err = m => { fb.textContent = m; fb.hidden = false; fb.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    // sugerencia de bebida (una vez por visita)
    let askedDrinks = false;
    const dlg = document.getElementById('drinks-upsell');
    document.getElementById('drinks-add')?.addEventListener('click', () => { saveDraft(); location.href = 'bebidas.html'; });
    document.getElementById('drinks-skip')?.addEventListener('click', () => { dlg.close(); askedDrinks = true; form.requestSubmit(); });
    document.getElementById('drinks-dismiss')?.addEventListener('click', () => dlg.close());
    function saveDraft() { try { sessionStorage.setItem('lupita-draft', JSON.stringify({ name: form['order-name'].value, phone: form['order-phone'].value, mode: modeSel.value, address: addr.value, note: form['order-note'].value })); } catch {} }
    try { const d = JSON.parse(sessionStorage.getItem('lupita-draft') || 'null'); if (d) { form['order-name'].value = d.name || ''; form['order-phone'].value = d.phone || ''; modeSel.value = d.mode || 'pickup'; addr.value = d.address || ''; form['order-note'].value = d.note || ''; syncMode(); } } catch {}

    form.addEventListener('submit', async ev => {
      ev.preventDefault(); fb.hidden = true;
      const L = lines(); if (!L.length) return err('Elegí al menos un producto para preparar tu pedido.');
      const name = form['order-name'].value.trim(), phone = form['order-phone'].value.trim(), m = mode(), address = addr.value.trim(), notes = form['order-note'].value.trim();
      if (!name) return err('Escribí tu nombre.');
      if (phone.replace(/\D/g, '').length < 8) return err('Escribí tu número de WhatsApp para que el local te confirme el pedido.');
      if (m === 'Delivery' && !address) return err('Escribí la dirección de entrega.');
      if (!askedDrinks && dlg?.showModal && !L.some(x => x.category === 'Bebidas') && products().some(p => p.category === 'Bebidas')) { askedDrinks = true; dlg.showModal(); return; }
      const btn = document.getElementById('consultar'); btn.disabled = true; const label = btn.innerHTML; btn.textContent = 'Enviando…';
      let order = null, netFail = false;
      try {
        const r = await fetch(API + 'order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, phone, mode: m, address, notes, items: L.map(x => ({ id: x.id, variant: x.variant, qty: x.qty, ...(x.half ? { half: x.half } : {}) })), ...(clubOn() ? { clubToken: ls.get(TK) || undefined, useReward: useReward || undefined, ref: ls.get(RK) || undefined } : {}) }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) order = j; else if (r.status < 500) { btn.disabled = false; btn.innerHTML = label; if (r.status === 409) await load(); window.renderCart(); return err(j.error || 'Revisá los datos del pedido.'); } else netFail = true;
      } catch { netFail = true; }
      try { localStorage.setItem('lupita-datos', JSON.stringify({ 'order-name': name, 'order-phone': phone, 'order-address': address })); sessionStorage.removeItem('lupita-draft'); } catch {}
      const msg = waText(order, { name, phone, mode: m, address, notes }, L);
      const link = 'https://wa.me/' + S().phone + '?text=' + encodeURIComponent(msg);
      try { localStorage.setItem(LAST, JSON.stringify({ at: Date.now(), items: L.map(x => ({ id: x.id, variant: x.variant, qty: x.qty, ...(x.half ? { half: x.half } : {}) })) })); } catch {}
      if (order?.track) try { localStorage.setItem(TRK, JSON.stringify({ t: order.track, id: order.id, at: Date.now() })); } catch {}
      writeCart([]); bar();
      const c = order?.club; useReward = false;
      if (c?.token) ls.set(TK, c.token); if (c?.isNew) ls.set(RK, '');
      await loadCard(); chip();
      const wa = !order || order.whatsapp;
      const side = form.closest('.cart-side') || form.parentElement;
      side.innerHTML = `<div class="lp-done">${order ? `<span class="tag">PEDIDO #${order.id}</span><h2>¡Pedido recibido!</h2><p>Doña Lupita ya lo tiene en su panel. ${wa ? 'Mandáselo también por WhatsApp para que lo vean al instante.' : `Te van a escribir al <b>${e(phone)}</b> para confirmar el total y la entrega.`}</p>` : `<span class="tag">ÚLTIMO PASO</span><h2>Mandalo por WhatsApp</h2><p>No pudimos conectar con el local. Mandá tu pedido por WhatsApp para que les llegue.</p>`}
        ${c ? `<div class="lp-club">${c.rewardUsed ? '🎁 <b>¡Usaste tu premio del club!</b> Va sin cargo en este pedido.' : `⭐ <b>Club Doña Lupita:</b> cuando el local cobre tu pedido se suma tu sello${club().minOrder ? ` (pedidos desde ${money(club().minOrder)})` : ''}.${card ? ` Vas ${card.stamps}/${card.goal}.` : ''}`}${card ? '<br><button type="button" onclick="lpOpenCard()">Ver mi tarjeta del club</button>' : ''}</div>` : ''}
        ${order?.track ? `<div class="lp-trk-inline" id="lp-trk-inline"></div><button type="button" class="lp-btn" onclick="lpTrack('${e(order.track)}')">Seguir mi pedido en vivo</button>` : ''}
        ${wa ? `<a class="lp-btn wa" href="${e(link)}" target="_blank" rel="noopener">Enviar por WhatsApp ↗</a>` : ''}
        <a class="lp-btn ghost" href="productos.html">Volver a la carta</a></div>`;
      window.renderCart(); if (order?.track) trackInline(order.track);
      side.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  function waText(order, d, L) {
    const f = S().deliveryFee, sub = L.reduce((a, x) => a + x.price * x.qty, 0), del = d.mode === 'Delivery';
    return `Hola Doña Lupita! ${order ? 'Te mando mi pedido #' + order.id : 'Quiero hacer este pedido'}:\n` + L.map(x => `• ${x.qty} × ${x.name}${x.variant && x.variant !== 'Porción' ? ' (' + x.variant + ')' : ''} — ${money(x.price * x.qty)}`).join('\n') +
      `\nSubtotal: ${money(sub)}` + (del ? `\nEnvío: ${f === null || f === undefined ? 'a confirmar' : f === 0 ? 'gratis' : money(f)}` : '') +
      `\n${del ? 'Envío a domicilio' : 'Retiro en el local'} — ${d.name}\nMi WhatsApp: ${d.phone}` + (del ? `\nDirección: ${d.address}` : '') + (d.notes ? `\nIndicaciones: ${d.notes}` : '') +
      (order?.club?.rewardUsed && card ? `\n🎁 Uso mi premio del club: ${card.reward}` : '') + '\n¿Me confirman disponibilidad y total final?';
  }

  // ---------- carga ----------
  async function load() {
    try {
      const r = await fetch(API + 'catalog', { cache: 'no-store' });
      if (!r.ok) throw 0;
      const j = await r.json(); data = { products: j.products, settings: j.settings };
      try { sessionStorage.setItem(CACHE, JSON.stringify(data)); } catch {}
    } catch { if (!data) document.getElementById('variety-products') && (document.getElementById('variety-products').innerHTML = '<p>No pudimos cargar la carta. Revisá tu conexión y volvé a intentar.</p>'); }
  }
  function paint() { count(); promoPill(); window.renderCategories(); window.renderVarieties(); window.renderCart(); clubBox(); bar(); topSection(); repeatSlot(); demoBits(); trackPill(); }

  // ---------- barra fija del carrito ----------
  function bar() {
    if (/carrito\.html$/.test(location.pathname)) { document.getElementById('lp-bar')?.remove(); document.body.classList.remove('lp-has-bar'); return; }
    const L = lines(), n = L.reduce((a, x) => a + x.qty, 0);
    let b = document.getElementById('lp-bar');
    if (!n) { if (b) b.classList.remove('on'); document.body.classList.remove('lp-has-bar'); return; }
    if (!b) { b = document.createElement('a'); b.id = 'lp-bar'; b.href = 'carrito.html'; document.body.appendChild(b); }
    b.innerHTML = `<span class="lp-bar-cart" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h2l2 10h10l2-7H7"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg><b class="cartcount">${n}</b></span><span class="lp-bar-t">Ver carrito · ${n === 1 ? '1 producto' : n + ' productos'}</span><span class="lp-bar-p">${data ? money(subtotal()) : ''}</span>`;
    requestAnimationFrame(() => b.classList.add('on')); document.body.classList.add('lp-has-bar');
  }

  // ---------- repetir el último pedido ----------
  const LAST = 'lupita-ultimo', TRK = 'lupita-track';
  function lastOrder() { try { const o = JSON.parse(localStorage.getItem(LAST) || 'null'); if (!o || !data) return null; const items = o.items.filter(x => { const p = byId(x.id); if (!p || p.soldOut || !p.variants.some(v => v.name === x.variant)) return false; if (x.half) { const h = byId(x.half); return h && !h.soldOut && h.variants.some(v => v.name === x.variant); } return true; }); return items.length ? { ...o, items } : null; } catch { return null; } }
  function repeatHtml(tone) {
    const o = lastOrder(); if (!o) return '';
    const names = o.items.map(x => { const p = byId(x.id), h = x.half && byId(x.half); return (x.qty > 1 ? x.qty + ' × ' : '') + (h ? `½ ${p.name} + ½ ${h.name}` : p.name); });
    const days = Math.floor((Date.now() - o.at) / 864e5), when = days < 1 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
    return `<div class="lp-repeat ${tone || ''}"><div><small>Tu último pedido · ${when}</small><b>${e(names.slice(0, 3).join(', ') + (names.length > 3 ? ` y ${names.length - 3} más` : ''))}</b></div><button type="button" onclick="lpRepeat()">↻ Pedir lo mismo</button></div>`;
  }
  function repeatSlot() { const el = document.getElementById('lp-repeat-slot'); if (el) el.innerHTML = readCart().length ? '' : repeatHtml(); }
  window.lpRepeat = () => {
    const o = lastOrder(); if (!o) return;
    const c = readCart(); o.items.forEach(x => { const i = c.findIndex(y => sameLine(y, x.id, x.variant, x.half)); if (i >= 0) c[i].qty += x.qty; else c.push({ ...x }); });
    writeCart(c); toast('Listo: cargamos tu último pedido en el carrito.');
    if (document.getElementById('cartitems')) { window.renderCart(); } else location.href = 'carrito.html';
  };

  // ---------- los más pedidos (portada) ----------
  let topIds = null;
  async function topSection() {
    const hero = document.querySelector('main.full'); if (!hero || !data) return;
    if (!topIds) { try { const r = await fetch(API + 'top'); topIds = r.ok ? (await r.json()).ids || [] : []; } catch { topIds = []; } }
    const fav = ['Pizzas', 'Empanadas', 'Minutas', 'Menú del día'];
    let list = topIds.map(byId).filter(p => p && !p.soldOut);
    if (list.length < 6) products().filter(p => !p.soldOut && fav.includes(p.category) && !list.includes(p)).sort((a, b) => fav.indexOf(a.category) - fav.indexOf(b.category)).forEach(p => { if (list.length < 6) list.push(p); });
    list = list.slice(0, 8); if (!list.length) return;
    let sec = document.getElementById('lp-top');
    if (!sec) { sec = document.createElement('section'); sec.id = 'lp-top'; sec.className = 'lp-top'; hero.after(sec); }
    sec.innerHTML = `<div class="lp-top-h"><span class="tag">Los más pedidos</span><h2>Lo que más sale<br>de nuestro horno.</h2></div>${repeatHtml('dark')}<div class="lp-top-row">${list.map((p, k) => `<article class="lp-top-card variety-card" onclick="lpSheet('${e(p.id)}')"><span class="lp-rank">${k + 1}</span><img loading="lazy" src="${e(pic(p.image))}" alt="${e(p.name)}" onerror="this.onerror=null;this.src='assets/pizza_compartir.webp'"><div><small>${e(p.category)}</small><h3>${e(p.name)}</h3><span>${p.variants.length > 1 ? 'Desde ' : ''}${money(Math.min(...p.variants.map(v => v.price)))}</span></div><button type="button" aria-label="Agregar ${e(p.name)}" onclick="event.stopPropagation();add('${e(p.id)}')">+</button></article>`).join('')}</div><a class="lp-top-all" href="productos.html">Ver toda la carta →</a>`;
  }

  // ---------- seguimiento del pedido en vivo ----------
  const STEPS = o => [['pendiente', 'Recibido', 'El local ya tiene tu pedido.'], ['confirmado', 'En el horno', 'Lo confirmaron y lo están preparando.'], ['encamino', o.mode === 'Delivery' ? 'En camino' : 'Listo para retirar', o.mode === 'Delivery' ? 'Salió el delivery hacia tu casa.' : 'Pasá a buscarlo por Don Bosco 314.'], ['entregado', 'Entregado', '¡Que lo disfrutes!']];
  async function getTrack(t) { const r = await fetch(API + 'track/' + encodeURIComponent(t), { cache: 'no-store' }); if (r.status === 404) return { gone: true }; if (!r.ok) throw 0; return r.json(); }
  function trackHtml(o) {
    if (o.status === 'cancelado') return `<div class="lp-trk"><p class="lp-err">Este pedido fue cancelado. Si tenés dudas, escribile al local.</p></div>`;
    const st = STEPS(o), cur = Math.max(0, st.findIndex(s => s[0] === o.status));
    const hh = n => n ? new Date(n).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="lp-trk"><ol>${st.map((s, k) => `<li class="${k < cur ? 'ok' : k === cur ? 'now' : ''}"><i>${k < cur ? '✓' : k + 1}</i><div><b>${s[1]}</b>${k === cur ? `<small>${s[2]}</small>` : ''}${k === 0 ? `<em>${hh(o.created)}</em>` : k === 1 && o.confirmedAt ? `<em>${hh(o.confirmedAt)}</em>` : k === 3 && o.doneAt ? `<em>${hh(o.doneAt)}</em>` : ''}</div></li>`).join('')}</ol>
      <div class="lp-trk-sum">${o.items.map(x => `<span>${x.qty} × ${e(x.name)}${x.variant && x.variant !== 'Porción' ? ' (' + e(x.variant) + ')' : ''}${x.reward ? ' 🎁' : ''}</span>`).join('')}<b>Total ${money(o.total + (o.delivery || 0))}</b></div>
      ${cur < 3 ? '<p class="lp-trk-live"><span></span> Se actualiza solo</p>' : ''}</div>`;
  }
  let trkTimer = null;
  window.lpTrack = async function (t) {
    clearTimeout(trkTimer);
    let o; try { o = await getTrack(t); } catch { toast('No pudimos ver el estado. Probá de nuevo en un rato.'); return; }
    if (o.gone) { try { if (JSON.parse(localStorage.getItem(TRK) || '{}').t === t) localStorage.removeItem(TRK); } catch {} dialog('<h3>Pedido no encontrado</h3><p>El link no es válido o el pedido ya no está disponible.</p>'); trackPill(); return; }
    const d = document.getElementById('lp-dialog');
    if (d?.open && d.dataset.trk === t) d.querySelector('.in').innerHTML = `<span class="lp-kicker">Pedido #${o.id}</span><h3>Seguí tu pedido</h3>` + trackHtml(o);
    else { const nd = dialog(`<span class="lp-kicker">Pedido #${o.id}</span><h3>Seguí tu pedido</h3>` + trackHtml(o)); nd.dataset.trk = t; nd.addEventListener('close', () => { clearTimeout(trkTimer); delete nd.dataset.trk; }, { once: true }); }
    if (['entregado', 'cancelado'].includes(o.status)) { try { if (JSON.parse(localStorage.getItem(TRK) || '{}').t === t) localStorage.removeItem(TRK); } catch {} trackPill(); return; }
    trkTimer = setTimeout(() => { if (document.getElementById('lp-dialog')?.dataset.trk === t) lpTrack(t); }, 15000);
  };
  async function trackInline(t) {
    const el = document.getElementById('lp-trk-inline'); if (!el) return;
    try { const o = await getTrack(t); if (!o.gone) el.innerHTML = trackHtml(o); } catch {}
    if (document.getElementById('lp-trk-inline')) setTimeout(() => trackInline(t), 15000);
  }
  let pillChecked = false;
  async function trackPill() {
    let a; try { a = JSON.parse(localStorage.getItem(TRK) || 'null'); } catch {}
    let p = document.getElementById('lp-trk-pill');
    if (!a || Date.now() - a.at > 12 * 36e5 || /carrito\.html$/.test(location.pathname) && document.getElementById('lp-trk-inline')) { p?.remove(); if (a && Date.now() - a.at > 12 * 36e5) localStorage.removeItem(TRK); return; }
    if (!p) { p = document.createElement('button'); p.type = 'button'; p.id = 'lp-trk-pill'; p.onclick = () => lpTrack(a.t); document.body.appendChild(p); }
    p.innerHTML = `<span></span>Pedido #${a.id} · ver estado`;
    if (pillChecked) return; pillChecked = true;
    try { const o = await getTrack(a.t); if (o.gone || ['entregado', 'cancelado'].includes(o.status)) { localStorage.removeItem(TRK); p.remove(); return; } p.innerHTML = `<span></span>Pedido #${o.id} · ${STEPS(o).find(s => s[0] === o.status)?.[1] || 'ver estado'}`; } catch {}
  }
  try { const t = new URLSearchParams(location.search).get('pedido'); if (/^[a-z0-9]{8,40}$/.test(t || '')) { const q = new URLSearchParams(location.search); q.delete('pedido'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); addEventListener('load', () => lpTrack(t)); } } catch {}

  // ---------- aviso de demo ----------
  function demoBits() {
    if (!document.querySelector('meta[name="robots"]')) { const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow'; document.head.appendChild(m); }
    const brand = document.querySelector('header .brand');
    if (brand && !document.getElementById('lp-demo-badge')) { const b = document.createElement('span'); b.id = 'lp-demo-badge'; b.textContent = 'DEMO'; b.title = 'Página de demostración'; b.onclick = () => dialog('<span class="lp-kicker">Zenix AR</span><h3>Página de demostración</h3><p>Esta web es una propuesta de muestra para Doña Lupita. Los pedidos que hagas acá no le llegan al local.</p><p>Para pedir de verdad, escribile a Doña Lupita por WhatsApp.</p>'); brand.after(b); }
    const form = document.getElementById('whatsapp-order-form');
    if (form && !document.getElementById('lp-demo-note')) { const n = document.createElement('p'); n.id = 'lp-demo-note'; n.className = 'lp-demo-note'; n.innerHTML = '<b>Página de demostración.</b> Los pedidos que hagas acá no le llegan a Doña Lupita.'; form.prepend(n); }
  }
  // visitas: una por página por sesión; ?de=nico deja una etiqueta para saber quién entró (queda guardada en su celular)
  function visit() { try { const pg = (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index'; const k = 'lupita-visit-' + pg; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); fetch(API + 'visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: 'tienda', path: pg + (location.search.includes('c=') ? ' · ' + (new URLSearchParams(location.search).get('c') || '') : ''), tag: ls.get('lupita-de') || undefined, me: ls.get('lupita-yo') === '1' }), keepalive: true }).catch(() => {}); } catch {} }
  try { const q = new URLSearchParams(location.search); if (/^[a-z0-9-]{1,30}$/i.test(q.get('de') || '')) { ls.set('lupita-de', q.get('de').toLowerCase()); q.delete('de'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } if (q.get('yo') === '1') { ls.set('lupita-yo', '1'); q.delete('yo'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } } catch {}
  async function start() {
    setupForm(); paint(); visit();
    await load(); paint();
    await loadCard(); chip(); clubBox();
    if (openCardOnLoad) openCard();
  }
  // Al volver atrás, el navegador restaura la portada desde su memoria con el video en pausa: lo vuelve a arrancar.
  addEventListener('pageshow', ev => {
    const v = document.querySelector('main.full video'); if (!v) return;
    // Chrome en Android a veces deja el video congelado aunque se le dé play: en la portada, volver = recargar.
    if (ev.persisted) { location.reload(); return; }
    const go = () => { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    if (ev.persisted || v.paused) { go(); setTimeout(() => { if (v.paused) { v.load(); go(); } }, 600); }
    if (ev.persisted) { count(); load().then(paint); }
  });
  (function watchVideo() {
    const v = document.querySelector('main.full video'); if (!v) return;
    let last = -1, tries = 0;
    const kick = () => { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    setInterval(() => { if (document.hidden) return; if (v.currentTime === last && tries < 3) { tries++; if (tries === 2) v.load(); kick(); } else if (v.currentTime !== last) tries = 0; last = v.currentTime; }, 1500);
    ['touchstart', 'click'].forEach(e => addEventListener(e, kick, { passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  })();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0)); else start();
})();

/* Tienda pública */
let category='Todas',talle='',sort='',query='';
let cart=[];try{cart=JSON.parse(sessionStorage.getItem('usmc-cart')||'[]')}catch{}
let lastOrder=null,pmSel=null,pmWait=false;
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const saveCart=()=>{try{sessionStorage.setItem('usmc-cart',JSON.stringify(cart))}catch{}};
const priceHtml=p=>`${money(p.price)}${p.oldPrice>p.price?` <s class="old">${money(p.oldPrice)}</s>`:''}`;
const offPct=p=>p.oldPrice>p.price?Math.round((1-p.price/p.oldPrice)*100):0;
const active=()=>db.products.filter(p=>p.active!==false);
const inCart=(id,t)=>cart.find(i=>i.id===id&&i.t===t)?.qty||0;

function cleanCart(){cart=cart.filter(i=>{const p=prod(i.id);if(!p||p.active===false)return false;i.qty=Math.min(i.qty,stockOf(p,i.t));return i.qty>0})}
function subtotal(){return cart.reduce((a,i)=>a+prod(i.id).price*i.qty,0)}
function shipping(mode){const s=db.settings;return mode==='Envío'&&subtotal()<(+s.freeFrom||Infinity)?+s.shipping||0:0}

function renderChips(){
  const cats=['Todas',...new Set(active().map(p=>p.cat))];
  if(!cats.includes(category))category='Todas';
  $('#chips').innerHTML=cats.map(c=>`<button type="button" data-cat="${esc(c)}" class="${c===category?'on':''}" aria-pressed="${c===category}">${esc(c)}</button>`).join('');
  const cs=$('#catsel');if(cs)cs.innerHTML=cats.map(c=>`<option value="${esc(c)}" ${c===category?'selected':''}>${c==='Todas'?'Todos los modelos':esc(c)}</option>`).join('');
}
function renderGrid(){
  const q=norm(query.trim());
  let rows=active().filter(p=>(category==='Todas'||p.cat===category)&&(!talle||stockOf(p,+talle)>0)&&norm(p.name+' '+p.desc+' '+p.cat).includes(q));
  if(sort==='asc')rows.sort((a,b)=>a.price-b.price);else if(sort==='desc')rows.sort((a,b)=>b.price-a.price);else if(sort==='az')rows.sort((a,b)=>a.name.localeCompare(b.name,'es'));
  else rows.sort((a,b)=>(b.featured-a.featured)||(String(b.img).startsWith('photo')-String(a.img).startsWith('photo')));
  $('#cat-sub').textContent=`${rows.length} ${rows.length===1?'modelo':'modelos'}${talle?` con talle ${talle} disponible`:''}`;
  $('#grid').innerHTML=rows.length?rows.map(p=>{
    const out=totalStock(p)===0;
    const tag=out?'<span class="tag out">Agotado</span>':p.tag?`<span class="tag">${esc(p.tag)}</span>`:offPct(p)?`<span class="tag off">-${offPct(p)}%</span>`:'';
    return `<article class="card">${tag}<button class="open" type="button" data-open="${p.id}" aria-label="Ver ${esc(p.name)}">${photo(p)}</button><h3>${esc(p.name)}</h3><p class="d">${esc(p.desc)}</p><div class="price">${priceHtml(p)}</div><p class="tl">${(()=>{const av=SIZES.filter(t=>stockOf(p,t)>0);return av.length?`Talles ${av[0]}–${av[av.length-1]}`:'Sin stock'})()}</p><button type="button" class="pick" data-open="${p.id}">${out?'Avisame cuando llegue':'Elegir talle <span aria-hidden="true">→</span>'}</button></div></article>`}).join('')
   :`<div class="none">No encontramos modelos con esos filtros.<br><button type="button" id="clear">Limpiar filtros</button></div>`;
}
function renderCount(){const n=cart.reduce((a,i)=>a+i.qty,0);$$('.js-n').forEach(e=>e.textContent=n);$('#fab').hidden=false}
let formKeep=null;
function keepForm(){const f=$('#co');if(!f)return;formKeep={pay:f.pay.value,mode:f.mode.value,name:f.name.value,phone:f.phone.value,address:f.address.value,note:f.note.value}}
function restoreForm(){const f=$('#co');if(!f||!formKeep)return;f.mode.value=formKeep.mode;f.pay.value=formKeep.pay||'Efectivo';f.name.value=formKeep.name;f.phone.value=formKeep.phone;f.address.value=formKeep.address;f.note.value=formKeep.note;updTotals()}
function renderDrawer(){
  if(!lastOrder)keepForm();
  const d=$('#drawer');
  if(lastOrder){
    const o=lastOrder,wa=String(db.settings.wa||'').replace(/\D/g,'');
    const txt=`Hola! Hice el pedido #${o.id} en la web.\n`+o.items.map(i=>`• ${i.qty} × ${i.name} (talle ${i.t})`).join('\n')+`\nTotal: ${money(o.total)}\n${o.mode==='Envío'?'Envío a '+o.address:'Retiro en el local'}\nPago: ${o.pay||'Efectivo'}`;
    d.innerHTML=`<div class="dr-h"><h3>Pedido enviado</h3><button type="button" data-close aria-label="Cerrar">×</button></div><div class="dr-b"><div class="ok"><div class="big">✓</div><h3>¡Gracias, ${esc(o.name.split(' ')[0])}!</h3><p>Recibimos tu pedido <b>#${o.id}</b> por ${money(o.total)}. Te vamos a escribir al ${esc(o.phone)} para confirmar y coordinar el pago${o.mode==='Envío'?' y el envío':' y el retiro'}.</p>${o.pay==='Transferencia'&&db.settings.alias?`<p class="payb">Podés transferir a este alias:<br><b>${esc(db.settings.alias)}</b>${db.settings.payNote?`<br><small>${esc(db.settings.payNote)}</small>`:''}</p>`:''}${wa?`<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(txt)}">Avisar por WhatsApp</a>`:''}<button class="btn ghost" type="button" data-close>Seguir viendo modelos</button><p class="hint" style="margin-top:14px">Demo: el pedido ya aparece en el panel de administración.</p></div></div>`;return}
  cleanCart();
  const sub=subtotal();
  d.innerHTML=`<div class="dr-h"><h3>Mi pedido</h3><button type="button" data-close aria-label="Cerrar">×</button></div>
  <div class="dr-b">${cart.length?`${cart.map((i,k)=>{const p=prod(i.id);return `<div class="ci">${photo(p)}<div><b>${esc(p.name)}</b><small>Talle ${i.t} · ${money(p.price)}</small></div><div class="qty"><button type="button" data-q="${k}" data-d="-1" aria-label="Menos">−</button><span>${i.qty}</span><button type="button" data-q="${k}" data-d="1" aria-label="Más" ${i.qty>=stockOf(p,i.t)?'disabled':''}>+</button></div></div>`}).join('')}
  <form id="co" novalidate>
    <div class="seg"><label><input type="radio" name="mode" value="Retiro" checked>Retiro en el local</label><label><input type="radio" name="mode" value="Envío">Envío</label></div>
    <div class="seg"><label><input type="radio" name="pay" value="Efectivo" checked>Efectivo</label><label><input type="radio" name="pay" value="Transferencia">Transferencia</label></div>
    <label class="f">Nombre y apellido<input name="name" required autocomplete="name" maxlength="60"></label>
    <label class="f">Teléfono / WhatsApp<input name="phone" required inputmode="tel" autocomplete="tel" maxlength="25" placeholder="2901 …"></label>
    <label class="f" id="addr" hidden>Dirección de entrega<input name="address" autocomplete="street-address" maxlength="120"></label>
    <label class="f">Aclaraciones (opcional)<textarea name="note" maxlength="300"></textarea></label>
    <div class="sum"><div><span>Subtotal</span><span>${money(sub)}</span></div><div id="shl" hidden><span>Envío</span><span id="shv"></span></div><div class="tot"><span>Total</span><span id="tv">${money(sub)}</span></div></div>
    <p class="hint" id="fs" hidden></p>
    <button class="btn" type="submit">Confirmar pedido</button><p class="hint" style="margin-top:10px;text-align:center">Todavía no pagás nada: te confirmamos disponibilidad y coordinamos.</p>
  </form>`:`<div class="empty">Tu pedido está vacío.<br>Elegí un talle en cualquier modelo para sumarlo.</div>`}</div>`;
  restoreForm();
}
function updTotals(){
  const f=$('#co');if(!f)return;const m=f.mode.value,s=shipping(m);
  $('#addr').hidden=m!=='Envío';$('#shl').hidden=m!=='Envío';
  $('#shv').textContent=s?money(s):(+db.settings.freeFrom?'Gratis':'A coordinar');
  $('#tv').textContent=money(subtotal()+s);
  const ff=+db.settings.freeFrom||0,fs=$('#fs');
  if(fs){const miss=ff-subtotal();fs.hidden=!(m==='Envío'&&ff&&miss>0&&+db.settings.shipping>0);fs.textContent=`Sumá ${money(miss)} más y el envío es gratis.`}
}
let lastFocus=null;
function openCart(){lastFocus=document.activeElement;lastOrder=null;renderDrawer();const d=$('#drawer');d.inert=false;d.classList.add('on');$('#scrim').classList.add('on');d.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';setTimeout(()=>d.querySelector('[data-close]')?.focus(),50)}
function closeCart(){const d=$('#drawer'),was=d.classList.contains('on');lastOrder=null;d.classList.remove('on');$('#scrim').classList.remove('on');d.setAttribute('aria-hidden','true');d.inert=true;document.body.style.overflow='';if(was&&lastFocus&&lastFocus.focus)lastFocus.focus()}
$('#drawer').inert=true;
function add(id,t,n=1){
  const p=prod(id),cur=cart.find(i=>i.id===id&&i.t===t);
  if(stockOf(p,t)<(cur?cur.qty:0)+n){toast('No hay más stock de ese talle');return false}
  cur?cur.qty+=n:cart.push({id,t,qty:n});saveCart();rerender();
  $('#open-cart').classList.remove('bump');void $('#open-cart').offsetWidth;$('#open-cart').classList.add('bump');
  toast(`${p.name} · talle ${t} agregado`);return true;
}
function waitHtml(p){
  const out=SIZES.filter(t=>stockOf(p,t)===0);if(!out.length)return '';
  if(!pmWait)return `<button class="lnk" type="button" data-wl>🔔 ¿No está tu talle? Avisame cuando llegue</button>`;
  return `<form class="wl" id="wf"><b>Te avisamos cuando haya stock</b><div class="wl-r"><select name="t" aria-label="Talle">${out.map(t=>`<option>${t}</option>`).join('')}</select><input name="name" placeholder="Tu nombre" required maxlength="60"><input name="phone" placeholder="WhatsApp" inputmode="tel" required maxlength="25"></div><button class="btn sm" type="submit">Avisarme</button></form>`}
function openGuide(){
  const d=$('#sg');d.innerHTML=`<div class="ed"><div class="ed-h"><h3>Guía de talles</h3><button type="button" data-sgclose aria-label="Cerrar">×</button></div><div class="ed-b"><p class="hint" style="margin:12px 0">Apoyá el pie en una hoja, marcá desde el talón hasta el dedo más largo y medí. Buscá el largo más cercano. Es una referencia: puede variar un poco según el modelo.</p><table class="gt"><thead><tr><th>Talle</th><th>Largo del pie</th></tr></thead><tbody>${SIZES.map(t=>`<tr><td><b>${t}</b></td><td>${(t/1.5-1.5).toFixed(1).replace('.',',')} cm</td></tr>`).join('')}</tbody></table><p class="hint" style="margin-top:12px">Si dudás entre dos talles, elegí el más grande o consultanos.</p></div></div>`;d.showModal()}
function openProduct(id){
  const p=prod(id);pmSel=null;pmWait=false;const dlg=$('#pm');
  const draw=()=>{dlg.innerHTML=`<div class="pm" style="position:relative"><button class="pm-x" type="button" data-pmclose aria-label="Cerrar">×</button>${photo(p)}<div class="pm-b"><span class="pill ${totalStock(p)?'ok':'bad'}" style="align-self:flex-start">${totalStock(p)?(p.tag||p.cat):'Agotado'}</span><h2>${esc(p.name)}</h2><div class="price">${priceHtml(p)}</div><p class="d">${esc(p.desc)}. ${esc(p.cat)}.</p><b style="font-size:14px;margin-top:6px">Elegí tu talle</b><div class="pm-sz">${SIZES.map(t=>{const s=stockOf(p,t)-inCart(id,t);return `<button type="button" data-pt="${t}" class="${pmSel===t?'on':''}" ${s>0?'':'disabled'}><b>${t}</b><small>${stockOf(p,t)===0?'Sin stock':s<=0?'En tu pedido':stockOf(p,t)<=2?(stockOf(p,t)===1?'Último par':'Últimos '+stockOf(p,t)):'Disponible'}</small></button>`}).join('')}</div><button class="btn" type="button" data-pmadd ${pmSel?'':'disabled'} style="margin-top:8px">${pmSel?`Agregar talle ${pmSel}`:'Elegí un talle'}</button><button class="lnk" type="button" data-sg>📏 Guía de talles</button>${waitHtml(p)}</div></div>`};
  dlg._draw=draw;dlg._id=id;draw();dlg.showModal();
}
function rerender(){
  renderChips();renderGrid();renderCount();
  const s=db.settings;$('#foot-info').textContent=[s.name,s.address,s.hours].filter(Boolean).join(' · ');
  const sel=$('#talle-filter');if(sel.options.length<2)SIZES.forEach(t=>sel.add(new Option(t,t)));
  if($('#pm').open&&$('#pm')._draw)$('#pm')._draw();
  if($('#drawer').classList.contains('on')&&!lastOrder&&!document.activeElement?.closest?.('#co'))renderDrawer();
}
window.rerender=rerender;

document.addEventListener('click',e=>{
  const g=s=>e.target.closest(s);let b;
  if(b=g('[data-cat]')){category=b.dataset.cat;rerender()}
  else if(g('#clear')){category='Todas';talle='';query='';sort='';$('#q').value='';$('#talle-filter').value='';$('#sort').value='';rerender()}
  else if(b=g('[data-add]')){add(b.dataset.add,+b.dataset.t)}
  else if(b=g('[data-open]')){openProduct(b.dataset.open)}
  else if(g('[data-pmclose]')){$('#pm').close()}
  else if(g('[data-sg]')){openGuide()}
  else if(g('[data-sgclose]')||e.target===$('#sg')){$('#sg').close()}
  else if(g('[data-wl]')){pmWait=true;$('#pm')._draw();$('#wf')?.name.focus()}
  else if(b=g('[data-pt]')){pmSel=+b.dataset.pt;$('#pm')._draw()}
  else if(g('[data-pmadd]')){if(pmSel&&add($('#pm')._id,pmSel)){$('#pm').close()}}
  else if(g('#open-cart')||g('#fab')){openCart()}
  else if(g('[data-close]')||g('#scrim')){closeCart()}
  else if(b=g('[data-q]')){const i=cart[+b.dataset.q];if(i){i.qty+=+b.dataset.d;if(i.qty<=0)cart.splice(+b.dataset.q,1);saveCart();renderDrawer();rerender()}}
  else if(e.target===$('#pm')){$('#pm').close()}
});
document.addEventListener('change',e=>{if(e.target.name==='mode')updTotals();if(e.target.id==='catsel'){category=e.target.value;rerender()}});
document.addEventListener('input',e=>{if(e.target.closest&&e.target.closest('#co'))e.target.style.borderColor=''});
document.addEventListener('submit',e=>{
  if(e.target.id==='wf'){e.preventDefault();const f=e.target,id=$('#pm')._id;
    if(f.phone.value.replace(/\D/g,'').length<8){f.phone.focus();toast('Escribí un WhatsApp válido');return}
    db.waitlist.push({id:Math.max(0,...db.waitlist.map(w=>w.id))+1,prodId:id,t:+f.t.value,name:f.name.value.trim(),phone:f.phone.value.trim(),ts:Date.now(),done:false});save();pmWait=false;$('#pm').close();toast('Listo, te avisamos apenas llegue');return}
  if(e.target.id!=='co')return;e.preventDefault();
  const f=e.target,v=n=>f[n].value.trim();
  const mode=f.mode.value;let bad=null;
  if(v('name').length<3)bad=f.name;else if(v('phone').replace(/\D/g,'').length<8)bad=f.phone;else if(mode==='Envío'&&v('address').length<5)bad=f.address;
  if(bad){bad.focus();bad.style.borderColor='var(--bad)';toast(bad===f.name?'Escribí tu nombre y apellido':bad===f.phone?'Escribí un teléfono para poder contactarte':'Escribí la dirección de entrega');return}
  cleanCart();if(!cart.length){toast('Tu pedido quedó vacío');return}
  const ship=shipping(mode),items=cart.map(i=>({id:i.id,name:prod(i.id).name,t:i.t,qty:i.qty,price:prod(i.id).price}));
  const id=Math.max(999,...db.orders.map(o=>o.id))+1;
  const o={id,ts:Date.now(),name:v('name'),phone:v('phone'),mode,address:mode==='Envío'?v('address'):'',note:v('note'),status:'nuevo',pay:f.pay.value,items,shipping:ship,total:items.reduce((a,i)=>a+i.price*i.qty,0)+ship};
  db.orders.push(o);save();cart=[];saveCart();formKeep=null;lastOrder=o;renderDrawer();rerender();
});
$('#q').addEventListener('input',e=>{query=e.target.value;renderGrid()});
$('#talle-filter').addEventListener('change',e=>{talle=e.target.value;renderGrid()});
$('#sort').addEventListener('change',e=>{sort=e.target.value;renderGrid()});
addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#drawer').classList.contains('on'))closeCart()});
rerender();

/* Panel de administración (demo: guarda todo en este navegador) */
(function(){
const root=$('#admin');
let tab='resumen',oview='nuevo',pq='',oq='',editing=null;
const ses=()=>sessionStorage.getItem('usmc-admin')==='1';
const orderTotal=o=>o.total??(o.items.reduce((a,i)=>a+i.price*i.qty,0)+(o.shipping||0));
const fdate=ts=>new Date(ts).toLocaleString('es-AR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const waNum=p=>{p=String(p||'').replace(/\D/g,'').replace(/^0+/,'');if(p.startsWith('54'))return p;p=p.replace(/^(\d{2,4})15(\d{6,7})$/,'$1$2');return '549'+p};
const nNew=()=>db.orders.filter(o=>o.status==='nuevo').length;
const nWait=()=>db.waitlist.filter(w=>!w.done&&prod(w.prodId)&&stockOf(prod(w.prodId),w.t)>0).length;
const TABS=[['resumen','Resumen'],['pedidos','Pedidos'],['clientes','Clientes'],['productos','Productos'],['stock','Stock por talle'],['ajustes','Ajustes']];

function route(){
  const on=location.hash==='#admin';seen=nNew();
  $('#shop').hidden=on;root.hidden=!on;document.body.style.overflow=on?'hidden':'';
  if(on){closeCartSafe();draw()}else{try{rerender()}catch{}}
  title();
}
function closeCartSafe(){try{closeCart()}catch{}}
addEventListener('hashchange',route);
const oldRerender=window.rerender;
let seen=nNew();
window.rerender=function(){oldRerender();const n=nNew();if(!root.hidden&&ses()){if(n>seen)toast('🔔 Llegó un pedido nuevo');if(!document.activeElement?.closest?.('#admin input,#admin textarea,#admin select'))draw()}seen=n;title()};
const baseTitle=document.title;
function title(){const n=nNew();document.title=!root.hidden&&ses()?(n?`(${n}) `:'')+'Panel · '+db.settings.name:baseTitle}

function draw(){
  if(!ses()){root.innerHTML=`<div class="ad-login"><form class="ad-card" id="lg"><a class="logo" href="#inicio"><b>USMC</b><span>SHOES</span></a><h1>Panel de administración</h1><p>Ingresá con tu PIN para gestionar productos, stock y pedidos.</p><span class="demo-pill">Demo · el PIN es ${esc(db.settings.pin)}</span><label class="f">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" autofocus></label><button class="btn" style="margin-top:14px">Entrar</button><p class="hint" style="margin-top:12px"><a href="#inicio" style="text-decoration:underline">← Volver a la tienda</a></p></form></div>`;return}
  const nn=nNew();
  root.innerHTML=`<div class="ad-top"><div class="ad-bar"><span class="logo"><b>USMC</b><span>SHOES</span></span><span class="tagline">Panel</span><span class="sp"></span><a class="btn ghost sm" href="#inicio">Ver tienda</a><button class="btn ghost sm" id="logout" type="button">Salir</button></div><nav class="ad-tabs">${TABS.map(([k,l])=>`<button type="button" data-tab="${k}" class="${tab===k?'on':''}">${l}${k==='pedidos'&&nn?`<span class="bd">${nn}</span>`:''}${k==='clientes'&&nWait()?`<span class="bd">${nWait()}</span>`:''}</button>`).join('')}</nav></div><main class="ad-main" id="ad-main">${({resumen,pedidos,clientes,productos,stock,ajustes})[tab]()}</main>`;
}

function resumen(){
  const live=db.orders.filter(o=>o.status!=='cancelado'),sold=db.orders.filter(o=>o.status==='confirmado'||o.status==='entregado');
  const low=[];db.products.filter(p=>p.active!==false).forEach(p=>SIZES.forEach(t=>{const s=stockOf(p,t);if(s<=2)low.push({p,t,s})}));
  low.sort((a,b)=>a.s-b.s);
  const lowN=low.filter(x=>x.s>0).length,outN=low.filter(x=>x.s===0).length;
  const days=[...Array(7)].map((_,i)=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-6+i);return d});
  const cnt=days.map(d=>live.filter(o=>o.ts>=d.getTime()&&o.ts<d.getTime()+864e5).length),mx=Math.max(1,...cnt);
  const recent=db.orders.slice().sort((a,b)=>b.ts-a.ts).slice(0,4);
  return `<h2>Resumen</h2><p class="sub">Lo importante de tu tienda, de un vistazo.</p>
  <div class="kpis"><div class="kpi ${nNew()?'al':''}"><small>Pedidos nuevos</small><b>${nNew()}</b></div><div class="kpi"><small>Ventas confirmadas</small><b>${money(sold.reduce((a,o)=>a+orderTotal(o),0))}</b></div><div class="kpi"><small>Productos activos</small><b>${db.products.filter(p=>p.active!==false).length}<span style="font-size:14px;color:var(--muted);font-weight:600"> / ${db.products.length}</span></b></div><div class="kpi ${lowN?'al':''}"><small>Talles por agotarse</small><b>${lowN}</b></div></div>
  <div class="two"><div class="panel"><h3>Pedidos de los últimos 7 días</h3><div class="bars">${cnt.map((c,i)=>`<div><b>${c||''}</b><i style="height:${c/mx*100}%"></i>${days[i].toLocaleDateString('es-AR',{weekday:'short'}).replace('.','')}</div>`).join('')}</div></div>
  <div class="panel"><h3>Stock bajo (${lowN} por agotarse · ${outN} agotados)</h3><div class="low-list">${low.slice(0,7).map(x=>`<div><span>${esc(x.p.name)} · talle ${x.t}</span><span class="pill ${x.s?'warn':'bad'}">${x.s?`Quedan ${x.s}`:'Agotado'}</span></div>`).join('')||'<p class="hint">Todo con stock suficiente.</p>'}</div><button class="btn ghost sm" style="margin-top:12px" data-tab="stock">Ir a stock por talle</button></div></div>
  <div class="panel"><h3>Últimos pedidos</h3><div class="low-list">${recent.map(o=>`<div><span><b>#${o.id}</b> · ${esc(o.name)} <small style="color:var(--muted)">${fdate(o.ts)}</small></span><span>${money(orderTotal(o))} <span class="pill ${o.status}">${o.status}</span></span></div>`).join('')}</div><button class="btn ghost sm" style="margin-top:12px" data-tab="pedidos">Ver todos los pedidos</button></div>`;
}

const groups={nuevo:['nuevo'],confirmado:['confirmado'],historial:['entregado','cancelado']};
function olist(){
  const q=norm(oq.trim());
  const list=db.orders.filter(o=>groups[oview].includes(o.status)&&(!q||norm(`#${o.id} ${o.name} ${o.phone}`).includes(q))).sort((a,b)=>b.ts-a.ts);
  const card=o=>{
    const wa=`https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(`Hola ${o.name.split(' ')[0]}! Te escribimos de ${db.settings.name} por tu pedido #${o.id}.`)}`;
    return `<div class="ord ${o.status}"><div class="ord-h"><div><b>#${o.id} · ${esc(o.name)}</b><small>${fdate(o.ts)} · ${esc(o.phone)}</small></div><span class="pill ${o.status}">${o.status}</span></div>
    <ul>${o.items.map(i=>`<li><span>${i.qty} × ${esc(i.name)} · talle ${i.t}</span><span>${money(i.price*i.qty)}</span></li>`).join('')}${o.shipping?`<li><span>Envío</span><span>${money(o.shipping)}</span></li>`:''}</ul>
    <div class="meta">${o.mode==='Envío'?'🚚 Envío a '+esc(o.address):'🏬 Retira en el local'} · 💳 ${esc(o.pay||'Efectivo')}${o.note?`<br>📝 ${esc(o.note)}`:''}</div>
    <div class="ord-h" style="margin-top:10px;align-items:center"><span class="tt">Total ${money(orderTotal(o))}</span></div>
    <div class="acts">${o.status==='nuevo'?`<button class="btn sm" data-ost="${o.id}" data-s="confirmado">Confirmar y descontar stock</button>`:''}${o.status==='confirmado'?`<button class="btn sm" data-ost="${o.id}" data-s="entregado">Marcar entregado</button>`:''}<a class="btn ghost sm" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>${o.status==='nuevo'||o.status==='confirmado'?`<button class="btn bad sm" data-ost="${o.id}" data-s="cancelado">Cancelar</button>`:''}</div></div>`};
  return list.map(card).join('')||'<div class="panel"><p class="hint">No hay pedidos en esta lista.</p></div>';
}
function pedidos(){
  const c=k=>db.orders.filter(o=>groups[k].includes(o.status)).length;
  return `<h2>Pedidos</h2><p class="sub">Los pedidos de la tienda llegan acá. Al confirmar, el stock se descuenta solo (hasta entonces el talle sigue visible para otros clientes).</p>
  <div class="bar2"><div class="seg2" style="margin:0">${[['nuevo','Nuevos'],['confirmado','Confirmados'],['historial','Historial']].map(([k,l])=>`<button type="button" data-ov="${k}" class="${oview===k?'on':''}">${l} (${c(k)})</button>`).join('')}</div><label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="17" height="17"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="oq" placeholder="Buscar por nombre, teléfono o #" value="${esc(oq)}"></label><button class="btn ghost sm" type="button" id="csv">Exportar pedidos (CSV)</button></div>
  <div id="olist">${olist()}</div>`;
}
function exportCsv(){
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const rows=[['Pedido','Fecha','Cliente','Teléfono','Entrega','Dirección','Pago','Estado','Productos','Total']].concat(db.orders.slice().sort((a,b)=>a.ts-b.ts).map(o=>[o.id,fdate(o.ts),o.name,o.phone,o.mode,o.address,o.pay||'Efectivo',o.status,o.items.map(i=>`${i.qty}x ${i.name} (${i.t})`).join(' + '),orderTotal(o)]));
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(q).join(';')).join('\n')],{type:'text/csv'}));a.download='pedidos-usmcshoes.csv';a.click();
}
function clientes(){
  const map=new Map();
  db.orders.filter(o=>o.status!=='cancelado').forEach(o=>{const k=String(o.phone).replace(/\D/g,'')||o.name;const c=map.get(k)||{name:o.name,phone:o.phone,n:0,total:0,last:0};c.n++;c.total+=orderTotal(o);if(o.ts>=c.last){c.last=o.ts;c.name=o.name}map.set(k,c)});
  const rows=[...map.values()].sort((a,b)=>b.last-a.last);
  const wl=db.waitlist.filter(w=>!w.done&&prod(w.prodId)).sort((a,b)=>(stockOf(prod(b.prodId),b.t)>0)-(stockOf(prod(a.prodId),a.t)>0)||b.ts-a.ts);
  const wa=(ph,t)=>`https://wa.me/${waNum(ph)}?text=${encodeURIComponent(t)}`;
  return `<h2>Clientes</h2><p class="sub">Quiénes te compran y quiénes esperan un talle. Escribirles es la forma más barata de vender más.</p>
  <div class="panel"><h3>Esperan un talle (${wl.length})</h3>${wl.length?wl.map(w=>{const p=prod(w.prodId),has=stockOf(p,w.t)>0;return `<div class="cust"><div><b>${esc(w.name)}</b> · ${esc(p.name)}, talle ${w.t}<small>${esc(w.phone)} · pidió el ${fdate(w.ts)} · ${has?`<span class="pill ok">¡Ya hay stock! (${stockOf(p,w.t)})</span>`:'<span class="pill">Todavía sin stock</span>'}</small></div><div class="acts"><a class="btn ${has?'':'ghost'} sm" target="_blank" rel="noopener" href="${wa(w.phone,`Hola ${w.name.split(' ')[0]}! Te escribimos de ${db.settings.name}: ya tenemos el ${p.name} en talle ${w.t}. ¿Te lo reservamos?`)}">Avisar por WhatsApp</a><button class="btn ghost sm" type="button" data-wdone="${w.id}">Listo</button></div></div>`}).join(''):'<p class="hint">Nadie esperando por ahora. Los clientes pueden pedir aviso desde la ficha de cada producto.</p>'}</div>
  <div class="panel"><h3>Clientes (${rows.length})</h3>${rows.map(c=>`<div class="cust"><div><b>${esc(c.name)}</b> ${c.n>=2?'<span class="pill ok">Cliente frecuente</span>':''}<small>${esc(c.phone)} · ${c.n} ${c.n===1?'pedido':'pedidos'} · ${money(c.total)} · última compra ${fdate(c.last)}</small></div><div class="acts"><a class="btn ghost sm" target="_blank" rel="noopener" href="${wa(c.phone,`Hola ${c.name.split(' ')[0]}! Te escribimos de ${db.settings.name}.`)}">WhatsApp</a></div></div>`).join('')||'<p class="hint">Todavía no hay clientes.</p>'}</div>`;
}
function setStatus(id,s){
  const o=db.orders.find(x=>x.id===id);if(!o)return;
  if(s==='confirmado'){
    for(const i of o.items){const p=prod(i.id);if(!p||stockOf(p,i.t)<i.qty){toast(`Sin stock suficiente de ${i.name} talle ${i.t}`);return}}
    o.items.forEach(i=>{const p=prod(i.id);p.stock[i.t]=stockOf(p,i.t)-i.qty});
  }
  if(s==='cancelado'&&o.status==='confirmado')o.items.forEach(i=>{const p=prod(i.id);if(p)p.stock[i.t]=stockOf(p,i.t)+i.qty});
  o.status=s;save();toast(s==='confirmado'?'Pedido confirmado, stock actualizado':s==='entregado'?'Pedido entregado':'Pedido cancelado');draw();
}

function productos(){
  return `<h2>Productos</h2><p class="sub">Editá precios, fotos y qué se muestra en la tienda.</p><div class="bar2"><label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="17" height="17"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="pq" placeholder="Buscar producto…" value="${esc(pq)}"></label><button class="btn ghost sm" data-price type="button">Ajustar precios</button><button class="btn sm" data-new type="button">+ Nuevo producto</button></div><div class="plist" id="plist">${plist()}</div>`;
}
function plist(){
  const q=norm(pq);const rows=db.products.filter(p=>norm(p.name+' '+p.cat).includes(q));
  return rows.map(p=>`<div class="prow">${photo(p)}<div><b>${esc(p.name)}</b><small>${esc(p.cat)} · ${totalStock(p)} pares${totalStock(p)===0?' · <span style="color:var(--bad)">agotado</span>':''}</small></div><span class="pr">${money(p.price)}${p.oldPrice>p.price?` <s style="color:#8a929c;font-weight:500;font-size:12px">${money(p.oldPrice)}</s>`:''}</span><button type="button" class="sw ${p.active!==false?'on':''}" data-act="${p.id}" role="switch" aria-checked="${p.active!==false}" aria-label="Mostrar ${esc(p.name)} en la tienda"></button><button class="btn ghost sm ed-btn" type="button" data-edit="${p.id}">Editar</button></div>`).join('')||'<p class="hint" style="padding:18px">Sin resultados.</p>';
}
function stock(){
  return `<h2>Stock por talle</h2><p class="sub">Cargá cuántos pares hay de cada talle. En 0 el talle aparece agotado en la tienda.</p><div class="mat-wrap"><table class="mat"><thead><tr><th>Producto</th>${SIZES.map(t=>`<th>${t}</th>`).join('')}<th>Total</th></tr></thead><tbody>${db.products.map(p=>`<tr><td><b style="font-size:13.5px">${esc(p.name)}</b></td>${SIZES.map(t=>{const s=stockOf(p,t);return `<td><input type="number" min="0" max="999" inputmode="numeric" value="${s}" data-sp="${p.id}" data-st="${t}" class="${s===0?'z':s<=2?'l':''}" aria-label="${esc(p.name)} talle ${t}"></td>`}).join('')}<td><b id="tot-${p.id}">${totalStock(p)}</b></td></tr>`).join('')}</tbody></table></div><p class="hint" style="margin-top:10px">Rojo: sin stock · Naranja: quedan 1 o 2. Los cambios se guardan solos.</p>`;
}
function ajustes(){
  const s=db.settings;
  return `<h2>Ajustes</h2><p class="sub">Datos del local que se muestran en la tienda y en los pedidos.</p><form class="panel" id="sf"><div class="form-g">
  <label class="f">Nombre del local<input name="name" value="${esc(s.name)}" maxlength="40"></label>
  <label class="f">WhatsApp del local<input name="wa" inputmode="tel" value="${esc(s.wa)}" placeholder="Con código de área, ej. 54 9 2901 …" maxlength="25"></label>
  <label class="f">Dirección<input name="address" value="${esc(s.address)}" maxlength="80"></label>
  <label class="f">Horarios<input name="hours" value="${esc(s.hours)}" maxlength="80"></label>
  <label class="f">Costo de envío ($)<input name="shipping" type="number" min="0" value="${+s.shipping||0}"></label>
  <label class="f">Envío gratis desde ($, 0 = nunca)<input name="freeFrom" type="number" min="0" value="${+s.freeFrom||0}"></label>
  <label class="f">Alias para transferencias<input name="alias" value="${esc(s.alias)}" maxlength="40" placeholder="ej. usmcshoes.mp"></label>
  <label class="f">Nota de pago (opcional)<input name="payNote" value="${esc(s.payNote)}" maxlength="90" placeholder="Titular, banco, etc."></label>
  <label class="f">PIN del panel<input name="pin" inputmode="numeric" value="${esc(s.pin)}" minlength="4" maxlength="12"></label></div>
  <button class="btn" style="margin-top:16px;max-width:240px">Guardar ajustes</button></form>
  <div class="panel"><h3>Datos de la demo</h3><p class="hint" style="margin-bottom:12px">Todo se guarda solo en este navegador. En la versión real vive en el servidor y se ve igual desde cualquier celular o computadora.</p><div class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost sm" type="button" id="exp">Descargar copia (JSON)</button><button class="btn bad sm" type="button" id="rst">Restaurar datos de ejemplo</button></div></div>`;
}

/* ajuste masivo de precios */
function dlgPa(){let d=$('#pa');if(!d){d=document.createElement('dialog');d.id='pa';document.body.appendChild(d)}return d}
const roundTo=(n,r)=>r>1?Math.round(n/r)*r:Math.round(n);
function paPlan(){const f=$('#pf2');if(!f)return[];const pct=parseFloat(String(f.pct.value).replace(',','.'))||0,r=+f.round.value,sc=f.scope.value;
  return db.products.filter(p=>sc==='*'||p.cat===sc).map(p=>({p,to:Math.max(0,roundTo(p.price*(1+pct/100),r))}))}
function paPreview(){const plan=paPlan(),box=$('#pv');if(!box)return;box.innerHTML=plan.slice(0,4).map(({p,to})=>`<div><span>${esc(p.name)}</span><span>${money(p.price)} → <b>${money(to)}</b></span></div>`).join('')+(plan.length>4?`<div><span class="hint">…y ${plan.length-4} más</span></div>`:'')||'<div class="hint">No hay productos en esa categoría.</div>'}
function openPrice(){
  const cats=[...new Set(db.products.map(x=>x.cat))];
  dlgPa().innerHTML=`<form class="ed" id="pf2" novalidate><div class="ed-h"><h3>Ajustar precios</h3><button type="button" data-paclose aria-label="Cerrar">×</button></div><div class="ed-b"><p class="hint" style="margin:12px 0 0">Subí o bajá los precios de golpe. Usá un número negativo para bajar (ej. -10).</p><div class="form-g"><label class="f">Qué productos<select name="scope"><option value="*">Todos</option>${cats.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label><label class="f">Porcentaje (%)<input name="pct" inputmode="decimal" value="10"></label><label class="f full">Redondear a<select name="round"><option value="1">Sin redondeo</option><option value="100">$100</option><option value="500" selected>$500</option><option value="1000">$1.000</option></select></label></div><div class="pv" id="pv"></div></div><div class="ed-f"><button class="btn" type="submit">Aplicar cambios</button></div></form>`;
  dlgPa().showModal();paPreview();
}

/* editor de producto */
function dlgEd(){let d=$('#ed');if(!d){d=document.createElement('dialog');d.id='ed';document.body.appendChild(d)}return d}
function openEdit(id){
  const isNew=!id;
  editing=isNew?{id:'p'+Date.now().toString(36),name:'',cat:db.products[0]?.cat||'Zapatos',desc:'',price:0,img:'',tag:'',featured:false,active:true,stock:Object.fromEntries(SIZES.map(t=>[t,0]))}:JSON.parse(JSON.stringify(prod(id)));
  editing._new=isNew;paintEdit();dlgEd().showModal();
}
function paintEdit(){
  const p=editing,cats=[...new Set(db.products.map(x=>x.cat))];
  dlgEd().innerHTML=`<form class="ed" id="ef" novalidate><div class="ed-h"><h3>${p._new?'Nuevo producto':'Editar producto'}</h3><button type="button" data-edclose aria-label="Cerrar">×</button></div><div class="ed-b"><div class="form-g">
  <label class="f full">Nombre<input name="name" value="${esc(p.name)}" required maxlength="60"></label>
  <label class="f">Categoría<input name="cat" list="cl" value="${esc(p.cat)}" required maxlength="30"><datalist id="cl">${cats.map(c=>`<option>${esc(c)}`).join('')}</datalist></label>
  <label class="f">Precio ($)<input name="price" type="number" min="0" step="100" value="${p.price}" required></label>
  <label class="f">Precio anterior (se muestra tachado)<input name="oldPrice" type="number" min="0" step="100" value="${p.oldPrice||''}" placeholder="Opcional"></label>
  <label class="f">Etiqueta<select name="tag">${['','Nuevo','Destacado','Oferta','Foto real'].map(t=>`<option ${p.tag===t?'selected':''} value="${t}">${t||'Sin etiqueta'}</option>`).join('')}</select></label>
  <label class="f full">Descripción<input name="desc" value="${esc(p.desc)}" maxlength="100"></label>
  <div class="f full"><span>Foto</span><div class="upl">${photo(p)}<div><label class="btn ghost sm" style="cursor:pointer">Subir foto<input type="file" id="pf" accept="image/*" hidden></label><p class="hint" style="margin-top:6px">Se achica sola para ahorrar espacio.</p></div></div></div></div>
  <div class="f" style="margin-top:14px"><span>Stock por talle</span><div class="stk">${SIZES.map(t=>`<label>${t}<input type="number" min="0" max="999" inputmode="numeric" name="s${t}" value="${stockOf(p,t)}"></label>`).join('')}</div></div>
  <label class="ck"><input type="checkbox" name="featured" ${p.featured?'checked':''}> Mostrar primero en el catálogo</label>
  <label class="ck"><input type="checkbox" name="active" ${p.active!==false?'checked':''}> Visible en la tienda</label></div>
  <div class="ed-f">${p._new?'':'<button class="btn bad" type="button" data-del>Eliminar</button><button class="btn ghost" type="button" data-dup>Duplicar</button>'}<button class="btn" type="submit">Guardar</button></div></form>`;
}
function resizeImg(file){return new Promise((res,rej)=>{const r=new FileReader();r.onerror=rej;r.onload=()=>{const im=new Image();im.onerror=rej;im.onload=()=>{const m=720,k=Math.min(1,m/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);res(c.toDataURL('image/webp',.82))};im.src=r.result};r.readAsDataURL(file)})}

document.addEventListener('click',e=>{
  if(root.hidden&&!e.target.closest('#ed,#pa'))return;
  const g=s=>e.target.closest(s);let b;
  if(b=g('[data-tab]')){tab=b.dataset.tab;draw();root.scrollTo(0,0)}
  else if(g('#logout')){sessionStorage.removeItem('usmc-admin');draw()}
  else if(b=g('[data-ov]')){oview=b.dataset.ov;draw()}
  else if(b=g('[data-ost]')){if(b.dataset.s==='cancelado'&&!confirm('¿Cancelar este pedido?'))return;setStatus(+b.dataset.ost,b.dataset.s)}
  else if(b=g('[data-act]')){const p=prod(b.dataset.act);p.active=p.active===false;save();$('#plist').innerHTML=plist()}
  else if(b=g('[data-edit]')){openEdit(b.dataset.edit)}
  else if(g('[data-new]')){openEdit()}
  else if(g('[data-edclose]')){dlgEd().close()}
  else if(g('[data-price]')){openPrice()}
  else if(g('[data-paclose]')||e.target===$('#pa')){dlgPa().close()}
  else if(g('#csv')){exportCsv()}
  else if(b=g('[data-wdone]')){db.waitlist.find(w=>w.id===+b.dataset.wdone).done=true;save();draw()}
  else if(g('[data-dup]')){const c=JSON.parse(JSON.stringify(editing));c.id='p'+Date.now().toString(36);c.name+=' (copia)';c.active=false;c._new=true;editing=c;paintEdit();toast('Copia lista: cambiá lo que quieras y guardá')}
  else if(g('[data-del]')){if(confirm(`¿Eliminar "${editing.name}"? Esto no se puede deshacer.`)){db.products=db.products.filter(p=>p.id!==editing.id);save();dlgEd().close();draw();toast('Producto eliminado')}}
  else if(g('#exp')){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,1)],{type:'application/json'}));a.download='usmcshoes-demo.json';a.click()}
  else if(g('#rst')){if(confirm('Se borran tus cambios y vuelven los datos de ejemplo. ¿Seguir?')){db=seed();save();draw();toast('Datos de ejemplo restaurados')}}
  else if(e.target===$('#ed')){dlgEd().close()}
});
document.addEventListener('input',e=>{
  if(root.hidden&&!e.target.closest('#ed,#pa'))return;
  if(e.target.id==='pq'){pq=e.target.value;$('#plist').innerHTML=plist()}
  else if(e.target.id==='oq'){oq=e.target.value;$('#olist').innerHTML=olist()}
  else if(e.target.closest('#pf2')){paPreview()}
  else if(e.target.dataset.sp){const p=prod(e.target.dataset.sp),v=Math.max(0,Math.min(999,parseInt(e.target.value)||0));p.stock[e.target.dataset.st]=v;save();e.target.className=v===0?'z':v<=2?'l':'';$('#tot-'+p.id).textContent=totalStock(p)}
});
document.addEventListener('change',async e=>{
  if(e.target.id==='pf'&&e.target.files[0]){
    const f=document.getElementById('ef');const keep=Object.fromEntries(new FormData(f));
    try{editing.img=await resizeImg(e.target.files[0])}catch{toast('No se pudo leer esa imagen');return}
    Object.assign(editing,{name:keep.name,cat:keep.cat,price:+keep.price||0,oldPrice:+keep.oldPrice||0,desc:keep.desc,tag:keep.tag,featured:!!keep.featured,active:!!keep.active});
    SIZES.forEach(t=>editing.stock[t]=Math.max(0,parseInt(keep['s'+t])||0));paintEdit();
  }
});
document.addEventListener('change',e=>{if(e.target.closest&&e.target.closest('#pf2'))paPreview()});
document.addEventListener('submit',e=>{
  if(e.target.id==='pf2'){e.preventDefault();const plan=paPlan();if(!plan.length){toast('No hay productos para ajustar');return}plan.forEach(({p,to})=>p.price=to);save();dlgPa().close();draw();toast(`Precios actualizados en ${plan.length} productos`);return}
  if(e.target.id==='lg'){e.preventDefault();if(e.target.pin.value===String(db.settings.pin)){sessionStorage.setItem('usmc-admin','1');draw()}else{toast('PIN incorrecto');e.target.pin.value=''}}
  else if(e.target.id==='sf'){e.preventDefault();const f=e.target;Object.assign(db.settings,{name:f.name.value.trim()||'Usmcshoes',wa:f.wa.value.trim(),address:f.address.value.trim(),hours:f.hours.value.trim(),alias:f.alias.value.trim(),payNote:f.payNote.value.trim(),shipping:Math.max(0,+f.shipping.value||0),freeFrom:Math.max(0,+f.freeFrom.value||0)});if(f.pin.value.trim().length>=4)db.settings.pin=f.pin.value.trim();save();toast('Ajustes guardados')}
  else if(e.target.id==='ef'){
    e.preventDefault();const f=e.target,v=n=>f[n].value.trim();
    if(!v('name')){f.name.focus();toast('Poné un nombre');return}
    if(!v('cat')){f.cat.focus();toast('Elegí una categoría');return}
    const p=editing;Object.assign(p,{name:v('name'),cat:v('cat'),desc:v('desc'),price:Math.max(0,+f.price.value||0),oldPrice:Math.max(0,+f.oldPrice.value||0),tag:f.tag.value,featured:f.featured.checked,active:f.active.checked});
    SIZES.forEach(t=>p.stock[t]=Math.max(0,parseInt(f['s'+t].value)||0));
    const isNew=p._new;delete p._new;
    if(isNew)db.products.unshift(p);else db.products[db.products.findIndex(x=>x.id===p.id)]=p;
    save();dlgEd().close();draw();toast(isNew?'Producto creado':'Cambios guardados');
  }
});
route();
})();

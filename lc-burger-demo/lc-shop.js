'use strict';
/* LC Burger · demo · carta y carrito */
(function(){
  const {el,esc,money,int,read,write,K,STATUS,FLOW}=LC;
  let cart=read(K.cart,{});if(!cart||typeof cart!=='object'||Array.isArray(cart))cart={};
  const cust=read(K.cust,{})||{};
  let draft={name:String(cust.name||''),phone:String(cust.phone||''),mode:'Retiro',address:'',pay:'Efectivo',notes:''};
  let cat='Todo',errors={},notice='',receiptId=0,products=[],settings=LC.getSettings();

  const lines=()=>products.filter(p=>p.active).map(p=>({p,n:int(cart[p.id],0,99)})).filter(l=>l.n>0);
  const subtotal=()=>lines().reduce((s,l)=>s+l.p.price*l.n,0);
  const count=()=>lines().reduce((s,l)=>s+l.n,0);
  const delivery=()=>draft.mode==='Envío'?settings.deliveryFee:0;
  const saveCart=()=>write(K.cart,cart);

  function refreshData(){products=LC.getProducts();settings=LC.getSettings()}

  function renderChips(){
    const cats=['Todo',...new Set(products.map(p=>p.category))];
    if(!cats.includes(cat))cat='Todo';
    el('chips').hidden=cats.length<3;
    el('chips').innerHTML=cats.map(c=>'<button type="button" class="chip" data-cat="'+esc(c)+'" aria-pressed="'+(c===cat)+'">'+esc(c)+'</button>').join('');
  }
  function renderGrid(){
    const list=products.filter(p=>cat==='Todo'||p.category===cat);
    el('grid').innerHTML=list.length?list.map(p=>{
      const img=p.img?'<img src="'+esc(p.img)+'" alt="'+esc(p.name)+' (foto ilustrativa)" loading="lazy" onerror="this.hidden=true">':'';
      const action=p.active?'<button type="button" class="btn" data-add="'+esc(p.id)+'" aria-label="Agregar '+esc(p.name)+'">Agregar +</button>':'<span class="note" style="margin:0">No disponible</span>';
      return'<article class="card'+(p.active?'':' off')+'"><div class="media">'+img+'</div><div class="details"><h3>'+esc(p.name)+'</h3><p>'+esc(p.description)+'</p><div class="buy"><strong>'+money(p.price)+'</strong>'+action+'</div></div></article>';
    }).join(''):'<p class="empty">Todavía no hay productos cargados en la carta.</p>';
  }
  function renderHeader(){
    el('brand-name').textContent=settings.name;
    el('brand-tag').textContent=settings.tagline;
    el('hero-tag').textContent=settings.tagline;
    el('hero-name').innerHTML=esc(settings.name).replace(/^(\S+)\s+(.+)$/,'$1 <span>$2</span>');
    document.title=settings.name+(settings.tagline?' · '+settings.tagline:'');
    const pill=el('status-pill');pill.classList.toggle('off',!settings.open);
    pill.textContent=settings.open?'Recibiendo pedidos':'Cerrado por ahora';
    el('foot-info').innerHTML='<p>'+esc(settings.name)+(settings.tagline?' · '+esc(settings.tagline):'')+'. Esta demo no cobra ni envía pedidos al local.</p>'+(settings.hours?'<p>'+esc(settings.hours)+'</p>':'');
  }
  function showBar(){
    const n=count();
    el('summary').textContent=n?n+(n===1?' producto · ':' productos · ')+money(subtotal()):'Carrito vacío';
    el('top-cart').textContent=n?'Carrito · '+n:'Carrito';
  }
  function add(id,delta){
    const p=products.find(x=>x.id===id);if(!p||!p.active)return;
    cart[id]=Math.max(0,Math.min(99,int(cart[id],0,99)+delta));if(!cart[id])delete cart[id];
    saveCart();notice='';errors={};showBar();
  }

  function field(id,label,input,hint){return'<label class="f"><span>'+label+'</span>'+input+(errors[id]?'<small class="err" role="alert">'+esc(errors[id])+'</small>':hint||'')+'</label>'}
  function renderCart(){
    const view=el('cart-view');
    if(receiptId){renderReceipt();return}
    const ls=lines();
    if(!ls.length){view.innerHTML='<h2>Tu pedido</h2><p>Tu carrito está vacío.</p><button type="button" class="btn wide" data-close>Ver la carta</button>';return}
    const rows=ls.map(({p,n})=>'<div class="row"><p><b>'+esc(p.name)+'</b><br><small>'+money(p.price*n)+'</small></p><div class="qty"><button type="button" class="btn quiet" data-minus="'+esc(p.id)+'" aria-label="Quitar uno de '+esc(p.name)+'">−</button><b aria-live="polite">'+n+'</b><button type="button" class="btn quiet" data-plus="'+esc(p.id)+'" aria-label="Sumar uno de '+esc(p.name)+'">+</button></div></div>').join('');
    const d=delivery(),tot=subtotal()+d,below=settings.minOrder&&subtotal()<settings.minOrder;
    const closed=!settings.open;
    view.innerHTML='<h2>Tu pedido</h2><p class="note">Demo: no se envía nada al local. El pedido aparece en el panel de este navegador.</p>'+rows
     +'<p class="row"><span>Subtotal</span><span>'+money(subtotal())+'</span></p>'
     +(d?'<p class="row"><span>Envío</span><span>'+money(d)+'</span></p>':'')
     +'<p class="row total"><span>Total</span><span>'+money(tot)+'</span></p>'
     +(closed?'<p class="msg bad" role="alert">El local está cerrado por ahora. Podés armar el pedido, pero no registrarlo.</p>':'')
     +(below?'<p class="msg bad" role="alert">El pedido mínimo es '+money(settings.minOrder)+'.</p>':'')
     +'<form id="order-form" novalidate>'
     +'<div class="fgrid">'+field('name','Tu nombre','<input name="name" autocomplete="name" maxlength="60" required value="'+esc(draft.name)+'">')
     +field('phone','WhatsApp o teléfono','<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required value="'+esc(draft.phone)+'">')+'</div>'
     +'<div class="fgrid">'+field('mode','Modalidad','<select name="mode"><option'+(draft.mode==='Retiro'?' selected':'')+'>Retiro</option><option'+(draft.mode==='Envío'?' selected':'')+'>Envío</option></select>')
     +field('pay','Forma de pago','<select name="pay"><option'+(draft.pay==='Efectivo'?' selected':'')+'>Efectivo</option><option'+(draft.pay==='Transferencia'?' selected':'')+'>Transferencia</option></select>')+'</div>'
     +(draft.mode==='Envío'?field('address','Dirección de entrega','<input name="address" autocomplete="street-address" maxlength="120" required value="'+esc(draft.address)+'">'):'')
     +field('notes','Aclaraciones (opcional)','<textarea name="notes" maxlength="200" placeholder="Sin cebolla, timbre, etc.">'+esc(draft.notes)+'</textarea>')
     +(notice?'<p class="msg bad" role="alert">'+esc(notice)+'</p>':'')
     +'<button class="btn wide" type="submit"'+(closed||below?' disabled':'')+'>Registrar pedido de prueba</button></form>';
  }
  function renderReceipt(){
    const o=LC.getOrders().find(x=>x.id===receiptId);
    if(!o){receiptId=0;renderCart();return}
    const i=FLOW.indexOf(o.status);
    const bar=o.status==='cancelado'?'<p class="msg bad">El local canceló el pedido.</p>':'<div class="steps" aria-hidden="true">'+FLOW.map((s,k)=>'<i class="'+(k<=i?'on':'')+'"></i>').join('')+'</div>';
    el('cart-view').innerHTML='<h2>Pedido #'+o.id+' registrado</h2><p>Estado: <b class="s-'+o.status+'">'+esc(STATUS[o.status])+'</b></p>'+bar
      +'<p class="note">Entró al panel de prueba y no se envió a ningún local. Si abrís el panel en otra pestaña y cambiás el estado, se actualiza acá.</p>'
      +o.items.map(r=>'<p class="row"><span>'+r.n+' × '+esc(r.name)+'</span><span>'+money(r.price*r.n)+'</span></p>').join('')
      +(o.delivery?'<p class="row"><span>Envío</span><span>'+money(o.delivery)+'</span></p>':'')
      +'<p class="row total"><span>Total · '+esc(o.mode)+' · '+esc(o.pay)+'</span><span>'+money(o.total)+'</span></p>'
      +'<a class="btn wide" href="#panel" data-close>Ver en el panel →</a><button type="button" class="btn quiet wide" data-new>Hacer otro pedido</button>';
  }
  function openCart(){receiptId=0;notice='';errors={};renderCart();if(!el('dialog').open)el('dialog').showModal()}

  function submit(){
    refreshData();
    const ls=lines();errors={};notice='';
    if(!settings.open)notice='El local está cerrado por ahora.';
    else if(!ls.length)notice='Tu carrito está vacío.';
    else if(settings.minOrder&&subtotal()<settings.minOrder)notice='El pedido mínimo es '+money(settings.minOrder)+'.';
    const name=draft.name.trim(),phone=draft.phone.replace(/[^\d+]/g,'');
    if(name.length<2)errors.name='Escribí tu nombre.';
    if(phone.replace(/\D/g,'').length<8)errors.phone='Ingresá un teléfono válido.';
    if(draft.mode==='Envío'&&draft.address.trim().length<5)errors.address='Escribí la dirección de entrega.';
    if(notice||Object.keys(errors).length){renderCart();const bad=el('order-form')?.querySelector('[name="'+Object.keys(errors)[0]+'"]');bad?.focus();return}
    const orders=LC.getOrders(),now=Date.now(),sub=subtotal(),dl=delivery();
    const rec={id:LC.nextId(orders),created:now,updated:now,status:'pendiente',name,phone,mode:draft.mode,address:draft.mode==='Envío'?draft.address.trim():'',pay:draft.pay,notes:draft.notes.trim(),
      items:ls.map(({p,n})=>({id:p.id,name:p.name,n,price:p.price})),subtotal:sub,delivery:dl,total:sub+dl};
    if(!LC.saveOrders([rec,...orders])){notice='Este navegador no pudo guardar el pedido. Probá en Chrome u otro navegador.';renderCart();return}
    write(K.cust,{name,phone});cart={};saveCart();draft.notes='';receiptId=rec.id;showBar();LC.emit('orders');renderCart();
  }

  /* eventos */
  document.addEventListener('click',e=>{
    const t=e.target.closest('button,a');if(!t)return;const d=t.dataset;
    if(d.cat){cat=d.cat;renderChips();renderGrid()}
    else if(d.add){const first=!count();refreshData();add(d.add,1);if(first)openCart();else LC.toast?.('Agregado: '+(products.find(p=>p.id===d.add)?.name||''))}
    else if(d.minus||d.plus){add(d.minus||d.plus,d.plus?1:-1);renderCart()}
    else if(d.new){receiptId=0;renderCart()}
    else if('close' in d)el('dialog').close();
  });
  document.addEventListener('input',e=>{const n=e.target.name;if(e.target.closest('#order-form')&&n in draft){draft[n]=e.target.value;if(errors[n]){delete errors[n];e.target.closest('label')?.querySelector('.err')?.remove()}}});
  document.addEventListener('change',e=>{if(e.target.closest('#order-form')&&(e.target.name==='mode'||e.target.name==='pay')){draft[e.target.name]=e.target.value;renderCart()}});
  document.addEventListener('submit',e=>{if(e.target.id==='order-form'){e.preventDefault();submit()}});
  el('top-cart').onclick=openCart;el('bar-cart').onclick=openCart;el('close').onclick=()=>el('dialog').close();
  el('dialog').addEventListener('click',e=>{if(e.target===el('dialog'))el('dialog').close()});

  /* cambios hechos desde el panel u otra pestaña */
  LC.onChange(()=>{
    const c=read(K.cart,{});cart=c&&typeof c==='object'&&!Array.isArray(c)?c:{};
    refreshData();renderHeader();renderChips();renderGrid();showBar();
    if(el('dialog').open){if(receiptId)renderReceipt();else renderCart()}
  });

  window.LCShop={init(){refreshData();renderHeader();renderChips();renderGrid();showBar()},openCart};
  LCShop.init();
})();

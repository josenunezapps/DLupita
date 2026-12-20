'use strict';
/* LC Burger · demo · panel del local + ruteo */
(function(){
  const {el,esc,money,int,K,STATUS,FLOW}=LC;
  const AUTH='lc-burger.auth';
  const TABS=[['pedidos','Pedidos'],['resumen','Resumen'],['carta','Carta'],['ajustes','Ajustes']];
  let tab='pedidos',filter='activos',range='hoy',q='',orders=[],products=[],settings=LC.getSettings(),known=null,draftImg=null,editing=null;

  const inPanel=()=>/^#panel/.test(location.hash);
  const authed=()=>!settings.pin||sessionStorage.getItem(AUTH)==='1';
  const dayKey=ts=>new Date(ts).toDateString();
  const hm=ts=>new Date(ts).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'});
  const dm=ts=>new Date(ts).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit'});
  function ago(ts){const m=Math.floor((Date.now()-ts)/60000);if(m<1)return'recién';if(m<60)return'hace '+m+' min';const h=Math.floor(m/60);if(h<24)return'hace '+h+' h · '+hm(ts);return dm(ts)+' · '+hm(ts)}
  const active=o=>o.status==='pendiente'||o.status==='preparando'||o.status==='listo';

  /* ---------- ruteo ---------- */
  function route(){
    const panel=inPanel();
    el('store').hidden=panel;el('admin').hidden=!panel;el('bar').hidden=panel;el('top-cart').hidden=panel;el('nav-panel').hidden=panel;el('nav-store').hidden=!panel;
    document.body.classList.toggle('in-panel',panel);
    if(panel){const t=location.hash.split('/')[1];if(TABS.some(x=>x[0]===t))tab=t;renderAdmin();window.scrollTo(0,0)}
    else{LCShop.init();if(location.hash==='#menu')requestAnimationFrame(()=>el('menu').scrollIntoView())}
  }

  /* ---------- armado general ---------- */
  function renderAdmin(){
    settings=LC.getSettings();const a=el('admin');
    if(!authed()){
      a.innerHTML='<form class="acard login" id="login" novalidate><p class="tag">'+esc(settings.name)+' · Demo</p><h2>Panel del local</h2><p class="note">Acceso de la demo. La clave de prueba es <b>'+esc(settings.pin)+'</b> y se cambia en Ajustes.</p><label class="f"><span>Clave</span><input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required></label><p class="msg bad" id="login-err" role="alert" hidden>Clave incorrecta.</p><button class="btn wide" type="submit">Entrar</button></form>';
      return;
    }
    orders=LC.getOrders();products=LC.getProducts();
    if(!known)known=new Set(orders.map(o=>o.id));
    const pend=orders.filter(o=>o.status==='pendiente').length;
    a.innerHTML='<div class="admin-head"><div><p class="tag">'+esc(settings.name)+' · Demo</p><h2>Panel del local</h2><p class="note">Datos de prueba guardados solo en este navegador.</p></div>'
      +'<div class="head-tools"><label class="toggle"><input type="checkbox" id="open-switch" role="switch"'+(settings.open?' checked':'')+'><i aria-hidden="true"></i><span id="open-label">'+(settings.open?'Recibiendo pedidos':'Local cerrado')+'</span></label>'
      +(settings.pin?'<button type="button" class="btn quiet small" data-act="logout">Salir</button>':'')+'</div></div>'
      +'<div class="tabs" role="tablist">'+TABS.map(([id,l])=>'<button type="button" role="tab" class="tab" id="tab-'+id+'" data-tab="'+id+'" aria-selected="'+(tab===id)+'">'+l+(id==='pedidos'&&pend?'<span class="count">'+pend+'</span>':'')+'</button>').join('')+'</div>'
      +'<div id="tabbody" role="tabpanel"></div>';
    renderTab();
  }
  function renderTab(){const b=el('tabbody');if(!b)return;({pedidos:tabPedidos,resumen:tabResumen,carta:tabCarta,ajustes:tabAjustes})[tab](b)}

  /* ---------- pedidos ---------- */
  function tabPedidos(b){
    const cnt=s=>orders.filter(o=>o.status===s).length;
    const short={preparando:'Preparando'};const chips=[['activos','Activos',orders.filter(active).length],['todos','Todos',orders.length],...Object.keys(STATUS).map(s=>[s,short[s]||STATUS[s],cnt(s)])];
    b.innerHTML='<div class="chips scroll" role="group" aria-label="Filtrar pedidos">'+chips.map(([id,l,n])=>'<button type="button" class="chip" data-filter="'+id+'" aria-pressed="'+(filter===id)+'">'+l+' · '+n+'</button>').join('')+'</div>'
      +'<label class="f"><span class="sr">Buscar pedido</span><input id="oq" type="search" placeholder="Buscar por nombre, teléfono o número" value="'+esc(q)+'" maxlength="40"></label><div id="olist"></div>';
    renderOList();
  }
  function renderOList(){
    const t=q.trim().toLowerCase();
    const list=orders.filter(o=>(filter==='todos'||(filter==='activos'?active(o):o.status===filter))&&(!t||('#'+o.id+' '+o.name+' '+o.phone).toLowerCase().includes(t)));
    const target=el('olist');if(!target)return;
    if(!list.length){target.innerHTML=orders.length?'<p class="empty">No hay pedidos con ese filtro.</p>':'<div class="empty"><p>Todavía no hay pedidos en este navegador.</p><div class="actions" style="justify-content:center"><button type="button" class="btn" data-act="seed">Cargar pedidos de ejemplo</button><a class="btn quiet" href="#menu">Hacer un pedido</a></div></div>';return}
    target.innerHTML=list.map(orderCard).join('');
  }
  const NEXT={pendiente:['preparando','Aceptar y preparar'],preparando:['listo','Marcar listo'],listo:['entregado','Marcar entregado']};
  function waText(o){
    const n=o.name.split(' ')[0],id='#'+o.id;
    return({pendiente:'Hola '+n+'! Recibimos tu pedido '+id+' en '+settings.name+'.',preparando:'Hola '+n+'! Tu pedido '+id+' ya está en preparación.',
      listo:o.mode==='Envío'?'Hola '+n+'! Tu pedido '+id+' está listo y sale hacia tu domicilio.':'Hola '+n+'! Tu pedido '+id+' está listo, ya podés pasar a retirarlo.',
      entregado:'Gracias por tu compra, '+n+'! Esperamos que lo hayas disfrutado.',cancelado:'Hola '+n+', tuvimos que cancelar tu pedido '+id+'. Perdón por el inconveniente.'})[o.status];
  }
  function orderCard(o){
    const nx=NEXT[o.status],wa=LC.waLink(o.phone,waText(o));
    return'<article class="acard" id="o'+o.id+'"><div class="ohead"><div><h3>Pedido #'+o.id+' · '+esc(o.name)+'</h3><small>'+ago(o.created)+' · '+esc(o.mode)+' · '+esc(o.pay)+'</small></div><span class="badge s-'+o.status+'">'+esc(STATUS[o.status])+'</span></div>'
      +'<ul>'+o.items.map(r=>'<li>'+r.n+' × '+esc(r.name)+'</li>').join('')+'</ul>'
      +(o.mode==='Envío'&&o.address?'<p class="meta"><b>Entrega:</b> '+esc(o.address)+'</p>':'')
      +(o.notes?'<p class="meta"><b>Aclaración:</b> '+esc(o.notes)+'</p>':'')
      +'<p class="meta"><b>Tel:</b> '+esc(o.phone||'sin dato')+'</p>'
      +'<p><b>'+money(o.total)+'</b>'+(o.delivery?' <small class="meta">(incluye envío '+money(o.delivery)+')</small>':'')+'</p>'
      +'<div class="actions">'+(nx?'<button type="button" class="btn small" data-act="adv" data-id="'+o.id+'">'+nx[1]+'</button>':'')
      +(wa?'<a class="btn quiet small" href="'+esc(wa)+'" target="_blank" rel="noopener noreferrer">WhatsApp</a>':'')
      +'<button type="button" class="btn quiet small" data-act="print" data-id="'+o.id+'">Ticket</button>'
      +(active(o)?'<button type="button" class="btn danger small" data-act="cancel" data-id="'+o.id+'">Cancelar</button>':'')+'</div></article>';
  }
  function setStatus(id,status){
    const list=LC.getOrders(),o=list.find(x=>x.id===id);if(!o)return;
    o.status=status;o.updated=Date.now();LC.saveOrders(list);LC.emit('orders');renderAdmin();
  }
  function printTicket(id){
    const o=LC.getOrders().find(x=>x.id===id);if(!o)return;
    el('ticket').innerHTML='<h2>'+esc(settings.name)+'</h2><div>Ticket de demostración · no válido como factura</div><hr><div class="l"><span>Pedido #'+o.id+'</span><span>'+dm(o.created)+' '+hm(o.created)+'</span></div><div>'+esc(o.name)+' · '+esc(o.phone)+'</div><div>'+esc(o.mode)+(o.address?': '+esc(o.address):'')+' · '+esc(o.pay)+'</div><hr>'
      +o.items.map(r=>'<div class="l"><span>'+r.n+' × '+esc(r.name)+'</span><span>'+money(r.price*r.n)+'</span></div>').join('')
      +(o.delivery?'<div class="l"><span>Envío</span><span>'+money(o.delivery)+'</span></div>':'')+'<hr><div class="l"><b>TOTAL</b><b>'+money(o.total)+'</b></div>'+(o.notes?'<hr><div>Nota: '+esc(o.notes)+'</div>':'');
    window.print();
  }

  /* ---------- resumen ---------- */
  function inRange(o){
    if(range==='todo')return true;
    const start=new Date();start.setHours(0,0,0,0);
    start.setDate(start.getDate()-({hoy:0,'7d':6,'30d':29})[range]);
    return o.created>=start.getTime();
  }
  function tabResumen(b){
    const sel=orders.filter(o=>o.status!=='cancelado'&&inRange(o));
    const sales=sel.reduce((s,o)=>s+o.total,0),avg=sel.length?sales/sel.length:0;
    const top={};sel.forEach(o=>o.items.forEach(r=>{(top[r.name]??={n:0,money:0});top[r.name].n+=r.n;top[r.name].money+=r.n*r.price}));
    const topList=Object.entries(top).sort((a,b)=>b[1].n-a[1].n).slice(0,5),maxN=topList[0]?.[1].n||1;
    const days=[...Array(7)].map((_,i)=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-6+i);return{d,total:0}});
    orders.filter(o=>o.status!=='cancelado').forEach(o=>{const k=dayKey(o.created),x=days.find(y=>y.d.toDateString()===k);if(x)x.total+=o.total});
    const maxD=Math.max(1,...days.map(x=>x.total));
    const split=(key,opts)=>opts.map(v=>{const n=sel.filter(o=>o[key]===v).length;return'<div class="hbar"><span><span>'+v+'</span><b>'+n+'</b></span><i style="width:'+(sel.length?Math.round(n/sel.length*100):0)+'%"></i></div>'}).join('');
    const ranges=[['hoy','Hoy'],['7d','7 días'],['30d','30 días'],['todo','Todo']];
    b.innerHTML='<div class="chips scroll" role="group" aria-label="Período">'+ranges.map(([id,l])=>'<button type="button" class="chip" data-range="'+id+'" aria-pressed="'+(range===id)+'">'+l+'</button>').join('')+'</div>'
      +'<div class="kpis"><div class="kpi"><small>Ventas</small><strong>'+money(sales)+'</strong></div><div class="kpi"><small>Pedidos</small><strong>'+sel.length+'</strong></div><div class="kpi"><small>Ticket promedio</small><strong>'+money(avg)+'</strong></div><div class="kpi"><small>Pendientes ahora</small><strong>'+orders.filter(o=>o.status==='pendiente').length+'</strong></div></div>'
      +'<div class="acard"><h3>Ventas de los últimos 7 días</h3><div class="bars" role="img" aria-label="Ventas por día">'+days.map(x=>'<div title="'+money(x.total)+'"><i style="height:'+Math.round(x.total/maxD*100)+'%"></i><span>'+x.d.toLocaleDateString('es-AR',{weekday:'short'}).replace('.','')+'</span></div>').join('')+'</div></div>'
      +'<div class="two"><div class="acard"><h3>Más vendidos</h3>'+(topList.length?topList.map(([n,v])=>'<div class="hbar"><span><span>'+esc(n)+'</span><b>'+v.n+' u. · '+money(v.money)+'</b></span><i style="width:'+Math.round(v.n/maxN*100)+'%"></i></div>').join(''):'<p class="note">Sin ventas en este período.</p>')+'</div>'
      +'<div class="acard"><h3>Modalidad y pago</h3>'+split('mode',['Retiro','Envío'])+split('pay',['Efectivo','Transferencia'])+'</div></div>'
      +'<div class="actions"><button type="button" class="btn quiet" data-act="csv">Descargar pedidos (CSV)</button></div>';
  }
  function exportCsv(){
    const cell=v=>{v=String(v??'');if(/^[=+\-@\t\r]/.test(v))v="'"+v;return'"'+v.replace(/"/g,'""')+'"'};
    const rows=[['N°','Fecha','Estado','Cliente','Teléfono','Modalidad','Dirección','Pago','Productos','Envío','Total']];
    orders.filter(inRange).slice().reverse().forEach(o=>rows.push([o.id,dm(o.created)+' '+hm(o.created),STATUS[o.status],o.name,o.phone,o.mode,o.address,o.pay,o.items.map(r=>r.n+'x '+r.name).join(' | '),o.delivery,o.total]));
    const blob=new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='lc-burger-pedidos.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  }

  /* ---------- carta ---------- */
  function tabCarta(b){
    b.innerHTML='<div class="actions" style="margin:0 0 6px"><button type="button" class="btn" data-act="newp">+ Nuevo producto</button></div><p class="note">Lo que cambies acá se ve al instante en la carta de los clientes.</p>'
      +(products.length?products.map((p,i)=>'<div class="prow'+(p.active?'':' off')+'">'+(p.img?'<img src="'+esc(p.img)+'" alt="">':'<div class="ph">LC</div>')
        +'<div><h3>'+esc(p.name)+'</h3><p>'+esc(p.category)+' · <b>'+money(p.price)+'</b></p><label class="switch"><input type="checkbox" data-avail="'+esc(p.id)+'"'+(p.active?' checked':'')+'> Disponible</label></div>'
        +'<div class="actions"><button type="button" class="btn quiet small" data-act="up" data-pid="'+esc(p.id)+'" aria-label="Subir '+esc(p.name)+'"'+(i?'':' disabled')+'>↑</button><button type="button" class="btn quiet small" data-act="down" data-pid="'+esc(p.id)+'" aria-label="Bajar '+esc(p.name)+'"'+(i<products.length-1?'':' disabled')+'>↓</button>'
        +'<button type="button" class="btn quiet small" data-act="editp" data-pid="'+esc(p.id)+'">Editar</button><button type="button" class="btn danger small" data-act="delp" data-pid="'+esc(p.id)+'">Eliminar</button></div></div>').join(''):'<p class="empty">La carta está vacía. Agregá tu primer producto.</p>');
  }
  function openProduct(id){
    const p=products.find(x=>x.id===id)||{name:'',description:'',price:'',category:'Hamburguesas',img:'',active:true};
    editing=id||null;draftImg=p.img||'';
    const cats=[...new Set(products.map(x=>x.category).concat(['Hamburguesas','Para compartir','Combos','Bebidas','Postres']))];
    el('pform-body').innerHTML='<h2>'+(id?'Editar producto':'Nuevo producto')+'</h2>'
      +'<label class="f"><span>Nombre</span><input name="name" maxlength="60" required value="'+esc(p.name)+'"></label>'
      +'<label class="f"><span>Descripción</span><textarea name="description" maxlength="160">'+esc(p.description)+'</textarea></label>'
      +'<div class="fgrid"><label class="f"><span>Precio ($)</span><input name="price" type="number" inputmode="numeric" min="0" max="9999999" step="1" required value="'+esc(p.price)+'"></label>'
      +'<label class="f"><span>Categoría</span><input name="category" list="cats" maxlength="30" value="'+esc(p.category)+'"><datalist id="cats">'+cats.map(c=>'<option value="'+esc(c)+'">').join('')+'</datalist></label></div>'
      +'<div class="f"><span>Foto</span><img class="preview" id="pimg" alt="Vista previa" '+(draftImg?'src="'+esc(draftImg)+'"':'hidden')+'><input type="file" id="pfile" accept="image/*"><button type="button" class="btn quiet small" data-act="noimg" style="justify-self:start">Quitar foto</button></div>'
      +'<label class="switch"><input type="checkbox" name="active"'+(p.active?' checked':'')+'> Disponible en la carta</label><p class="msg bad" id="perr" role="alert" hidden></p>'
      +'<button class="btn wide" type="submit">Guardar</button>';
    el('pdialog').showModal();
  }
  function resizeImage(file){
    return new Promise((res,rej)=>{
      if(!/^image\//.test(file.type)||file.size>15e6)return rej(new Error('Elegí una imagen de hasta 15 MB.'));
      const url=URL.createObjectURL(file),img=new Image();
      img.onload=()=>{const s=Math.min(1,640/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
        let out=c.toDataURL('image/webp',.8);if(!out.startsWith('data:image/webp'))out=c.toDataURL('image/jpeg',.8);res(out)};
      img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('No se pudo leer esa imagen.'))};img.src=url;
    });
  }
  function saveProduct(form){
    const f=new FormData(form),name=String(f.get('name')||'').trim(),price=Number(f.get('price')),err=el('perr');
    const fail=m=>{err.textContent=m;err.hidden=false};
    if(!name)return fail('Escribí el nombre del producto.');
    if(!Number.isFinite(price)||price<0||price>9999999)return fail('Ingresá un precio válido.');
    const list=LC.getProducts(),rec={id:editing||('p'+Date.now().toString(36)),name,description:String(f.get('description')||'').trim(),price:Math.round(price),category:String(f.get('category')||'').trim()||'Otros',img:LC.safeImg(draftImg),active:f.get('active')==='on'};
    const i=list.findIndex(x=>x.id===editing);if(i>=0)list[i]=rec;else list.push(rec);
    if(!LC.saveProducts(list))return fail('No hay espacio para guardar. Probá con una foto más chica.');
    el('pdialog').close();LC.emit('products');renderAdmin();LC.toast('Producto guardado');
  }
  function mutateProducts(fn){const l=LC.getProducts();fn(l);LC.saveProducts(l);LC.emit('products');renderAdmin()}

  /* ---------- ajustes ---------- */
  function tabAjustes(b){
    const s=settings;
    b.innerHTML='<form class="acard" id="sform" novalidate><h3>Datos del local</h3>'
      +'<div class="fgrid"><label class="f"><span>Nombre</span><input name="name" maxlength="40" required value="'+esc(s.name)+'"></label><label class="f"><span>Frase</span><input name="tagline" maxlength="60" value="'+esc(s.tagline)+'"></label></div>'
      +'<label class="f"><span>Horario</span><input name="hours" maxlength="80" value="'+esc(s.hours)+'"></label>'
      +'<div class="fgrid"><label class="f"><span>WhatsApp del local (opcional)</span><input name="whatsapp" type="tel" inputmode="tel" maxlength="20" value="'+esc(s.whatsapp)+'"></label>'
      +'<label class="f"><span>Clave del panel (4 a 8 números, vacío = sin clave)</span><input name="pin" inputmode="numeric" maxlength="8" autocomplete="off" value="'+esc(s.pin)+'"></label></div>'
      +'<div class="fgrid"><label class="f"><span>Costo de envío ($)</span><input name="deliveryFee" type="number" min="0" max="99999" step="1" value="'+s.deliveryFee+'"></label>'
      +'<label class="f"><span>Pedido mínimo ($, 0 = sin mínimo)</span><input name="minOrder" type="number" min="0" max="999999" step="1" value="'+s.minOrder+'"></label></div>'
      +'<p class="msg bad" id="serr" role="alert" hidden></p><button class="btn" type="submit">Guardar ajustes</button></form>'
      +'<div class="acard"><h3>Datos de la demo</h3><p class="note">Todo vive en este navegador. Nada sale a internet.</p><div class="actions">'
      +'<button type="button" class="btn quiet" data-act="seed">Cargar pedidos de ejemplo</button><button type="button" class="btn danger" data-act="clearorders">Borrar todos los pedidos</button><button type="button" class="btn danger" data-act="reset">Restaurar la demo</button></div></div>';
  }
  function saveSettings(form){
    const f=Object.fromEntries(new FormData(form)),err=el('serr');
    const fail=m=>{err.textContent=m;err.hidden=false};
    if(!String(f.name||'').trim())return fail('El local necesita un nombre.');
    if(f.pin&&!/^\d{4,8}$/.test(f.pin))return fail('La clave debe tener entre 4 y 8 números (o dejala vacía).');
    const next={...settings,name:f.name.trim(),tagline:f.tagline.trim(),hours:f.hours.trim(),whatsapp:String(f.whatsapp||'').replace(/\D/g,''),pin:f.pin||'',deliveryFee:int(f.deliveryFee,0,99999),minOrder:int(f.minOrder,0,999999)};
    if(!LC.saveSettings(next))return fail('No se pudieron guardar los ajustes.');
    sessionStorage.setItem(AUTH,'1');LC.emit('settings');renderAdmin();LC.toast('Ajustes guardados');
  }
  function seedOrders(){
    const names=['Lucas Herrera','Camila Soto','Nahuel Ibarra','Valentina Ruiz','Tomás Paredes','Agustina Vera','Matías Quiroga','Julieta Ferreyra'];
    const ps=LC.getProducts().filter(p=>p.active);if(!ps.length)return LC.toast('Primero cargá productos en la carta');
    let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
    const list=LC.getOrders(),made=[];let id=LC.nextId(list);
    for(let d=6;d>=0;d--){
      const n=d===0?4:2+Math.floor(rnd()*4);
      for(let k=0;k<n;k++){
        const t=new Date();t.setHours(20+Math.floor(rnd()*3),Math.floor(rnd()*60),0,0);t.setDate(t.getDate()-d);
        let ts=t.getTime();if(d===0)ts=Date.now()-(k+1)*11*60000;
        const items=[...ps].sort(()=>rnd()-.5).slice(0,1+Math.floor(rnd()*2)).map(p=>({id:p.id,name:p.name,n:p.id==='combo'||rnd()<.7?1:2,price:p.price}));
        const mode=rnd()<.45?'Envío':'Retiro',sub=items.reduce((s,r)=>s+r.price*r.n,0),dl=mode==='Envío'?settings.deliveryFee:0;
        const status=d>0?(rnd()<.1?'cancelado':'entregado'):['pendiente','preparando','listo','entregado'][k%4];
        made.push({id:id++,created:ts,updated:ts,status,name:names[Math.floor(rnd()*names.length)],phone:'2901000'+String(100+Math.floor(rnd()*900)),mode,address:mode==='Envío'?'Calle de ejemplo '+(100+Math.floor(rnd()*900)):'',pay:rnd()<.6?'Efectivo':'Transferencia',notes:'',items,subtotal:sub,delivery:dl,total:sub+dl});
      }
    }
    LC.saveOrders([...made,...list]);known=null;LC.emit('orders');renderAdmin();LC.toast(made.length+' pedidos de ejemplo cargados');
  }

  /* ---------- eventos ---------- */
  document.addEventListener('click',e=>{
    const t=e.target.closest('button,a');if(!t||!inPanel())return;const d=t.dataset;
    if(d.tab){tab=d.tab;history.replaceState(null,'','#panel/'+tab);renderAdmin()}
    else if(d.filter){filter=d.filter;renderTab()}
    else if(d.range){range=d.range;renderTab()}
    else if(d.act==='adv'){const o=orders.find(x=>x.id===+d.id);if(o&&NEXT[o.status])setStatus(o.id,NEXT[o.status][0])}
    else if(d.act==='cancel'){if(confirm('¿Cancelar el pedido #'+d.id+'?'))setStatus(+d.id,'cancelado')}
    else if(d.act==='print')printTicket(+d.id);
    else if(d.act==='csv')exportCsv();
    else if(d.act==='logout'){sessionStorage.removeItem(AUTH);renderAdmin()}
    else if(d.act==='newp')openProduct(null);
    else if(d.act==='editp')openProduct(d.pid);
    else if(d.act==='noimg'){draftImg='';const i=el('pimg');i.hidden=true;i.removeAttribute('src');const f=el('pfile');if(f)f.value=''}
    else if(d.act==='delp'){const p=products.find(x=>x.id===d.pid);if(p&&confirm('¿Eliminar "'+p.name+'" de la carta?'))mutateProducts(l=>l.splice(l.findIndex(x=>x.id===d.pid),1))}
    else if(d.act==='up'||d.act==='down'){mutateProducts(l=>{const i=l.findIndex(x=>x.id===d.pid),j=i+(d.act==='up'?-1:1);if(i>=0&&j>=0&&j<l.length)[l[i],l[j]]=[l[j],l[i]]})}
    else if(d.act==='seed')seedOrders();
    else if(d.act==='clearorders'){if(confirm('¿Borrar todos los pedidos de prueba?')){LC.saveOrders([]);known=null;LC.emit('orders');renderAdmin()}}
    else if(d.act==='reset'){if(confirm('Se borran pedidos, carta, ajustes y carrito de esta demo. ¿Seguir?')){LC.resetAll();known=null;sessionStorage.removeItem(AUTH);renderAdmin()}}
  });
  document.addEventListener('input',e=>{if(e.target.id==='oq'){q=e.target.value;renderOList()}});
  document.addEventListener('change',e=>{
    const t=e.target;
    if(t.id==='open-switch'){const s=LC.getSettings();s.open=t.checked;LC.saveSettings(s);settings=s;el('open-label').textContent=s.open?'Recibiendo pedidos':'Local cerrado';LC.emit('settings')}
    else if(t.dataset.avail){mutateProducts(l=>{const p=l.find(x=>x.id===t.dataset.avail);if(p)p.active=t.checked})}
    else if(t.id==='pfile'&&t.files[0]){resizeImage(t.files[0]).then(u=>{draftImg=u;const i=el('pimg');i.src=u;i.hidden=false;el('perr').hidden=true}).catch(er=>{const x=el('perr');x.textContent=er.message;x.hidden=false;t.value=''})}
  });
  document.addEventListener('submit',e=>{
    const id=e.target.id;
    if(id==='login'){e.preventDefault();if(new FormData(e.target).get('pin')===settings.pin){sessionStorage.setItem(AUTH,'1');renderAdmin()}else{el('login-err').hidden=false}}
    else if(id==='pform'){e.preventDefault();saveProduct(e.target)}
    else if(id==='sform'){e.preventDefault();saveSettings(e.target)}
  });
  el('pclose').onclick=()=>el('pdialog').close();
  el('pdialog').addEventListener('click',e=>{if(e.target===el('pdialog'))el('pdialog').close()});

  /* pedidos nuevos que entran desde la carta */
  LC.onChange(what=>{
    if(!inPanel()||!authed())return;
    if(el('pdialog').open)return;
    const fresh=LC.getOrders().filter(o=>known&&!known.has(o.id)&&o.status==='pendiente');
    if(fresh.length){LC.toast('Nuevo pedido #'+fresh[0].id+' · '+fresh[0].name);beep()}
    known=new Set(LC.getOrders().map(o=>o.id));
    if(!document.activeElement||!document.activeElement.closest('#tabbody form, #oq'))renderAdmin();
  });
  function beep(){try{const c=new(window.AudioContext||window.webkitAudioContext)(),o=c.createOscillator(),g=c.createGain();o.frequency.value=880;g.gain.value=.05;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.18)}catch{}}
  setInterval(()=>{if(inPanel()&&authed()&&tab==='pedidos'&&document.visibilityState==='visible'&&!el('pdialog').open&&document.activeElement?.id!=='oq')renderOList()},30000);

  window.addEventListener('hashchange',route);
  route();
})();

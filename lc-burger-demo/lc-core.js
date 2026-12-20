'use strict';
/* LC Burger · demo · datos compartidos entre la carta y el panel (todo en localStorage) */
window.LC=(function(){
  const K={products:'lc-burger.products.v2',settings:'lc-burger.settings.v2',orders:'lc-burger.orders.v2',oldOrders:'lc-burger.orders.v1',cart:'lc-burger.cart.v1',cust:'lc-burger.cust.v1',theme:'lc.demo.theme.v1'};
  const STATUS={pendiente:'Pendiente',preparando:'En preparación',listo:'Listo',entregado:'Entregado',cancelado:'Cancelado'};
  const FLOW=['pendiente','preparando','listo','entregado'];
  const el=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=n=>'$'+(Math.round(Number(n))||0).toLocaleString('es-AR');
  const int=(v,min,max,d=0)=>{const n=Math.trunc(Number(v));return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d};
  const read=(k,f)=>{try{const v=localStorage.getItem(k);return v==null?f:(JSON.parse(v)??f)}catch{return f}};
  const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}};

  const DEFAULT_PRODUCTS=[
    {id:'doble',name:'Doble con papas',description:'Hamburguesa doble con cheddar y papas fritas.',price:11900,img:'./img/doble.webp',category:'Hamburguesas',active:true},
    {id:'papas',name:'Papas con cheddar y panceta',description:'Papas fritas bañadas en cheddar con panceta crocante.',price:8400,img:'./img/papas.webp',category:'Para compartir',active:true},
    {id:'combo',name:'Combo selección',description:'5 hamburguesas dobles, papas y salsas para compartir.',price:54900,img:'./img/combo.webp',category:'Combos',active:true},
    {id:'empanadas',name:'Empanadas caseras de pescado',description:'Empanadas horneadas, porción de muestra.',price:7900,img:'./img/empanadas.webp',category:'Para compartir',active:true}
  ];
  const DEFAULT_SETTINGS={name:'LC Burger',tagline:'Locos por los Sabores',whatsapp:'',hours:'Todos los días de 20:00 a 00:00 (horario de muestra)',deliveryFee:2500,minOrder:0,open:true,pin:'1234'};

  const safeImg=u=>{u=String(u||'');return(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(u)||/^\.\/img\/[\w.-]+$/.test(u))?u:''};
  function cleanProduct(p,i){
    if(!p||typeof p!=='object')return null;
    const name=String(p.name||'').trim().slice(0,60);if(!name)return null;
    return{id:String(p.id||'p'+Date.now().toString(36)+i).replace(/[^\w-]/g,'').slice(0,40)||'p'+i,name,
      description:String(p.description||'').trim().slice(0,160),price:int(p.price,0,9999999),img:safeImg(p.img),
      category:String(p.category||'Otros').trim().slice(0,30)||'Otros',active:p.active!==false};
  }
  function getProducts(){
    const raw=read(K.products,null);
    if(!Array.isArray(raw))return DEFAULT_PRODUCTS.map(p=>({...p}));
    const seen=new Set();
    return raw.map(cleanProduct).filter(p=>p&&!seen.has(p.id)&&seen.add(p.id));
  }
  const saveProducts=list=>write(K.products,list);
  function getSettings(){
    const s={...DEFAULT_SETTINGS,...(read(K.settings,{})||{})};
    s.name=String(s.name||'LC Burger').slice(0,40);s.tagline=String(s.tagline||'').slice(0,60);
    s.whatsapp=String(s.whatsapp||'').replace(/\D/g,'').slice(0,15);s.hours=String(s.hours||'').slice(0,80);
    s.deliveryFee=int(s.deliveryFee,0,99999,2500);s.minOrder=int(s.minOrder,0,999999,0);s.open=s.open!==false;
    s.pin=/^\d{4,8}$/.test(String(s.pin))?String(s.pin):'';
    return s;
  }
  const saveSettings=s=>write(K.settings,s);

  function cleanOrder(o){
    if(!o||typeof o!=='object'||!Array.isArray(o.items))return null;
    const status=STATUS[o.status]?o.status:'pendiente';
    const items=o.items.map(r=>({id:String(r.id||''),name:String(r.name||'').slice(0,60),n:int(r.n,1,99,1),price:int(r.price,0,9999999)})).filter(r=>r.name);
    if(!items.length)return null;
    const subtotal=int(o.subtotal??items.reduce((s,r)=>s+r.price*r.n,0),0,99999999);
    const delivery=int(o.delivery,0,99999);
    return{id:int(o.id,1,99999999,0),created:int(o.created,0,9e15,Date.now()),updated:int(o.updated??o.created,0,9e15,Date.now()),status,
      name:String(o.name||'Cliente').slice(0,60),phone:String(o.phone||'').replace(/[^\d+]/g,'').slice(0,16),
      mode:o.mode==='Envío'?'Envío':'Retiro',address:String(o.address||'').slice(0,120),pay:o.pay==='Transferencia'?'Transferencia':'Efectivo',
      notes:String(o.notes||'').slice(0,200),items,subtotal,delivery,total:int(o.total??subtotal+delivery,0,99999999)};
  }
  function migrateOld(){
    const old=read(K.oldOrders,null);if(!Array.isArray(old))return[];
    return old.map(o=>cleanOrder({id:o.id,created:Date.now(),status:o.status==='Confirmado'?'preparando':'pendiente',name:'Cliente de prueba',phone:'',
      mode:o.mode,items:(o.items||[]).map(r=>({name:r.name,n:r.n,price:0})),total:o.total})).filter(Boolean);
  }
  function getOrders(){
    let raw=read(K.orders,null);
    if(!Array.isArray(raw)){raw=migrateOld();if(raw.length)write(K.orders,raw)}
    return raw.map(cleanOrder).filter(Boolean).sort((a,b)=>b.created-a.created||b.id-a.id);
  }
  const saveOrders=list=>write(K.orders,list);
  const nextId=list=>list.reduce((a,o)=>Math.max(a,o.id),1000)+1;

  /* aviso a la propia pestaña (el evento "storage" solo llega a las otras) */
  const listeners=[];
  const onChange=fn=>listeners.push(fn);
  const emit=what=>listeners.forEach(fn=>{try{fn(what)}catch(e){console.error(e)}});
  window.addEventListener('storage',e=>{if(!e.key||e.key.startsWith('lc-burger.'))emit(e.key||'all')});

  function waLink(phone,text){
    let d=String(phone||'').replace(/\D/g,'');if(d.length<8)return'';
    d=d.replace(/^0+/,'');if(!d.startsWith('54'))d='54'+(d.startsWith('9')?'':'9')+d;
    return'https://wa.me/'+d+'?text='+encodeURIComponent(text||'');
  }
  let toastTimer=0;
  function toast(text){const t=el('toast');if(!t)return;t.textContent=text;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true},2600)}
  function resetAll(){Object.values(K).forEach(k=>{if(k!==K.theme)try{localStorage.removeItem(k)}catch{}});emit('all')}

  return{K,STATUS,FLOW,el,esc,money,int,read,write,getProducts,saveProducts,getSettings,saveSettings,getOrders,saveOrders,nextId,onChange,emit,toast,waLink,resetAll,DEFAULT_PRODUCTS,DEFAULT_SETTINGS,safeImg};
})();

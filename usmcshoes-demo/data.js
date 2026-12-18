/* Datos de ejemplo + almacenamiento local de la demo (en la versión real esto vive en el servidor). */
const SIZES=[39,40,41,42,43,44,45];
const KEY='usmcshoes-demo-v3';
const money=n=>'$\u00a0'+Math.round(n).toLocaleString('es-AR');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];

const stockOf=(p,t)=>Math.max(0,+p.stock?.[t]||0);
function seed(){
  const P=[
    ['frankie','Frankie','Zapatos','Combinado con punta de charol','photo:frankie',129900,'Destacado'],
    ['borla-verde','Mocasín Borla Verde','Mocasines','Con borlas, hecho a mano','photo:mocasin-borla-verde',99900,'Nuevo'],
    ['bit-azul','Mocasín Bit Azul','Mocasines','Tela azul con vivos de cuero y bit metálico','photo:mocasin-bit-azul',109900,''],
    ['bit-negro','Mocasín Bit Negro','Mocasines','Tela negra con bit metálico','photo:mocasin-bit-negro',109900,''],
    ['gris','Mocasín Gris','Mocasines','Tela gris con vivo negro','photo:mocasin-gris',99900,''],
    ['arena','Mocasín Arena','Mocasines','Tela natural con vivos de cuero','photo:mocasin-arena',99900,''],
    ['jean','Mocasín Jean','Mocasines','Denim azul con vivos naranja','photo:mocasin-jean',104900,''],
    ['trenzado','Zapato Trenzado Natural','Zapatos','Cuero trenzado, color natural','photo:trenzado',119900,''],
    ['detroit','Suecos Detroit','Suecos','Modelo Detroit','photo:detroit',94900,''],
    ['botineta-chelsea','Botineta Chelsea','Botas','Cuero marrón oscuro con elásticos laterales','photo:botineta-chelsea',129900,''],
    ['derby-bicolor','Derby Bicolor','Zapatos','Cuero azul marino con puntera cognac','photo:derby-bicolor',134900,''],
    ['oliva','Mocasín Oliva','Mocasines','Tela verde oliva con vivos de cuero','photo:mocasin-oliva',99900,''],
    ['trenzado-negro','Zapato Trenzado Negro','Zapatos','Cuero trenzado negro','photo:trenzado-negro',119900,''],
    ['gamuza-azul','Mocasín Gamuza Azul','Mocasines','Gamuza azul marino con vivo de cuero','photo:mocasin-gamuza-azul',109900,''],
    ['estribo-marron','Mocasín Estribo Marrón','Mocasines','Cuero marrón con estribo plateado','photo:mocasin-estribo-marron',124900,''],
    ['oxford-charol','Oxford Charol','Zapatos','Charol negro con puntera','photo:oxford-charol',139900,''],
    ['derby-cognac','Derby Cognac','Zapatos','Cuero cognac liso, cordones encerados','photo:derby-cognac',119900,''],
    ['borla-bordo','Mocasín Borla Bordó','Mocasines','Cuero bordó con borlas','photo:mocasin-borla-bordo',114900,''],
    ['borla-marron','Mocasín Borla Marrón','Mocasines','Cuero marrón con borlas y vivo crema','photo:mocasin-borla-marron',114900,''],
  ];
  const products=P.map(([id,name,c,desc,img,price,tag])=>({id,name,cat:c,desc,img,price,tag,featured:tag==='Destacado',active:true}));
  const ST={frankie:[2,3,4,3,3,2,0],'borla-verde':[3,4,5,4,3,2,1],'bit-azul':[2,3,4,3,2,0,0],'bit-negro':[4,5,3,4,3,2,1],gris:[3,2,4,5,3,2,2],arena:[2,3,3,4,2,1,0],jean:[0,2,3,3,4,2,1],trenzado:[1,2,3,3,2,1,0],detroit:[2,3,4,4,3,2,1],'botineta-chelsea':[2, 3, 4, 3, 3, 2, 1],'derby-bicolor':[2, 3, 3, 4, 3, 1, 0],'oliva':[3, 3, 4, 3, 2, 2, 1],'trenzado-negro':[1, 2, 3, 3, 2, 0, 0],'gamuza-azul':[2, 4, 3, 4, 3, 2, 1],'estribo-marron':[3, 2, 4, 3, 3, 1, 2],'oxford-charol':[0, 2, 3, 4, 2, 2, 1],'derby-cognac':[2, 3, 3, 3, 4, 2, 0],'borla-bordo':[3, 3, 2, 4, 3, 1, 1],'borla-marron':[2, 4, 4, 3, 2, 2, 0]};
  products.forEach(p=>{p.stock={};SIZES.forEach((t,k)=>{p.stock[t]=ST[p.id][k]})});
  const now=Date.now(),H=36e5;
  const it=(id,t,q=1)=>{const p=products.find(x=>x.id===id);return{id,name:p.name,t,qty:q,price:p.price}};
  const orders=[
    {id:1004,ts:now-0.4*H,name:'Matías Gómez',phone:'11 5555 0142',mode:'Retiro',address:'',note:'Paso después de las 18.',status:'nuevo',pay:'Efectivo',items:[it('frankie',42)]},
    {id:1003,ts:now-5*H,name:'Federico Ruiz',phone:'11 5555 0177',mode:'Envío',address:'Calle de ejemplo 123',note:'',status:'confirmado',pay:'Transferencia',items:[it('borla-verde',43)]},
    {id:1002,ts:now-27*H,name:'Lucas Benítez',phone:'11 5555 0119',mode:'Retiro',address:'',note:'',status:'entregado',pay:'Efectivo',items:[it('bit-negro',41),it('detroit',42)]},
    {id:1001,ts:now-52*H,name:'Ignacio Paz',phone:'11 5555 0163',mode:'Envío',address:'Calle de ejemplo 456',note:'',status:'entregado',pay:'Transferencia',items:[it('trenzado',44)]},
    {id:1000,ts:now-75*H,name:'Joaquín Vera',phone:'11 5555 0190',mode:'Retiro',address:'',note:'',status:'cancelado',pay:'Efectivo',items:[it('jean',40)]},
  ];
  const wl=[['frankie',45,'Tomás Acosta','11 5555 0128'],['jean',39,'Gonzalo Medina','11 5555 0186']].map(([prodId,t,name,phone],k)=>({id:k+1,prodId,t,name,phone,ts:now-(k+2)*H*5,done:false}));
  const g=products.find(p=>p.id==='gris');g.oldPrice=Math.round(g.price*1.2/100)*100;
  return{v:3,products,orders,waitlist:wl,settings:{name:'Usmcshoes',wa:'',address:'',hours:'',shipping:3500,freeFrom:150000,pin:'1234',alias:'',payNote:''}};
}
let db;
function load(){try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&d.v===3){d.waitlist??=[];d.settings.alias??='';d.settings.payNote??='';return d}}catch{}return seed()}
function save(){try{localStorage.setItem(KEY,JSON.stringify(db))}catch{toast('No se pudo guardar: el navegador se quedó sin espacio. Probá con fotos más chicas.')}}
if(/[?&]reset\b/.test(location.search)){try{localStorage.removeItem(KEY);sessionStorage.clear()}catch{}history.replaceState(null,'',location.pathname+location.hash)}
db=load();
addEventListener('storage',e=>{if(e.key===KEY){db=load();window.rerender&&window.rerender()}});
const prod=id=>db.products.find(p=>p.id===id);
const totalStock=p=>SIZES.reduce((a,t)=>a+stockOf(p,t),0);
function photo(p,cls=''){
  const [k,a,x,y]=String(p.img||'').split(':');
  if(k==='sprite')return `<div class="photo sprite ${cls}" role="img" aria-label="${esc(p.name)}"><span style="background-image:url(assets/${a}.webp);background-position:${x}% ${y}%"></span></div>`;
  const src=k==='photo'?`assets/${a}.webp`:p.img;
  return src?`<div class="photo ${cls}"><img loading="lazy" src="${esc(src)}" alt="${esc(p.name)}"></div>`:`<div class="photo ${cls} blank">Sin foto</div>`;
}
let toastT;
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),2200)}

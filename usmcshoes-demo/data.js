/* Datos de ejemplo + almacenamiento local de la demo (en la versión real esto vive en el servidor). */
const SIZES=[35,36,37,38,39,40,41];
const KEY='usmcshoes-demo-v2';
const money=n=>'$\u00a0'+Math.round(n).toLocaleString('es-AR');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];

const stockOf=(p,t)=>Math.max(0,+p.stock?.[t]||0);
function seed(){
  const P=[
    ['fae','Zapatillas Fae','Zapatillas','Cuero vacuno','photo:fae',70000,'Foto real'],
    ['frankie','Frankie combinado','Zapatos','Cuero vacuno y charol','photo:frankie',129900,'Destacado'],
    ['mocasin','Mocasines','Mocasines','Cuero vacuno','photo:mocasin',99900,'Foto real'],
    ['trenzado','Zapato trenzado','Zapatos','Cuero vacuno','photo:trenzado',119900,'Foto real'],
    ['detroit','Suecos Detroit','Suecos','Modelo Detroit','photo:detroit',94900,'Foto real'],
  ];
  const sprites={zapatillas:['Zapatilla Marfil','Zapatilla Grafito','Zapatilla Tiza','Zapatilla Cognac','Zapatilla Marino','Zapatilla Bosque'],
    mocasines:['Mocasín Espresso','Mocasín Bordó','Mocasín Arena','Mocasín Negro Track','Mocasín Oliva','Mocasín Trenzado Marfil'],
    zapatos:['Derby Negro','Oxford Avellana','Derby Trenzado Nogal','Desert Azul','Oxford Vino','Hebilla Chocolate'],
    suecos:['Sueco Piedra','Sueco Negro Graneado','Sueco Terracota','Sueco Marfil','Sueco Chocolate','Sueco Oliva']};
  const cat={zapatillas:'Zapatillas',mocasines:'Mocasines',zapatos:'Zapatos',suecos:'Suecos'};
  const base={Zapatillas:89900,Mocasines:99900,Zapatos:119900,Suecos:94900};
  const products=P.map(([id,name,c,desc,img,price,tag])=>({id,name,cat:c,desc,img,price,tag,featured:tag==='Destacado',active:true}));
  Object.entries(sprites).forEach(([k,names])=>names.forEach((name,i)=>products.push({id:k+'-'+(i+1),name,cat:cat[k],desc:'Modelo ilustrativo',img:`sprite:${k}:${(i%3)*50}:${i<3?0:100}`,price:base[cat[k]]+(i%3)*5000,tag:i===0?'Nuevo':'',featured:false,active:true})));
  products.forEach((p,i)=>{p.stock={};SIZES.forEach(t=>{p.stock[t]=(t+i)%7===0?0:(t+2*i)%6===0?1+(t%2):3+((t*3+i*5)%5)})});
  const now=Date.now(),H=36e5;
  const it=(id,t,q=1)=>{const p=products.find(x=>x.id===id);return{id,name:p.name,t,qty:q,price:p.price}};
  const orders=[
    {id:1004,ts:now-0.4*H,name:'Camila Rojas',phone:'2901 555 0142',mode:'Retiro',address:'',note:'Paso después de las 18.',status:'nuevo',items:[it('frankie',38),it('fae',37)]},
    {id:1003,ts:now-5*H,name:'Lucía Ferreyra',phone:'2901 555 0177',mode:'Envío',address:'Calle de ejemplo 123',note:'',status:'confirmado',items:[it('mocasines-2',39)]},
    {id:1002,ts:now-27*H,name:'Martín Quiroga',phone:'2901 555 0119',mode:'Retiro',address:'',note:'',status:'entregado',items:[it('zapatos-2',41),it('suecos-1',40)]},
    {id:1001,ts:now-52*H,name:'Sofía Vera',phone:'2901 555 0163',mode:'Envío',address:'Calle de ejemplo 456',note:'',status:'entregado',items:[it('zapatillas-4',36)]},
    {id:1000,ts:now-75*H,name:'Nicolás Paz',phone:'2901 555 0190',mode:'Retiro',address:'',note:'',status:'cancelado',items:[it('detroit',40)]},
  ];
  const wl=[];[['Camila Rojas','2901 555 0142'],['Lucía Ferreyra','2901 555 0177']].forEach(([name,phone],k)=>{const p=products[k+1],t=SIZES.find(x=>stockOf(p,x)===0)||SIZES[0];wl.push({id:k+1,prodId:p.id,t,name,phone,ts:now-(k+2)*H*5,done:false})});
  products.find(p=>p.id==='zapatos-3').oldPrice=Math.round(products.find(p=>p.id==='zapatos-3').price*1.2/100)*100;
  return{v:2,products,orders,waitlist:wl,settings:{name:'Usmcshoes',wa:'',address:'',hours:'',shipping:3500,freeFrom:150000,pin:'1234',alias:'',payNote:''}};
}
let db;
function load(){try{const d=JSON.parse(localStorage.getItem(KEY));if(d&&d.v===2){d.waitlist??=[];d.settings.alias??='';d.settings.payNote??='';return d}}catch{}return seed()}
function save(){try{localStorage.setItem(KEY,JSON.stringify(db))}catch{toast('No se pudo guardar: el navegador se quedó sin espacio. Probá con fotos más chicas.')}}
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

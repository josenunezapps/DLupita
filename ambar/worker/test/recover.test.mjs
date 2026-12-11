import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs'; import assert from 'node:assert/strict';
const W=new URL('../', import.meta.url).pathname;
const worker=(await import(W+'src/index.js')).default;
const sqlite=new DatabaseSync(':memory:'); for (const f of ['schema.sql','club.sql']) sqlite.exec(readFileSync(W+f,'utf8'));
class St{constructor(q,a=[]){this.q=q;this.a=a}bind(...a){return new St(this.q,a)}p(){return sqlite.prepare(this.q)}async first(){return this.p().get(...this.a)??null}async all(){return{results:this.p().all(...this.a)}}async run(){this.p().run(...this.a);return{}}x(){return /^\s*select/i.test(this.q)?{results:this.p().all(...this.a)}:(this.p().run(...this.a),{results:[]})}}
const DB={prepare:q=>new St(q),async batch(l){return l.map(s=>s.x())}};
// prueba del correo de confirmación y de "¿No tenés el número de turno?" (Resend simulado)
const sent=[]; globalThis.fetch=async(u,o)=>{sent.push(JSON.parse(o.body));return new Response('{}',{status:200})};
const env={SG_DB:DB,DEMO:'1',RESEND_API_KEY:'x',ASSETS:{fetch:async()=>new Response('')}};let ip=1;
const call=async(m,p,b)=>{const r=await worker.fetch(new Request('https://ambar.agendamiturno.com.ar/api/'+p,{method:m,headers:{'Content-Type':'application/json','CF-Connecting-IP':'1.1.1.'+(ip++)},body:b?JSON.stringify(b):undefined}),env);return{status:r.status,...await r.json()}};
const d=new Date(Date.now()+5*864e5);while(![2,3,4,5].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()+1);
let r=await call('POST','bookings',{id:'SG-ABC123',name:'José',phone:'2901 475313',email:'Jose@Example.com',serviceId:'podoestetica',barberId:'estetica',date:d.toISOString().slice(0,10),time:'10:00',_t:Date.now()-6000});
assert.equal(r.status,200,r.error); const conf=sent[0];
assert.ok(conf.html.includes('SG-ABC123') && conf.html.includes('mis-turnos=SG-ABC123'),'confirmación con número y link a Mis turnos');
assert.ok(conf && conf.html.includes('SG-ABC123') && conf.html.includes('mis-turnos=SG-ABC123'),'confirmación con número y link');
sent.length=0;
r=await call('POST','mine/recover',{phone:'2901475313',email:'otro@x.com'}); assert.equal(sent.length,0,'correo distinto: no manda');
await DB.prepare("DELETE FROM kv WHERE key LIKE 'recover:%'").run();
r=await call('POST','mine/recover',{phone:'2901475313',email:'jose@example.com'}); assert.equal(sent.length,1); assert.ok(sent[0].html.includes('SG-ABC123'));
r=await call('POST','mine/recover',{phone:'2901475313',email:'jose@example.com'}); assert.equal(sent.length,1,'máximo uno cada 2 minutos'); assert.ok(r.message);
console.log('✓ recuperación por correo ok');

// remitente: agendamiturno.com.ar y, si Resend lo rechaza (dominio sin verificar), zenix.com.ar
{
  const froms = [];
  globalThis.fetch = async (u, o) => { const b = JSON.parse(o.body); froms.push(b.from); return new Response('{}', { status: b.from.includes('agendamiturno') ? 403 : 200 }); };
  await DB.prepare("DELETE FROM kv WHERE key LIKE 'recover:%'").run();
  await call('POST', 'mine/recover', { phone: '2901475313', email: 'jose@example.com' });
  assert.deepEqual(froms.map(f => f.match(/@([^>]+)/)[1]), ['agendamiturno.com.ar', 'zenix.com.ar'], 'cae a zenix.com.ar si el dominio nuevo no está verificado');
  console.log('✓ remitente con respaldo ok');
}

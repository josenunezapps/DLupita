// API de la demo de Norte Aberturas. El sitio está en zenix.com.ar y habla con este Worker.
import { DurableObject } from 'cloudflare:workers';

const ORIGINS = ['https://zenix.com.ar', 'https://www.zenix.com.ar'];
const MAX_BODY = 4 * 1024 * 1024;
// Demo abierta: el panel edita sin contraseña. Los pedidos no se pueden leer desde afuera.
// Para volver a pedir contraseña, poner en false.
const OPEN = true;
const SESSION_MS = 30 * 24 * 3600 * 1000;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}

function cleanData(body) {
  if (!Array.isArray(body.products) || body.products.length > 150) fail(400, 'Catálogo inválido');
  const products = body.products.map(p => {
    const name = str(p?.name, 100);
    if (!name) fail(400, 'Hay un producto sin nombre');
    const price = p.price === null || p.price === '' || p.price === undefined ? null : Math.round(Number(p.price));
    return {
      id: str(p.id, 90), name, category: str(p.category, 45), description: str(p.description, 350),
      price: price === null || !(price >= 0 && price <= 999999999) ? null : price,
      image: String(p.image ?? ''), code: str(p.code, 32),
    };
  });
  const categories = (Array.isArray(body.categories) ? body.categories : []).slice(0, 24).map(c => str(c, 45)).filter(Boolean);
  const options = (Array.isArray(body.options) ? body.options : []).slice(0, 40).map(o => ({
    category: str(o?.category, 45), name: str(o?.name, 40),
    values: (Array.isArray(o?.values) ? o.values : []).slice(0, 20).map(v => str(v, 40)).filter(Boolean),
  })).filter(o => o.category && o.name && o.values.length);
  const info = { address: str(body.info?.address, 160), hours: str(body.info?.hours, 160), zone: str(body.info?.zone, 160) };
  return { products, categories, options, info };
}

export class NorteStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, city TEXT NOT NULL, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, page TEXT NOT NULL, device TEXT NOT NULL)');
    this.hits = new Map();
  }
  get(k) { const r = this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray()[0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { this.sql.exec('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  limit(key, max, ms) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter(t => now - t < ms);
    if (list.length >= max) fail(429, 'Demasiados intentos. Probá de nuevo en unos minutos.');
    list.push(now); this.hits.set(key, list);
  }
  async session() {
    const token = random();
    this.sql.exec('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.sql.exec('INSERT INTO sessions (hash, expires) VALUES (?, ?)', await sha(token), Date.now() + SESSION_MS);
    return { token };
  }
  async auth(request) {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const hash = await sha(token);
    if (!token || !this.sql.exec('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?', hash, Date.now()).toArray().length) fail(401, 'Entrá de nuevo con la contraseña');
    return hash;
  }
  async body(request) {
    const text = await request.text();
    if (text.length > MAX_BODY) fail(413, 'Demasiado grande. Cargá menos fotos por vez.');
    try { return JSON.parse(text) || {}; } catch { fail(400, 'Pedido inválido'); }
  }
  savePhotos(products, origin) {
    for (const p of products) {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(p.image);
      if (m) {
        const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        if (bytes.length > 900000) fail(413, 'Una foto es demasiado pesada');
        const id = crypto.randomUUID();
        this.sql.exec('INSERT INTO photos (id, type, data) VALUES (?, ?, ?)', id, m[1], bytes.buffer);
        p.image = origin + '/foto/' + id;
      } else if (!/^https?:\/\//.test(p.image) || p.image.length > 1500) p.image = '';
    }
    const used = new Set(products.map(p => p.image.split('/foto/')[1]).filter(Boolean));
    for (const r of this.sql.exec('SELECT id FROM photos').toArray()) if (!used.has(r.id)) this.sql.exec('DELETE FROM photos WHERE id = ?', r.id);
  }

  async fetch(request) {
    try { return await this.route(request); }
    catch (e) {
      if (!e.status) console.error(e);
      return Response.json({ error: e.status ? e.message : 'Error del servidor' }, { status: e.status || 500 });
    }
  }
  async route(request) {
    const url = new URL(request.url), path = url.pathname, method = request.method;
    const ip = request.headers.get('CF-Connecting-IP') || 'local';

    if (method === 'GET' && path.startsWith('/foto/')) {
      const r = this.sql.exec('SELECT type, data FROM photos WHERE id = ?', path.slice(6)).toArray()[0];
      if (!r) fail(404, 'No está');
      return new Response(r.data, { headers: { 'Content-Type': r.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    }
    // Registro de visitas: solo hora, página y celu/compu (sin IP ni datos personales).
    if (method === 'POST' && path === '/api/visit') {
      this.limit('visit:' + ip, 20, 600000);
      this.limit('visit:all', 300, 3600000);
      const page = (await this.body(request)).page === 'panel' ? 'panel' : 'tienda';
      const device = /Mobi|Android|iPhone/i.test(request.headers.get('User-Agent') || '') ? 'celular' : 'compu';
      this.sql.exec('INSERT INTO visits (at, page, device) VALUES (?, ?, ?)', Date.now(), page, device);
      this.sql.exec('DELETE FROM visits WHERE id NOT IN (SELECT id FROM visits ORDER BY id DESC LIMIT 500)');
      return Response.json({ ok: true });
    }
    if (method === 'GET' && path === '/visitas') {
      const when = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Ushuaia', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const rows = this.sql.exec('SELECT at, page, device FROM visits ORDER BY id DESC LIMIT 100').toArray();
      const list = rows.map(r => '<li><b>' + when.format(new Date(r.at)) + '</b><br>Abrieron ' + (r.page === 'panel' ? 'el panel' : 'la tienda') + ', desde ' + (r.device === 'compu' ? 'una compu' : 'un celular') + '</li>').join('');
      return new Response('<!doctype html><html lang="es-AR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Visitas a la demo de Norte</title><style>body{font:16px/1.4 system-ui;max-width:480px;margin:0 auto;padding:20px}ul{list-style:none;padding:0}li{padding:12px 0;border-bottom:1px solid #ddd}</style><h1>Visitas a la demo de Norte</h1>' + (list ? '<ul>' + list + '</ul>' : '<p>Todavía no entró nadie.</p>'), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } });
    }
    if (method === 'GET' && path === '/api/public') return Response.json({ open: OPEN, configured: !!this.get('password'), rev: this.get('rev') || 0, data: this.get('data') });

    if (OPEN && (path === '/api/setup' || path === '/api/login')) fail(403, 'La demo está abierta, sin contraseña');
    if (method === 'POST' && (path === '/api/setup' || path === '/api/login')) {
      this.limit('login:' + ip, 8, 600000);
      const password = String((await this.body(request)).password ?? '').slice(0, 200);
      if (path === '/api/setup') {
        if (this.get('password')) fail(409, 'La contraseña ya está creada');
        if (password.length < 8) fail(400, 'La contraseña necesita 8 caracteres o más');
        const salt = random(), hash = await derive(password, salt);
        if (this.get('password')) fail(409, 'La contraseña ya está creada');
        this.set('password', { salt, hash });
      } else {
        this.limit('login:all', 60, 600000);
        const saved = this.get('password');
        if (!saved || await derive(password, saved.salt) !== saved.hash) fail(401, 'Contraseña incorrecta');
      }
      return Response.json(await this.session());
    }

    if (method === 'POST' && path === '/api/orders') {
      this.limit('order:' + ip, 6, 600000);
      this.limit('order:all', 120, 3600000);
      const b = await this.body(request);
      const text = str(b.text, 3000);
      if (!text) fail(400, 'Pedido vacío');
      this.sql.exec('INSERT INTO orders (created, kind, name, city, text) VALUES (?, ?, ?, ?, ?)', Date.now(), b.kind === 'medida' ? 'medida' : 'presupuesto', str(b.name, 80), str(b.city, 100), text);
      this.sql.exec('DELETE FROM orders WHERE id NOT IN (SELECT id FROM orders ORDER BY id DESC LIMIT 500)');
      return Response.json({ ok: true });
    }

    const openEdit = OPEN && method === 'PUT' && path === '/api/data';
    if (openEdit) this.limit('edit:' + ip, 60, 600000);
    // Desde acá, solo con sesión (salvo editar el catálogo mientras la demo está abierta).
    const session = openEdit ? null : await this.auth(request);
    if (method === 'POST' && path === '/api/logout') {
      this.sql.exec('DELETE FROM sessions WHERE hash = ?', session);
      return Response.json({ ok: true });
    }
    if (method === 'PUT' && path === '/api/data') {
      const b = await this.body(request);
      const data = cleanData(b);
      if (Number(b.rev) !== (this.get('rev') || 0)) fail(409, 'El catálogo cambió desde otro dispositivo');
      const rev = (this.get('rev') || 0) + 1;
      this.ctx.storage.transactionSync(() => {
        this.savePhotos(data.products, url.origin);
        this.set('data', data); this.set('rev', rev);
      });
      return Response.json({ rev, data });
    }
    if (method === 'GET' && path === '/api/orders') return Response.json({ orders: this.sql.exec('SELECT * FROM orders ORDER BY id DESC').toArray() });
    const order = /^\/api\/orders\/(\d+)$/.exec(path);
    if (order && method === 'PATCH') {
      this.sql.exec('UPDATE orders SET done = ? WHERE id = ?', (await this.body(request)).done ? 1 : 0, Number(order[1]));
      return Response.json({ ok: true });
    }
    if (order && method === 'DELETE') {
      this.sql.exec('DELETE FROM orders WHERE id = ?', Number(order[1]));
      return Response.json({ ok: true });
    }
    fail(404, 'No está');
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
    const cors = allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && !allowed && request.method !== 'GET') return Response.json({ error: 'Origen no permitido' }, { status: 403 });
    const res = await env.STORE.get(env.STORE.idFromName('norte')).fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    if (!new URL(request.url).pathname.startsWith('/foto/')) out.headers.set('Cache-Control', 'no-store');
    return out;
  },
};

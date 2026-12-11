// Servidor local para probar la app completa en el navegador sin Cloudflare: el Worker real + D1 simulada (node:sqlite).
// Correr: node test/dev-server.mjs [puerto]   →   http://localhost:8787/  y  /admin/
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import worker from '../src/index.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const sqlite = new DatabaseSync(process.env.DB_FILE || ':memory:');
try { for (const f of ['../schema.sql', '../club.sql']) sqlite.exec(readFileSync(new URL(f, import.meta.url), 'utf8')); } catch {}
class Stmt { constructor(sql, a = []) { this.sql = sql; this.a = a; } bind(...a) { return new Stmt(this.sql, a); } p() { return sqlite.prepare(this.sql); }
  async first() { return this.p().get(...this.a) ?? null; } async all() { return { results: this.p().all(...this.a) }; } async run() { this.p().run(...this.a); return {}; }
  x() { return /^\s*select/i.test(this.sql) ? { results: this.p().all(...this.a) } : (this.p().run(...this.a), { results: [] }); } }
const DB = { prepare: s => new Stmt(s), async batch(l) { sqlite.exec('BEGIN'); try { const r = l.map(s => s.x()); sqlite.exec('COMMIT'); return r; } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const ASSETS = { fetch: async req => {
  let p = decodeURIComponent(new URL(req.url).pathname);
  if (p.endsWith('/')) p += 'index.html';
  let f = join(ROOT, p);
  if (existsSync(f) && statSync(f).isDirectory()) return new Response(null, { status: 307, headers: { Location: p + '/' } });
  if (!existsSync(f)) return new Response('No encontrado', { status: 404 });
  return new Response(readFileSync(f), { headers: { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' } });
} };
const env = { SG_DB: DB, DEMO: process.env.DEMO ?? '1', ASSETS };
const port = Number(process.argv[2] || 8787);
createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('Ámbar local en http://localhost:' + port + '/'));

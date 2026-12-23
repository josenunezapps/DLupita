import { handle } from '../src/core.js';
const KEY = 'spa-demo-2'; let token = '';
const enc = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
initSqlJs().then(SQL => {
  let db; try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) { db = new SQL.Database(Uint8Array.from(atob(v.d), c => c.charCodeAt(0))); token = v.t; } } catch {}
  db ||= new SQL.Database(); db.exec(window.__SCHEMA);
  const go = (s, a) => { const st = db.prepare(s); try { st.bind(a); const o = []; while (st.step()) o.push(st.getAsObject()); return o; } finally { st.free(); } };
  class S { constructor(s, a = []) { this.s = s; this.a = a; } bind(...a) { return new S(this.s, a); } async first() { return go(this.s, this.a)[0] ?? null; } async all() { return { results: go(this.s, this.a) }; } async run() { go(this.s, this.a); return {}; } }
  const DB = { prepare: s => new S(s), async batch(l) { db.exec('BEGIN'); try { l.forEach(x => go(x.s, x.a)); db.exec('COMMIT'); return []; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ d: enc(db.export()), t: token })); } catch {} };
  window.__LOCAL = async (method, path, body) => { const u = new URL('http://x' + path), r = await handle({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: JSON.parse(JSON.stringify(body)), token, ip: 'local' }, { DB, DEMO: '1' }); if (r.session) token = r.session.token; if (method !== 'GET') save(); return JSON.parse(JSON.stringify(r)); };
  window.__start();
});

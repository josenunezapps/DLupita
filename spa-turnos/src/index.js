import { handle } from './core.js';
const COOKIE = '__Host-spa';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff' };
    let body = {};
    if (request.method !== 'GET') {
      if (!(request.headers.get('content-type') || '').startsWith('application/json')) return new Response('{"error":"Pedido inválido."}', { status: 415, headers: head });
      const raw = await request.text(); if (raw.length > 20000) return new Response('{"error":"Pedido muy grande."}', { status: 413, headers: head });
      try { body = JSON.parse(raw || '{}') || {}; } catch { return new Response('{"error":"Pedido inválido."}', { status: 400, headers: head }); }
    }
    const token = (request.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
    const r = await handle({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, token, ip: request.headers.get('cf-connecting-ip') || '-' }, env);
    if (r.session) head['Set-Cookie'] = `${COOKIE}=${r.session.token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${r.session.maxAge}`;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: head });
  }
};

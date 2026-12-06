// Zodíaco Peludo — Worker: sirve la app (carpeta public/) y la API de pagos con Mercado Pago.
//
// Variables y secretos:
//   PRECIO            (var)     precio de la carta completa en ARS, ej. "2500"
//   MP_ACCESS_TOKEN   (secreto) Access Token de producción de Mercado Pago
//   MP_WEBHOOK_SECRET (secreto, opcional) "Clave secreta" de Webhooks para validar la firma
//
// Rutas:
//   POST /api/checkout       { petId, name }  -> { orden, url }
//   GET  /api/orden/:id      -> { estado: pendiente|pagado|rechazado, petId }
//   POST /api/webhook        aviso de Mercado Pago

const MP = 'https://api.mercadopago.com';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (url.pathname === '/api/checkout' && req.method === 'POST') return await checkout(req, env, url);
      if (url.pathname.startsWith('/api/orden/') && req.method === 'GET') return await orden(env, decodeURIComponent(url.pathname.slice(11)));
      if (url.pathname === '/api/webhook') return await webhook(req, env, url);
      return json({ error: 'no encontrado' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'error interno' }, 500);
    }
  },
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function mp(env, path, init = {}) {
  const r = await fetch(MP + path, {
    ...init,
    headers: { authorization: 'Bearer ' + env.MP_ACCESS_TOKEN, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Mercado Pago ' + r.status + ': ' + JSON.stringify(body).slice(0, 300));
  return body;
}

async function checkout(req, env, url) {
  if (!env.MP_ACCESS_TOKEN) return json({ error: 'Falta configurar MP_ACCESS_TOKEN' }, 500);
  const body = await req.json().catch(() => ({}));
  const petId = String(body.petId || '').slice(0, 40);
  const name = String(body.name || '').trim().slice(0, 24) || 'tu mascota';
  if (!/^[a-z0-9_-]{3,40}$/i.test(petId)) return json({ error: 'mascota inválida' }, 400);

  const precio = Number(env.PRECIO || 2500);
  const id = crypto.randomUUID();
  const base = url.origin;

  const pref = await mp(env, '/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify({
      items: [{ id: 'carta_completa', title: 'Carta astral completa de ' + name, quantity: 1, unit_price: precio, currency_id: 'ARS' }],
      external_reference: id,
      back_urls: { success: base + '/?orden=' + id, pending: base + '/?orden=' + id, failure: base + '/?orden=' + id },
      auto_return: 'approved',
      notification_url: base + '/api/webhook',
      statement_descriptor: 'ZODIACO PELUDO',
    }),
  });

  await env.DB.prepare('INSERT INTO ordenes (id, pet_id, pet_name, monto, estado, creado) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, petId, name, precio, 'pendiente', Date.now()).run();

  return json({ orden: id, url: pref.init_point });
}

async function orden(env, id) {
  const row = await env.DB.prepare('SELECT id, pet_id, estado FROM ordenes WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'orden inexistente' }, 404);
  let estado = row.estado;
  // Si el webhook todavía no llegó, lo consultamos directo a Mercado Pago.
  if (estado === 'pendiente' && env.MP_ACCESS_TOKEN) {
    const r = await mp(env, '/v1/payments/search?sort=date_created&criteria=desc&external_reference=' + encodeURIComponent(id));
    estado = await aplicarPagos(env, id, r.results || []);
  }
  return json({ estado, petId: row.pet_id });
}

async function aplicarPagos(env, id, pagos) {
  const ok = pagos.find(p => p.status === 'approved');
  if (ok) {
    await env.DB.prepare("UPDATE ordenes SET estado = 'pagado', pago_id = ?, pagado = ? WHERE id = ? AND estado != 'pagado'")
      .bind(String(ok.id), Date.now(), id).run();
    return 'pagado';
  }
  const malo = pagos.length && pagos.every(p => ['rejected', 'cancelled', 'refunded', 'charged_back'].includes(p.status));
  if (malo) {
    await env.DB.prepare("UPDATE ordenes SET estado = 'rechazado' WHERE id = ? AND estado = 'pendiente'").bind(id).run();
    return 'rechazado';
  }
  return 'pendiente';
}

async function webhook(req, env, url) {
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const tipo = body.type || body.topic || url.searchParams.get('type') || url.searchParams.get('topic');
  const pagoId = (body.data && body.data.id) || url.searchParams.get('data.id') || url.searchParams.get('id');
  if (tipo !== 'payment' || !pagoId) return new Response('ok');

  if (env.MP_WEBHOOK_SECRET && !(await firmaValida(req, env.MP_WEBHOOK_SECRET, String(pagoId)))) {
    return new Response('firma inválida', { status: 401 });
  }

  // Nunca confiamos en el aviso: pedimos el pago a Mercado Pago.
  const pago = await mp(env, '/v1/payments/' + encodeURIComponent(pagoId));
  if (pago.external_reference) await aplicarPagos(env, pago.external_reference, [pago]);
  return new Response('ok');
}

async function firmaValida(req, secret, dataId) {
  const sig = req.headers.get('x-signature') || '';
  const reqId = req.headers.get('x-request-id') || '';
  const parts = Object.fromEntries(sig.split(',').map(p => p.trim().split('=')));
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${reqId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(manifest));
  const hex = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
  return hex === parts.v1;
}

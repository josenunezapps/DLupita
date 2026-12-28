// Cobro online con Mercado Pago (plan Pro): el cliente paga en el momento y el pedido queda "Cobrado" solo.
// El token de acceso de cada comercio se guarda en la tabla kv y nunca sale al público ni vuelve al panel.
import { onOrderStatus } from './club.js';
import { pushAll } from './push.js';

const API = 'https://api.mercadopago.com';
export const getToken = async db => (await db.prepare("SELECT v FROM kv WHERE k = 'mp_token'").first())?.v || '';
export const setToken = (db, t) => t
  ? db.prepare("INSERT INTO kv (k, v) VALUES ('mp_token', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(t).run()
  : db.prepare("DELETE FROM kv WHERE k = 'mp_token'").run();
export const validToken = t => /^(APP_USR|TEST)-[A-Za-z0-9_-]{20,300}$/.test(t);

async function hookSecret(db) {
  const r = await db.prepare("SELECT v FROM kv WHERE k = 'mp_hook'").first();
  if (r) return r.v;
  const v = [...crypto.getRandomValues(new Uint8Array(18))].map(b => (b % 36).toString(36)).join('');
  await db.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('mp_hook', ?)").bind(v).run();
  return (await db.prepare("SELECT v FROM kv WHERE k = 'mp_hook'").first()).v;
}

/** Crea el link de pago del pedido. Devuelve la URL a la que se manda al cliente. */
export async function createPayment(db, { origin, order, items, delivery, track }) {
  const token = await getToken(db);
  const lines = items.filter(i => i.price > 0).map(i => ({ title: `${i.name} (${i.variant})`.slice(0, 250), quantity: i.qty, unit_price: i.price, currency_id: 'ARS' }));
  if (delivery > 0) lines.push({ title: 'Envío', quantity: 1, unit_price: delivery, currency_id: 'ARS' });
  const back = `${origin}/?pedido=${track}`;
  const r = await fetch(`${API}/checkout/preferences`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: lines, external_reference: String(order), notification_url: `${origin}/api/mp/webhook?t=${await hookSecret(db)}`, back_urls: { success: back, pending: back, failure: back }, auto_return: 'approved' }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.init_point) throw new Error('mp preference ' + r.status);
  return j.init_point;
}

/** Aviso de Mercado Pago: confirma el pago con su API (no confía en lo que llega) y marca el pedido como cobrado. */
export async function handleWebhook(db, url, payload) {
  if (url.searchParams.get('t') !== await hookSecret(db)) return { ok: false, status: 401 };
  const type = payload?.type || url.searchParams.get('type') || url.searchParams.get('topic');
  const id = String(payload?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '');
  if (type !== 'payment' || !/^\d{1,20}$/.test(id)) return { ok: true, ignored: true };
  const r = await fetch(`${API}/v1/payments/${id}`, { headers: { Authorization: 'Bearer ' + await getToken(db) } });
  if (!r.ok) return { ok: false, status: 502 };
  const p = await r.json();
  const o = p.status === 'approved' && /^\d{1,12}$/.test(String(p.external_reference)) ? await db.prepare('SELECT id, status, total, paid_at, club_cid, reward, name FROM orders WHERE id = ?').bind(Number(p.external_reference)).first() : null;
  if (!o || o.paid_at || Math.round(Number(p.transaction_amount)) < o.total) return { ok: true, ignored: true };
  const at = Date.now();
  await db.prepare('UPDATE orders SET paid_at = ?, mp_id = ? WHERE id = ?').bind(at, id, o.id).run();
  const st = JSON.parse((await db.prepare('SELECT data FROM settings WHERE id = 1').first())?.data || '{}');
  await onOrderStatus(db, st, { ...o, paid_at: at }, o.status);
  await pushAll(db, { title: `💳 Pedido #${o.id} pagado`, body: `${o.name} pagó $${o.total.toLocaleString('es-AR')} con Mercado Pago`, url: '/panel/#admin', tag: 'pedido-' + o.id });
  return { ok: true, paid: o.id };
}

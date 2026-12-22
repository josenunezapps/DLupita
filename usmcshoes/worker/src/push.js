// Notificaciones push (Web Push estándar: VAPID + cifrado aes128gcm, RFC 8030/8291/8292) sin dependencias.
// Las claves VAPID se generan solas la primera vez y quedan en la tabla usmc_kv de D1.
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - String(s).length % 4) % 4)), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const SUBJECT = 'https://zenix.com.ar/usmcshoes/';

let vapidCache = null;
async function vapid(env) {
  if (vapidCache) return vapidCache;
  let row = await env.DB.prepare("SELECT v FROM usmc_kv WHERE k = 'vapid'").first();
  if (!row) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    const v = JSON.stringify({ priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) });
    await env.DB.prepare("INSERT OR IGNORE INTO usmc_kv (k, v) VALUES ('vapid', ?)").bind(v).run();
    row = await env.DB.prepare("SELECT v FROM usmc_kv WHERE k = 'vapid'").first();
  }
  const { priv, pub } = JSON.parse(row.v);
  return vapidCache = { pub, key: await crypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) };
}
export async function publicKey(env) { return (await vapid(env)).pub; }

async function authHeader(env, endpoint) {
  const { pub, key } = await vapid(env);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + claims));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${pub}`;
}

async function encrypt(sub, text) {
  const ua = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  if (ua.length !== 65 || authSecret.length !== 16) throw new Error('suscripción inválida');
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256);
  const hkdf = async (ikm, salt, info, bits) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bits);
  const ikm = new Uint8Array(await hkdf(secret, authSecret, cat(enc.encode('WebPush: info\0'), ua, asPub), 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 96);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, data);
}

// Manda un aviso a los dispositivos suscriptos con la sesión del panel vigente (al salir o cambiar la contraseña dejan de recibir). Devuelve cuántos lo recibieron.
export async function notifyAll(env, payload) {
  const { results } = await env.DB.prepare('SELECT p.endpoint, p.p256dh, p.auth FROM usmc_push p JOIN usmc_sessions s ON s.token = p.session WHERE s.expires > ?').bind(Date.now()).all();
  if (!results.length) return 0;
  const text = JSON.stringify(payload);
  const log = [];
  const res = await Promise.allSettled(results.map(async s => {
    const host = new URL(s.endpoint).host;
    try {
      const r = await fetch(s.endpoint, {
        method: 'POST', body: await encrypt(s, text),
        headers: { Authorization: await authHeader(env, s.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
      });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM usmc_push WHERE endpoint = ?').bind(s.endpoint).run();
      const detail = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 160);
      log.push({ host, id: s.endpoint.slice(-8), status: r.status, detail });
      if (!r.ok) throw new Error('push ' + r.status);
    } catch (e) { if (!log.find(x => x.id === s.endpoint.slice(-8))) log.push({ host, id: s.endpoint.slice(-8), status: 0, detail: String(e && e.message || e).slice(0, 160) }); throw e; }
  }));
  try { await env.DB.prepare("INSERT INTO usmc_kv (k, v) VALUES ('lastpush', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify({ at: new Date().toISOString(), tag: payload.tag, log })).run(); } catch (e) {}
  return res.filter(x => x.status === 'fulfilled').length;
}

export async function saveSub(env, sub, session) {
  const ep = String(sub?.endpoint || ''), k = sub?.keys || {};
  let u; try { u = new URL(ep); } catch { u = null; }
  if (!u || u.protocol !== 'https:' || ep.length > 600) return false;
  try { if (unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length !== 16) return false; } catch { return false; }
  await env.DB.prepare('INSERT INTO usmc_push (endpoint, p256dh, auth, created, session) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, session = excluded.session').bind(ep, k.p256dh, k.auth, Date.now(), session).run();
  await env.DB.prepare('DELETE FROM usmc_push WHERE endpoint NOT IN (SELECT endpoint FROM usmc_push ORDER BY created DESC LIMIT 10)').run();
  return true;
}

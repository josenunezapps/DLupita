// Genera el SQL para ponerle contraseña al panel (con OPEN_PANEL apagado).
// Uso:  node tools/set-password.mjs "la-clave-nueva" > /tmp/pass.sql
//       npx wrangler d1 execute bodegon10 --remote --file=/tmp/pass.sql
// Después borrar "OPEN_PANEL" de wrangler.jsonc y publicar.
const pw = process.argv[2] || '';
if (pw.length < 8) { console.error('La contraseña tiene que tener al menos 8 caracteres.'); process.exit(1); }
const b64 = buf => Buffer.from(buf).toString('base64');
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
const hash = b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
console.log(`INSERT INTO auth (id, salt, hash) VALUES (1, '${b64(salt)}', '${hash}') ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash;`);

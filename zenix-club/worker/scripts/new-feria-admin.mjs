// Alta del administrador de Feria Abierta con un enlace de activación de un solo uso (vence en 7 días).
// La contraseña la elige él al abrir el enlace: no pasa por acá.
// Uso: node scripts/new-feria-admin.mjs <correo>
// Imprime el SQL (npx wrangler d1 execute zenix-club --remote --command "<SQL>") y el enlace.
import { randomBytes, createHash } from 'node:crypto';
const email = (process.argv[2] || '').toLowerCase();
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) { console.error('Uso: node scripts/new-feria-admin.mjs <correo>'); process.exit(1); }
const token = randomBytes(16).toString('hex'), hash = createHash('sha256').update(token).digest('hex');
console.log(`INSERT INTO feria_users(login,role) VALUES('${email}','admin'); INSERT INTO feria_invites(token,user_id,expires) SELECT '${hash}',id,${Date.now() + 7 * 86400000} FROM feria_users WHERE login='${email}';`);
console.log(`\nhttps://club.zenix.com.ar/feria/#activar-${token}`);

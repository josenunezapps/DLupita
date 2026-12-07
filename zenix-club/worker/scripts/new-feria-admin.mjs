// Alta del administrador de Feria Abierta.
// Uso: node scripts/new-feria-admin.mjs <correo> "<contraseña de al menos 10 caracteres>"
// Imprime el SQL; correlo con:
//   npx wrangler d1 execute zenix-club --remote --command "<SQL>"
import { webcrypto as crypto } from 'node:crypto';
globalThis.crypto ??= crypto;
const { hashPassword } = await import('../src/feria.js');
const [email, password] = process.argv.slice(2);
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email || '') || (password || '').length < 10) {
  console.error('Uso: node scripts/new-feria-admin.mjs <correo> "<contraseña de 10+ caracteres>"'); process.exit(1);
}
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
console.log(`INSERT INTO feria_users (email,password,role) VALUES (${q(email.toLowerCase())},${q(await hashPassword(password))},'admin');`);

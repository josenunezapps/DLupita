// Primera cuenta de administradora para un spa real (DEMO = "0"):
//   node tools/crear-admin.mjs correo@spa.com "Nombre"   → muestra la contraseña temporal y el SQL para correr en D1
import { hashPass, tempPass, uid } from '../src/core.js';
const [m, n = 'Administradora'] = process.argv.slice(2); if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(m || '')) { console.error('Falta el correo.'); process.exit(1); }
const p = tempPass(); console.log(`Contraseña temporal: ${p}\n\nINSERT INTO spa_users(id,email,name,role,pass,must_change) VALUES('${uid()}','${m.toLowerCase()}','${n.replace(/'/g, "''")}','admin','${await hashPass(p)}',1);`);

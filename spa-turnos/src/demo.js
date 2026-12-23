// Datos de ejemplo. Solo corre con DEMO = "1".
import { now, addDays, createBooking } from './core.js';
const PROS = [['lucia', 'Lucía', 'Masajes y piedras calientes', '#4A2F6B', 'desc piedras pareja ritual', 600, 1080, [1, 2, 3, 4, 5]],
  ['carla', 'Carla', 'Masajes y drenaje linfático', '#0F6B66', 'desc drenaje pareja relax', 660, 1200, [1, 2, 3, 4, 5, 6]],
  ['romina', 'Romina', 'Faciales y corporales', '#B4472A', 'facial peeling ritual relax', 600, 1080, [2, 3, 4, 5, 6]],
  ['sofia', 'Sofía', 'Masaje relajante y descontracturante', '#2E5E9E', 'relax desc pareja', 780, 1260, [1, 2, 3, 4, 5, 6]]];
const ROOMS = [['b1', 'Box 1', 'Camilla térmica', 'relax desc drenaje piedras'], ['b2', 'Box 2', 'Camilla estándar', 'relax desc drenaje'],
  ['b3', 'Box 3', 'Aparatología facial', 'facial peeling'], ['b4', 'Box doble', 'Dos camillas e hidromasaje', 'pareja ritual piedras relax']];
const SERVICES = [
  ['ritual', 'Ritual Fin del Mundo', 'Experiencias', 'Exfoliación, hidromasaje y masaje relajante.', 90, 20, 98000, 1, 'Promo de verano'],
  ['pareja', 'Masaje en pareja', 'Experiencias', 'Dos camillas y dos terapeutas, al mismo tiempo.', 60, 15, 145000, 2, ''],
  ['relax', 'Masaje relajante', 'Masajes', 'Cuerpo completo, presión suave.', 60, 15, 70000, 1, ''],
  ['desc', 'Masaje descontracturante', 'Masajes', 'Espalda, cuello y hombros, presión firme.', 50, 10, 75000, 1, ''],
  ['piedras', 'Piedras calientes', 'Masajes', 'Calor profundo con piedras volcánicas.', 75, 15, 85000, 1, ''],
  ['drenaje', 'Drenaje linfático', 'Corporales', 'Maniobras suaves y lentas.', 45, 15, 68000, 1, ''],
  ['facial', 'Limpieza facial profunda', 'Faciales', 'Extracción, máscara e hidratación.', 60, 15, 60000, 1, ''],
  ['peeling', 'Peeling e hidratación', 'Faciales', 'Renovación de la piel del rostro.', 40, 10, 55000, 1, '']];
const GENTE = ['Mariana P.', 'Julieta R.', 'Andrés M.', 'Paula G.', 'Carolina S.', 'Diego T.', 'Valeria L.', 'Noelia B.', 'Martín C.', 'Florencia A.'];
const PLAN = [['desc', 'lucia', 600], ['facial', 'romina', 630], ['drenaje', 'carla', 690], ['pareja', '', 840], ['ritual', 'romina', 960], ['relax', 'sofia', 960], ['desc', 'carla', 1080], ['relax', 'sofia', 1110]];

export async function ensureDemo(env) {
  const t = now().date, last = await env.DB.prepare("SELECT value FROM kv WHERE key='seed'").first();
  if (last?.value >= t) return;
  const q = (s, ...a) => env.DB.prepare(s).bind(...a), st = [];
  if (!last) {
    st.push(...Object.entries({ name: 'Tu Spa', address: 'Ushuaia, Tierra del Fuego', phone: '', closed: JSON.stringify(['2026-12-25', '2027-01-01']) }).map(([k, v]) => q('INSERT OR IGNORE INTO kv VALUES(?,?)', k, v)));
    // '-' no es una contraseña válida: en la demo se entra con los botones de prueba
    st.push(q("INSERT OR IGNORE INTO users(id,email,name,role,pass) VALUES('u-admin','admin@ejemplo.com','Administradora','admin','-')"));
    PROS.forEach(([id, n, tt, c, sv, s, e, ds], i) => { st.push(q('INSERT OR IGNORE INTO pros VALUES(?,?,?,?,1,?)', id, n, tt, c, i + 1), q("INSERT OR IGNORE INTO users(id,email,name,role,pro_id,pass) VALUES(?,?,?,'pro',?,'-')", 'u-' + id, id + '@ejemplo.com', n, id));
      sv.split(' ').forEach(x => st.push(q('INSERT OR IGNORE INTO pro_services VALUES(?,?)', id, x))); ds.forEach(d => st.push(q('INSERT OR IGNORE INTO hours VALUES(?,?,?,?)', id, d, s, e))); });
    ROOMS.forEach(([id, n, note, sv], i) => { st.push(q('INSERT OR IGNORE INTO rooms VALUES(?,?,?,1,?)', id, n, note, i + 1)); sv.split(' ').forEach(x => st.push(q('INSERT OR IGNORE INTO room_services VALUES(?,?)', id, x))); });
    SERVICES.forEach((s, i) => st.push(q('INSERT OR IGNORE INTO services VALUES(?,?,?,?,?,?,?,?,?,1,?)', ...s, i + 1)));
  }
  st.push(q("INSERT INTO kv VALUES('seed',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", t));
  await env.DB.batch(st);
  // turnos de ejemplo para los próximos 6 días que todavía no los tengan
  for (let i = 0; i < 6; i++) {
    const d = addDays(t, i); if (await q("SELECT 1 x FROM bookings WHERE date=? AND origin='demo'", d).first()) continue;
    for (let k = 0; k < PLAN.length; k++) {
      if ((k + i * 3) % 4 === 3 && i) continue;
      const [sv, pro, s] = PLAN[k], svc = await q('SELECT * FROM services WHERE id=? AND active=1', sv).first(); if (!svc) continue;
      try { await createBooking(env, svc, { date: d, s, pro, name: GENTE[(k + i * 2) % GENTE.length], phone: '2901 00' + String(1000 + k * 37 + i), origin: 'demo' }); } catch (e) { if (!e.status) throw e; }
    }
  }
}
export async function resetDemo(env) {
  await env.DB.batch(['locks', 'bookings', 'blocks', 'hours', 'room_services', 'pro_services', 'services', 'rooms', 'sessions', 'users', 'pros', 'rate', 'kv'].map(t => env.DB.prepare('DELETE FROM ' + t)));
  await ensureDemo(env);
}

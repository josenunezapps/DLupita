// Datos de ejemplo. Solo corre con DEMO = "1".
import { now, addDays, seedBookings } from './core.js';
const PROS = [['lucia', 'Lucía', 'Masajes y piedras calientes', '#0B5C63', 'masaje pulido piedras pareja', 600, 1080, [1, 2, 3, 4, 5]],
  ['carla', 'Carla', 'Maderoterapia y drenaje', '#A34A1C', 'masaje madero pulido pareja', 660, 1200, [1, 2, 3, 4, 5, 6]],
  ['romina', 'Romina', 'Faciales y head spa', '#8C3552', 'facial hydra head', 600, 1080, [2, 3, 4, 5, 6]],
  ['sofia', 'Sofía', 'Tailandés y acupuntura', '#5B4A9C', 'masaje thai acu pareja', 780, 1260, [1, 2, 3, 4, 5, 6]]];
const ROOMS = [['b1', 'Box 1', 'Una camilla', 'masaje pulido piedras madero acu'], ['b2', 'Box 2', 'Una camilla', 'masaje pulido madero acu'],
  ['b3', 'Box facial', 'Equipo de hydra facial', 'facial hydra head'], ['b4', 'Box doble', 'Dos camillas', 'pareja masaje'], ['b5', 'Tatami', 'Masaje tailandés', 'thai'],
  ['b6', 'Sauna', 'Sauna seco', 'sauna'], ['b7', 'Jacuzzi', 'Terraza', 'hidro']];
// Los precios y promos son los publicados por el spa en diciembre de 2026. Precio 0 = "A consultar". Las duraciones que no publica son de ejemplo.
const SERVICES = [
  ['hidro', 'Hidrocircuito para dos', 'Circuito', 'Agua tibia y burbujas en la terraza, frente al canal.', 120, 30, 200000, 0, 'Promo de diciembre', 245000, 'hidro', 2],
  ['masaje', 'Masaje de 50 minutos', 'Masajes', 'Manos expertas y un rato para soltar el día.', 50, 10, 65000, 1, 'Promo de diciembre', 80000, 'masaje'],
  ['pulido', 'Masaje con pulido corporal', 'Masajes', 'Exfolia la piel y relaja en el mismo turno.', 50, 15, 100000, 1, 'Promo de diciembre y enero', 125000, 'pulido', 1, 'sauna', 10000],
  ['pareja', 'Masaje para dos', 'Masajes', 'Dos camillas, dos terapeutas y el mismo momento.', 50, 15, 0, 2, '', 0, 'dos', 2],
  ['piedras', 'Piedras calientes', 'Masajes', 'Calor que afloja, de a poco.', 60, 15, 0, 1, '', 0, 'piedras'],
  ['thai', 'Masaje tailandés', 'Masajes', 'Sobre tatami, con estiramientos lentos.', 60, 10, 0, 1, '', 0, 'tatami'],
  ['acu', 'Masaje con acupuntura', 'Masajes', 'Las dos técnicas en una sesión.', 60, 15, 0, 1, '', 0, 'acu'],
  ['madero', 'Maderoterapia con drenaje manual', 'Corporales', 'Rodillos de madera y maniobras manuales.', 60, 15, 0, 1, '', 0, 'madero'],
  ['facial', 'Limpieza facial', 'Faciales', 'Limpieza, máscara y la cara nueva.', 60, 15, 0, 1, '', 0, 'facial'],
  ['hydra', 'Hydra facial', 'Faciales', 'Limpia e hidrata con agua, sin apuro.', 50, 15, 0, 1, '', 0, 'hydra'],
  ['head', 'Head spa', 'Faciales', 'Agua que cae y masaje en la cabeza.', 50, 10, 0, 1, '', 0, 'head'],
  ['sauna', 'Sauna seco', 'Circuito', 'Calor seco, madera y silencio.', 30, 15, 0, 0, '', 0, 'sauna']];
const GENTE = ['Mariana P.', 'Julieta R.', 'Andrés M.', 'Paula G.', 'Carolina S.', 'Diego T.', 'Valeria L.', 'Noelia B.', 'Martín C.', 'Florencia A.'];
const PLAN = [['masaje', 'lucia', 600], ['facial', 'romina', 630], ['madero', 'carla', 690], ['sauna', '', 720], ['pareja', '', 840], ['hidro', '', 900], ['hydra', 'romina', 960], ['thai', 'sofia', 960], ['pulido', 'carla', 1080], ['acu', 'sofia', 1110]];

// Todo en pocas consultas: el plan gratis de Cloudflare limita cuántas se hacen por pedido.
const VERSION = 'v4 ';
export async function ensureDemo(env) {
  const t = now().date, last = await env.DB.prepare("SELECT value FROM spa_kv WHERE key='seed'").first();
  if (last?.value >= VERSION + t) return;
  if (last && !last.value.startsWith(VERSION)) return resetDemo(env); // cambiaron los ejemplos: se cargan de nuevo
  const bulk = (table, cols, rows) => env.DB.prepare(`INSERT OR IGNORE INTO spa_${table}(${cols}) SELECT ${cols.split(',').map((_, i) => `json_extract(value,'$[${i}]')`).join(',')} FROM json_each(?)`).bind(JSON.stringify(rows));
  if (!last) await env.DB.batch([
    bulk('kv', 'key,value', Object.entries({ name: 'OM Spa', address: 'Nordelta, Tigre', phone: '', closed: JSON.stringify(['2026-12-25', '2027-01-01']) })),
    // '-' no es una contraseña válida: en la demo se entra con los botones de prueba
    bulk('users', 'id,email,name,role,pro_id,pass', [['u-admin', 'admin@ejemplo.com', 'Administradora', 'admin', null, '-'], ...PROS.map(p => ['u-' + p[0], p[0] + '@ejemplo.com', p[1], 'pro', p[0], '-'])]),
    bulk('pros', 'id,name,title,color,ord', PROS.map((p, i) => [...p.slice(0, 4), i + 1])),
    bulk('pro_services', 'pro_id,service_id', PROS.flatMap(p => p[4].split(' ').map(x => [p[0], x]))),
    bulk('hours', 'pro_id,dow,s,e', PROS.flatMap(p => p[7].map(x => [p[0], x, p[5], p[6]]))),
    bulk('rooms', 'id,name,note,ord', ROOMS.map((r, i) => [...r.slice(0, 3), i + 1])),
    bulk('room_services', 'room_id,service_id', ROOMS.flatMap(r => r[3].split(' ').map(x => [r[0], x]))),
    bulk('services', 'id,name,category,descr,duration,buffer,price,staff,promo,was,img,people,extra,extra_price,ord', SERVICES.map((s, i) => [...s.slice(0, 11), s[11] || 1, s[12] || '', s[13] || 0, i + 1]))]);
  await seedBookings(env, Array.from({ length: 6 }, (_, i) => addDays(t, i)), PLAN, GENTE,
    env.DB.prepare("INSERT INTO spa_kv VALUES('seed',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(VERSION + t));
}
export async function resetDemo(env) {
  await env.DB.batch(['locks', 'bookings', 'blocks', 'hours', 'room_services', 'pro_services', 'services', 'rooms', 'sessions', 'users', 'pros', 'rate', 'kv'].map(t => env.DB.prepare('DELETE FROM spa_' + t)));
  await ensureDemo(env);
}

// Prueba de la API contra un Worker en marcha: BASE=http://localhost:8790 node test/api.test.mjs
import assert from 'node:assert/strict';
const BASE = process.env.BASE || 'http://localhost:8790';
let tk = '';
const call = async (method, path, body, auth = true) => {
  const r = await fetch(BASE + '/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...(auth && tk ? { Authorization: 'Bearer ' + tk } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const order = { name: 'Ana Test', phone: '2901555111', mode: 'Retiro', pay: 'Efectivo', items: [{ id: 'doble', n: 2, extras: ['Panceta'] }] };
let r = await call('GET', 'catalog'); assert.equal(r.status, 200); assert.ok(r.data.products.length >= 1);
// sin sesión no entra al panel
assert.equal((await call('GET', 'admin/data', undefined, false)).status, 401);
assert.equal((await call('POST', 'login', { pin: '9999' })).status, 401);
r = await call('POST', 'login', { pin: '1234' }); assert.equal(r.status, 200); tk = r.data.token;
await call('POST', 'admin/reset', {});
await call('PUT', 'admin/settings', { settings: { open: true, auto: false, minOrder: 0 } });
// el precio lo manda el cliente pero lo recalcula el servidor
r = await call('POST', 'order', { ...order, items: [{ id: 'doble', n: 2, extras: ['Panceta'], unit: 1, price: 1 }], total: 1 }, false);
assert.equal(r.status, 201); assert.equal(r.data.order.total, 26800); const id = r.data.order.id;
r = await call('POST', 'order', { ...order, name: 'A' }, false); assert.equal(r.status, 422); assert.equal(r.data.field, 'name');
r = await call('POST', 'order', { ...order, items: [{ id: 'no', n: 1 }] }, false); assert.equal(r.status, 422);
r = await call('POST', 'order', { ...order, mode: 'Envío', address: 'Calle 123', zone: 'Centro' }, false); assert.equal(r.data.order.delivery, 2500);
// cupón de primer pedido: ya tiene pedidos, no sirve
r = await call('POST', 'order', { ...order, coupon: 'bienvenida' }, false); assert.equal(r.status, 422);
r = await call('POST', 'order', { ...order, phone: '2901777222', coupon: 'bienvenida' }, false); assert.equal(r.status, 201); assert.equal(r.data.order.discount, 2680);
// simulación (sin datos personales todavía): cupón y zona se calculan igual que en el pedido real
r = await call('POST', 'quote', { items: [{ id: 'doble', n: 1 }], coupon: 'LOCOS10', mode: 'Envío', zone: 'Centro' }, false); assert.equal(r.status, 200); assert.equal(r.data.quote.discount, 1190); assert.equal(r.data.quote.total, 11900 - 1190 + 2500);
r = await call('POST', 'quote', { items: [{ id: 'doble', n: 1 }], coupon: 'NOPE' }, false); assert.equal(r.status, 422);
// panel
r = await call('GET', 'admin/data'); assert.ok(r.data.orders.length >= 3); assert.equal(r.data.defaultPin, true);
r = await call('PUT', `admin/order/${id}`, { status: 'preparando' }); assert.equal(r.status, 200);
assert.equal((await call('PUT', `admin/order/${id}`, { status: 'cualquiera' })).status, 400);
// club: 8 entregados → premio
for (let k = 0; k < 8; k++) { const o = (await call('POST', 'order', { ...order, phone: '2901888333', items: [{ id: 'papas', n: 1 }] }, false)).data.order; await call('PUT', `admin/order/${o.id}`, { status: 'entregado' }); }
r = await call('GET', 'club?phone=2901888333', undefined, false); assert.equal(r.data.club.stamps, 8); assert.equal(r.data.club.ready, true);
r = await call('POST', 'order', { ...order, phone: '2901888333', useReward: true }, false); assert.equal(r.status, 201); assert.equal(r.data.order.discount, 4000); assert.equal(r.data.order.reward, 1);
r = await call('GET', 'club?phone=2901888333', undefined, false); assert.equal(r.data.club.stamps, 0);
await call('PUT', `admin/order/${r.data.order?.id || 0}`, { status: 'cancelado' });
// carta: alta con foto, reordenar, borrar
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
r = await call('PUT', 'admin/product', { product: { name: 'Lomo', price: 12000, category: 'Lomos', img: png, extras: [{ name: 'Huevo', price: 900 }] } }); assert.equal(r.status, 200); assert.match(r.data.product.img, /^\/api\/img\//);
const img = await fetch(BASE + r.data.product.img); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
assert.equal((await call('PUT', 'admin/product', { product: { name: 'X', price: 1, img: 'javascript:alert(1)' } })).status, 400);
r = await call('DELETE', 'admin/product/' + (await call('GET', 'admin/data')).data.products.find(p => p.name === 'Lomo').id); assert.equal(r.status, 200);
// cupones y horario (el reset también limpia el límite de pedidos por IP)
await call('POST', 'admin/reset', {});
assert.equal((await call('PUT', 'admin/coupon', { coupon: { code: 'ab' } })).status, 400);
assert.equal((await call('PUT', 'admin/coupon', { coupon: { code: 'verano', type: 'fixed', value: 1000 } })).status, 200);
await call('PUT', 'admin/settings', { settings: { open: false } });
r = await call('POST', 'order', order, false); assert.equal(r.status, 422); assert.match(r.data.error, /cerrado/);
await call('PUT', 'admin/settings', { settings: { open: true } });
// demo
r = await call('POST', 'admin/seed', {}); assert.ok(r.data.added >= 15);
// clave
assert.equal((await call('POST', 'admin/pin', { current: '1234', next: 'abc' })).status, 400);
assert.equal((await call('POST', 'visit', { page: 'tienda' }, false)).status, 200);
r = await call('GET', 'admin/data'); assert.ok(r.data.visits.length >= 1);
await call('POST', 'admin/reset', {});
assert.equal((await call('POST', 'logout', {})).status, 200); assert.equal((await call('GET', 'admin/data')).status, 401);
console.log('api OK');

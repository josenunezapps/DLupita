import assert from 'node:assert/strict';
import * as L from '../../lc-logic.js';
const products = L.cleanProducts(L.DEFAULT_PRODUCTS), settings = L.cleanSettings({}), TS = Date.UTC(2026, 11, 21, 1, 0); // domingo 20 dic 22:00 hora AR
const base = { name: 'Ana', phone: '2901123456', mode: 'Retiro', pay: 'Efectivo', items: [{ id: 'doble', n: 2, extras: ['Panceta'] }] };
const q = (i, c = {}) => L.quote({ ...base, ...i }, { products, settings, ts: TS, ...c });
// precio: lo calcula el servidor, no el cliente
let o = q({ items: [{ id: 'doble', n: 2, extras: ['Panceta'], unit: 1 }] });
assert.equal(o.subtotal, (11900 + 1500) * 2); assert.equal(o.total, o.subtotal);
assert.throws(() => q({ items: [{ id: 'nada', n: 1 }] }), /ya no está disponible/);
assert.throws(() => q({ items: [{ id: 'doble', n: 1, extras: ['Trufa'] }] }), /extra/);
assert.throws(() => q({ name: 'A' }), e => e.field === 'name');
assert.throws(() => q({ phone: '12' }), e => e.field === 'phone');
// envío con zonas
assert.throws(() => q({ mode: 'Envío', address: 'Calle 123' }), e => e.field === 'zone');
o = q({ mode: 'Envío', address: 'Calle 123', zone: 'Barrios cercanos' }); assert.equal(o.delivery, 3500);
assert.throws(() => q({ mode: 'Envío', address: 'x', zone: 'Centro' }), e => e.field === 'address');
// mínimo
const s2 = L.cleanSettings({ minOrder: 50000 }); assert.throws(() => L.quote(base, { products, settings: s2, ts: TS }), /mínimo/);
// cupones
const coupons = [L.cleanCoupon({ code: 'bienvenida', type: 'percent', value: 10, firstOrderOnly: true }), L.cleanCoupon({ code: 'FIJO', type: 'fixed', value: 99999999 }), L.cleanCoupon({ code: 'UNO', type: 'percent', value: 50, maxUses: 1 })];
o = q({ coupon: 'bienvenida' }, { coupons }); assert.equal(o.discount, Math.round(o.subtotal * .1)); assert.equal(o.coupon, 'BIENVENIDA');
assert.equal(q({ coupon: 'FIJO' }, { coupons }).total, 0); // nunca queda negativo
assert.throws(() => q({ coupon: 'NOEXISTE' }, { coupons }), e => e.field === 'coupon');
const prev = [{ id: 1001, phone: '2901123456', status: 'entregado', total: 1, coupon: 'UNO', reward: 0 }];
assert.throws(() => q({ coupon: 'BIENVENIDA' }, { coupons, orders: prev }), /primer pedido/);
assert.throws(() => q({ coupon: 'UNO' }, { coupons, orders: prev }), /agotó/);
assert.throws(() => q({ coupon: 'FIJO', useReward: true }, { coupons }), /no los dos/);
// club: 8 sellos → premio, se descuenta del saldo
const ds = n => Array.from({ length: n }, (_, k) => ({ id: 2000 + k, phone: '+54 9 2901 123456', status: 'entregado', reward: 0 }));
assert.equal(L.clubState(ds(7), '2901123456', settings.club).ready, false);
assert.equal(L.clubState(ds(8), '2901123456', settings.club).ready, true);
assert.throws(() => q({ useReward: true }, { orders: ds(3) }), /sellos/);
o = q({ useReward: true }, { orders: ds(8) }); assert.equal(o.reward, 1); assert.equal(o.discount, 4000);
assert.equal(L.clubState([...ds(8), { id: 3, phone: '2901123456', status: 'pendiente', reward: 1 }], '2901123456', settings.club).stamps, 0);
assert.equal(L.clubState([...ds(8), { id: 3, phone: '2901123456', status: 'cancelado', reward: 1 }], '2901123456', settings.club).stamps, 8); // cancelar devuelve el premio
// horario automático (hora de Argentina)
const auto = L.cleanSettings({ auto: true });
const at = (day, h, m = 0) => Date.UTC(2026, 11, 20 + (day - 0), h + 3, m); // 20 dic 2026 es domingo
assert.equal(L.isOpenNow(auto, at(1, 19, 59)), false); assert.equal(L.isOpenNow(auto, at(1, 20, 0)), true);
assert.equal(L.isOpenNow(auto, at(1, 23, 59)), true); assert.equal(L.isOpenNow(auto, at(2, 0, 0)), false); // lunes cierra 00:00
assert.equal(L.isOpenNow(auto, at(6, 0, 30)), true); // viernes a la noche abre hasta 01:00 → sábado 00:30 abierto
assert.equal(L.isOpenNow(auto, at(6, 1, 0)), false);
assert.equal(L.isOpenNow(L.cleanSettings({ open: false }), TS), false);
assert.throws(() => L.quote(base, { products, settings: auto, ts: at(1, 12) }), /fuera de horario/);
// datos hostiles
assert.equal(L.cleanProduct({ name: '<b>x</b>', price: -5, img: 'javascript:alert(1)' }).img, '');
assert.equal(L.cleanProduct({ name: 'a', price: 100, oldPrice: 50 }).oldPrice, 0);
assert.equal(L.cleanCoupon({ code: 'a' }), null);
assert.ok(L.sampleOrders(products, settings, TS, 1001).length >= 15);
console.log('logic OK');
// simulación: no exige datos personales
const pv = L.quote({ items: [{ id: 'doble', n: 1 }], mode: 'Envío', coupon: 'LOCOS10' }, { products, settings, coupons: [L.cleanCoupon({ code: 'LOCOS10', value: 10 })], ts: TS }, true);
assert.equal(pv.discount, 1190); assert.equal(pv.delivery, 0);
assert.throws(() => L.quote({ items: [{ id: 'doble', n: 1 }], useReward: true }, { products, settings, ts: TS }, true), /teléfono/);
console.log('preview OK');

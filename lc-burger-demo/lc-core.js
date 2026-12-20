/* LC Burger · datos compartidos entre la carta y el panel.
   Dos "motores" con la misma interfaz:
   - remoto: el Worker de Cloudflare (pedidos reales entre dispositivos), cuando existe /api/catalog.
   - local: todo en el navegador (GitHub Pages / sin servidor), con las mismas reglas de lc-logic.js. */
import * as L from './lc-logic.js';

const K = { products: 'lc-burger.products.v3', settings: 'lc-burger.settings.v3', coupons: 'lc-burger.coupons.v3', orders: 'lc-burger.orders.v3', visits: 'lc-burger.visits.v3', pin: 'lc-burger.pin.v3',
  cart: 'lc-burger.cart.v2', cust: 'lc-burger.cust.v1', theme: 'lc.demo.theme.v1', token: 'lc-burger.token', auth: 'lc-burger.auth',
  oldProducts: 'lc-burger.products.v2', oldOrders: 'lc-burger.orders.v2', oldSettings: 'lc-burger.settings.v2' };
const el = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = (k, f) => { try { const v = localStorage.getItem(k); return v == null ? f : (JSON.parse(v) ?? f); } catch { return f; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
/* la sesión del panel queda guardada en el dispositivo: la clave se pide una sola vez (hasta 'Salir' o que venza) */
const sread = k => { try { return localStorage.getItem(k); } catch { return null; } };
const swrite = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const DEFAULT_COUPONS = [{ code: 'BIENVENIDA', type: 'percent', value: 10, firstOrderOnly: true }, { code: 'LOCOS10', type: 'percent', value: 10 }].map(L.cleanCoupon);

const S = { mode: 'local', ready: false, products: [], settings: L.cleanSettings({}), coupons: [], orders: [], visits: [], defaultPin: false };
const err = (message, field = '') => Object.assign(new Error(message), { field });

/* =================== motor local =================== */
const local = {
  products() { const raw = read(K.products, null) ?? read(K.oldProducts, null); return raw ? L.cleanProducts(raw) : L.cleanProducts(L.DEFAULT_PRODUCTS); },
  settings() { return L.cleanSettings(read(K.settings, null) ?? read(K.oldSettings, {})); },
  coupons() { const raw = read(K.coupons, null); return Array.isArray(raw) ? raw.map(L.cleanCoupon).filter(Boolean) : DEFAULT_COUPONS.map(c => ({ ...c })); },
  orders() { const raw = read(K.orders, null) ?? read(K.oldOrders, []); return (Array.isArray(raw) ? raw : []).map(L.cleanOrder).filter(Boolean).map(o => ({ ...o, created: o.created || Date.now() })).sort((a, b) => b.created - a.created || b.id - a.id); },
  pin() { const p = read(K.pin, null) ?? read(K.oldSettings, {})?.pin; return typeof p === 'string' && /^\d{4,8}$/.test(p) ? p : '1234'; },
  nextId: list => list.reduce((a, o) => Math.max(a, o.id), 1000) + 1,
  save(k, v) { if (!write(k, v)) throw err('Este navegador no pudo guardar los datos (¿falta espacio?).'); },
  async load(admin) {
    const vis = read(K.visits, {});
    return { products: this.products(), settings: this.settings(), coupons: this.coupons(), orders: admin ? this.orders() : [], visits: Object.entries(vis).map(([day, n]) => ({ day, n })).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 30), defaultPin: this.pin() === '1234' };
  },
  ctx(ts = Date.now()) { return { products: this.products(), settings: this.settings(), coupons: this.coupons(), orders: this.orders(), ts }; },
  wrap(fn) { try { return fn(); } catch (e) { if (e instanceof L.QuoteError) throw err(e.message, e.field); throw e; } },
  async quote(input) { return this.wrap(() => L.quote(input, this.ctx(), true)); },
  async order(input) {
    return this.wrap(() => {
      const c = this.ctx(), q = L.quote(input, c), t = Date.now(), rec = { id: this.nextId(c.orders), created: t, updated: t, status: 'pendiente', ...q };
      this.save(K.orders, [rec, ...c.orders]); return rec;
    });
  },
  async club(phone) { return L.clubState(this.orders(), phone, this.settings().club); },
  async login(pin) { return String(pin) === this.pin(); },
  async logout() {},
  async setStatus(id, status) {
    const list = this.orders(), o = list.find(x => x.id === id); if (!o) throw err('Pedido no encontrado.');
    if (o.status === 'cancelado' || o.status === 'entregado') throw err('Ese pedido ya está cerrado.');
    o.status = status; o.updated = Date.now(); this.save(K.orders, list);
  },
  async saveProduct(p) {
    const list = this.products(), c = L.cleanProduct(p); if (!c) throw err('Revisá el nombre del producto.');
    const i = list.findIndex(x => x.id === c.id); i >= 0 ? list[i] = c : list.push(c); this.save(K.products, list);
  },
  async deleteProduct(id) { this.save(K.products, this.products().filter(p => p.id !== id)); },
  async reorder(ids) { const by = new Map(this.products().map(p => [p.id, p])); this.save(K.products, ids.map(i => by.get(i)).filter(Boolean)); },
  async saveSettings(s) { this.save(K.settings, L.cleanSettings(s)); },
  async saveCoupon(c) { const x = L.cleanCoupon(c); if (!x) throw err('El código necesita al menos 3 letras o números.'); const list = this.coupons(), i = list.findIndex(y => y.code === x.code); i >= 0 ? list[i] = x : list.push(x); this.save(K.coupons, list.slice(0, 50)); },
  async deleteCoupon(code) { this.save(K.coupons, this.coupons().filter(c => c.code !== code)); },
  async clearOrders() { this.save(K.orders, []); },
  async seed() {
    const list = this.orders(), made = L.sampleOrders(this.products(), this.settings(), Date.now(), this.nextId(list)).map(L.cleanOrder).filter(Boolean);
    if (!made.length) throw err('Primero cargá productos en la carta.'); this.save(K.orders, [...made, ...list]); return made.length;
  },
  async changePin(cur, next) { if (String(cur) !== this.pin()) throw err('La clave actual no es correcta.'); if (!/^\d{4,8}$/.test(String(next))) throw err('La clave nueva debe tener entre 4 y 8 números.'); this.save(K.pin, String(next)); },
  async reset() { Object.values(K).forEach(k => { if (k !== K.theme) try { localStorage.removeItem(k); } catch {} }); },
  async visit() { const d = L.argTime(Date.now()).date, v = read(K.visits, {}); v[d] = (v[d] || 0) + 1; const keys = Object.keys(v).sort().slice(-60); write(K.visits, Object.fromEntries(keys.map(k => [k, v[k]]))); },
};

/* =================== motor remoto (Worker) =================== */
const remote = {
  async call(method, path, body, auth = false) {
    const headers = {}; if (body !== undefined) headers['Content-Type'] = 'application/json';
    const tk = sread(K.token); if (auth && tk) headers.Authorization = 'Bearer ' + tk;
    let r; try { r = await fetch('/api/' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' }); } catch { throw err('Sin conexión. Probá de nuevo en un momento.'); }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && auth) { swrite(K.token, null); api.emit('auth'); }
    if (!r.ok) throw err(data.error || 'Error del servidor. Probá de nuevo.', data.field || '');
    return data;
  },
  async load(admin) {
    if (admin && sread(K.token)) return this.call('GET', 'admin/data', undefined, true);
    const d = await this.call('GET', 'catalog'); return { ...d, coupons: [], orders: [], visits: [] };
  },
  async quote(input) { return (await this.call('POST', 'quote', input)).quote; },
  async order(input) { return (await this.call('POST', 'order', input)).order; },
  async club(phone) { return (await this.call('GET', 'club?phone=' + encodeURIComponent(phone))).club; },
  async login(pin) { try { const d = await this.call('POST', 'login', { pin }); swrite(K.token, d.token); return true; } catch (e) { if (/incorrecta/.test(e.message)) return false; throw e; } },
  async logout() { try { await this.call('POST', 'logout', {}, true); } catch {} swrite(K.token, null); },
  setStatus: (id, status) => remote.call('PUT', 'admin/order/' + id, { status }, true),
  saveProduct: p => remote.call('PUT', 'admin/product', { product: p }, true),
  deleteProduct: id => remote.call('DELETE', 'admin/product/' + encodeURIComponent(id), undefined, true),
  reorder: ids => remote.call('PUT', 'admin/order-products', { ids }, true),
  saveSettings: s => remote.call('PUT', 'admin/settings', { settings: s }, true),
  saveCoupon: c => remote.call('PUT', 'admin/coupon', { coupon: c }, true),
  deleteCoupon: code => remote.call('DELETE', 'admin/coupon/' + encodeURIComponent(code), undefined, true),
  clearOrders: () => remote.call('DELETE', 'admin/orders', undefined, true),
  async seed() { return (await this.call('POST', 'admin/seed', {}, true)).added; },
  changePin: (current, next) => remote.call('POST', 'admin/pin', { current, next }, true),
  reset: () => remote.call('POST', 'admin/reset', {}, true),
  async visit() { try { await this.call('POST', 'visit', { page: 'tienda' }); } catch {} },
};

/* =================== API pública =================== */
const listeners = []; let last = '', toastTimer = 0, pollTimer = 0;
const driver = () => (S.mode === 'remote' ? remote : local);
const panelOpen = () => api.authed() && document.body.dataset.app === 'panel';
const api = {
  K, L, S, el, esc, read, write, err,
  money: L.money, int: L.int,
  onChange(fn) { listeners.push(fn); },
  emit(what) { listeners.forEach(fn => { try { fn(what); } catch (e) { console.error(e); } }); },
  isOpen: () => L.isOpenNow(S.settings), label: () => L.openLabel(S.settings),
  authed: () => (S.mode === 'remote' ? !!sread(K.token) : sread(K.auth) === '1'),
  async init() {
    let remoteOk = false;
    if (location.protocol.startsWith('http')) {
      try { const r = await fetch('/api/catalog', { cache: 'no-store' }); remoteOk = r.ok && /json/.test(r.headers.get('content-type') || ''); } catch {}
    }
    S.mode = remoteOk ? 'remote' : 'local';
    try { await api.refresh(false, true); } catch { S.mode = 'local'; await api.refresh(false, true); }
    S.ready = true; api.emit('ready');
    clearInterval(pollTimer);
    if (S.mode === 'remote') pollTimer = setInterval(() => { if (document.visibilityState === 'visible') api.refresh(panelOpen()).catch(() => {}); }, 8000);
    window.addEventListener('storage', e => { if (!e.key || e.key.startsWith('lc-burger.')) api.refresh(panelOpen()).catch(() => {}); });
  },
  /** vuelve a leer los datos; avisa a las pantallas solo si algo cambió (o si force) */
  async refresh(admin = api.authed(), force = false) {
    const d = await driver().load(admin);
    const snap = JSON.stringify([d.products, d.settings, d.coupons, d.orders, d.visits]);
    Object.assign(S, { products: d.products, settings: d.settings, coupons: d.coupons || [], orders: d.orders || [], visits: d.visits || [], defaultPin: !!d.defaultPin });
    if (force || snap !== last) { last = snap; api.emit('data'); }
  },
  quote: i => driver().quote(i),
  async order(i) { const o = await driver().order(i); await api.refresh(false, true).catch(() => {}); return o; },
  club: p => driver().club(p), visit: () => driver().visit(),
  async login(pin) { const ok = await driver().login(pin); if (ok) { if (S.mode === 'local') swrite(K.auth, '1'); await api.refresh(true, true); } return ok; },
  async logout() { await driver().logout(); swrite(K.auth, null); api.emit('auth'); },
  /** acción del panel: ejecuta, vuelve a leer y avisa */
  async act(name, ...args) { const r = await driver()[name](...args); await api.refresh(true, true); return r; },
  toast(text) { const t = el('toast'); if (!t) return; t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2800); },
  beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = .06; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + .2); } catch {} },
  waLink(phone, msg) {
    let d = String(phone || '').replace(/\D/g, ''); if (d.length < 8) return ''; d = d.replace(/^0+/, ''); if (!d.startsWith('54')) d = '54' + (d.startsWith('9') ? '' : '9') + d;
    return 'https://wa.me/' + d + '?text=' + encodeURIComponent(msg || '');
  },
};
window.LC = api;
export default api;

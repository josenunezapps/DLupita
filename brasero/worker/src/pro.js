// Planes de la app: "base" (Pedidos: tienda, panel de pedidos, club y referidos) y "pro" (Pedidos Pro: suma informes).
// El plan lo define Zenix en la base (settings.plan = 'pro'); el comercio no lo puede cambiar desde el panel.
import { normPhone } from './club.js';

export const PLAN_NAMES = { base: 'Pedidos', pro: 'Pedidos Pro' };
export const planOf = settings => (settings?.plan === 'pro' ? 'pro' : 'base');

/**
 * Informe "¿Cuántos clientes vuelven?": clientes (por teléfono) con 2 o más pedidos cobrados en los últimos `days` días.
 * Solo cuentan pedidos cobrados y no cancelados (la fecha que vale es la del cobro).
 */
export async function returningReport(db, now, days = 30) {
  const since = now - days * 86400000;
  const { results } = await db.prepare("SELECT name, phone, total, paid_at FROM orders WHERE paid_at IS NOT NULL AND status != 'cancelado' AND paid_at >= ? ORDER BY paid_at").bind(since).all();
  const byPhone = new Map();
  for (const o of results) {
    const k = normPhone(o.phone) || o.phone;
    const c = byPhone.get(k) || { phone: k, name: o.name, orders: 0, spent: 0, last: 0 };
    c.orders++; c.spent += o.total; c.name = o.name; c.last = Math.max(c.last, o.paid_at);
    byPhone.set(k, c);
  }
  const all = [...byPhone.values()], back = all.filter(c => c.orders >= 2).sort((a, b) => b.spent - a.spent);
  const spentAll = all.reduce((n, c) => n + c.spent, 0), spentBack = back.reduce((n, c) => n + c.spent, 0);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    days, since, orders: results.length,
    customers: all.length, returning: back.length, pct: pct(back.length, all.length),
    spentAll, spentReturning: spentBack, revenueShare: pct(spentBack, spentAll),
    avgReturning: back.length ? Math.round(spentBack / back.length) : 0,
    top: back.slice(0, 10),
  };
}

/**
 * Informe de ventas (Pro): lo cobrado en los últimos `days` días contra los `days` anteriores, ticket promedio,
 * ventas por día, lo más vendido y horarios/días de más pedidos (hora de Argentina). Solo pedidos cobrados y no cancelados.
 */
export async function salesReport(db, now, days = 30) {
  const AR = -3 * 3600000, D = 86400000;
  const since = now - days * D, prevSince = now - 2 * days * D;
  const { results } = await db.prepare("SELECT total, paid_at, items FROM orders WHERE paid_at IS NOT NULL AND status != 'cancelado' AND paid_at >= ? ORDER BY paid_at").bind(prevSince).all();
  const cur = results.filter(o => o.paid_at >= since), prev = results.filter(o => o.paid_at < since);
  const sum = l => l.reduce((n, o) => n + o.total, 0);
  const block = l => ({ total: sum(l), orders: l.length, avg: l.length ? Math.round(sum(l) / l.length) : 0 });
  const c = block(cur), p = block(prev);
  const change = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
  const dayKey = t => new Date(t + AR).toISOString().slice(0, 10);
  const byDayMap = new Map();
  for (let i = days - 1; i >= 0; i--) byDayMap.set(dayKey(now - i * D), { day: dayKey(now - i * D), total: 0, orders: 0 });
  const byHour = Array(24).fill(0), byWeekday = Array(7).fill(0), prod = new Map();
  for (const o of cur) {
    const d = byDayMap.get(dayKey(o.paid_at)); if (d) { d.total += o.total; d.orders++; }
    const t = new Date(o.paid_at + AR); byHour[t.getUTCHours()]++; byWeekday[t.getUTCDay()]++;
    for (const i of JSON.parse(o.items)) {
      if (!i.price || i.reward) continue;   // los premios del club no son ventas
      const x = prod.get(i.name) || { name: i.name, qty: 0, total: 0 }; x.qty += i.qty; x.total += i.price * i.qty; prod.set(i.name, x);
    }
  }
  return { days, current: c, previous: p, change: { total: change(c.total, p.total), orders: change(c.orders, p.orders), avg: change(c.avg, p.avg) },
    byDay: [...byDayMap.values()], top: [...prod.values()].sort((a, b) => b.qty - a.qty || b.total - a.total).slice(0, 6), byHour, byWeekday };
}

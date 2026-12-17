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

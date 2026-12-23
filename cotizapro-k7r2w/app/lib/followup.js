// Mensajes de seguimiento y cuentas de seña/saldo (sin DOM, para poder probarlos).
import { formatMoney } from './money.js';
import { formatDate, quoteNumber } from './quotes.js';

/** Link público del presupuesto, a partir de la URL de la app. */
export function shareUrl(token, loc = globalThis.location) {
  return `${loc.origin}${loc.pathname}#/p/${token}`;
}

const hi = (name) => `Hola${name ? ` ${name}` : ''}!`;

export function followupText({ name, number, title, total, currency, validUntil, expired, link }) {
  const what = `el presupuesto N.º ${quoteNumber(number)}${title ? ` (${title})` : ''}`;
  return [
    hi(name),
    expired
      ? `Te escribo por ${what}: venció el ${formatDate(validUntil)}. Si te sigue interesando, te lo actualizo.`
      : `¿Pudiste ver ${what}? Total: ${formatMoney(total, currency)}.`,
    !expired && validUntil ? `Vale hasta el ${formatDate(validUntil)}.` : '',
    !expired && link ? `Podés verlo y responder acá: ${link}` : '',
  ].filter(Boolean).join(' ');
}

export function balanceText({ name, number, title, balance, currency }) {
  return `${hi(name)} Te escribo por el presupuesto N.º ${quoteNumber(number)}${title ? ` (${title})` : ''}: queda un saldo de ${formatMoney(balance, currency)}. Cualquier consulta, avisame.`;
}

export function paymentSummary(total, payments = []) {
  const paid = payments.reduce((s, p) => s + (Number(p.amount_minor) || 0), 0);
  const t = Number(total) || 0;
  return { total: t, paid, balance: Math.max(0, t - paid), over: Math.max(0, paid - t) };
}

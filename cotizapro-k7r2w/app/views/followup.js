// Seguimiento: presupuestos sin respuesta y trabajos con saldo pendiente.
import { h, banner } from '../lib/dom.js';
import { db } from '../lib/api.js';
import { formatMoney } from '../lib/money.js';
import { effectiveStatus, formatIssued, quoteNumber, todayISO, waPhone } from '../lib/quotes.js';
import { followupText, balanceText, paymentSummary, shareUrl } from '../lib/followup.js';
import { shell } from './shell.js?v=approved-20261223';

const one = (v) => (Array.isArray(v) ? v[0] : v) || null;

export async function followupView(ctx) {
  const currency = ctx.state.org.currency;
  const open = h('div', { class: 'list' }, h('div', { class: 'skeleton row' }));
  const due = h('div', { class: 'list' }, h('div', { class: 'skeleton row' }));
  shell(ctx, { section: 'presupuestos', title: 'Seguimiento', back: 'presupuestos' },
    h('section', { class: 'stack-sm' }, h('h2', {}, 'Esperando respuesta'), open),
    h('section', { class: 'stack-sm' }, h('h2', {}, 'Por cobrar'), due),
  );

  let waiting;
  let accepted;
  try {
    const base = 'select=id,number,title,status,valid_until,currency,issued_at,quote_total,customers(name,phone)';
    [waiting, accepted] = await Promise.all([
      db.select('quotes', `${base},quote_shares(token,views,last_viewed_at,last_followup_at)&status=in.(emitido,enviado)&order=issued_at.asc&limit=200`),
      db.select('quotes', `${base},quote_payments(amount_minor)&status=eq.aceptado&order=issued_at.asc&limit=300`),
    ]);
  } catch (err) {
    open.replaceChildren(banner('error', err.message));
    due.replaceChildren();
    return;
  }

  const today = todayISO();
  const wa = (q, text) => `https://wa.me/${waPhone(q.customers?.phone) || ''}?text=${encodeURIComponent(text)}`;
  const item = (q, detail, amount, action) => h('div', { class: 'row-item follow-item' },
    h('a', { class: 'row-main', href: `#/presupuestos/${q.id}` },
      h('span', { class: 'row-title' }, `${quoteNumber(q.number)} · ${q.customers?.name || 'Sin cliente'}`),
      h('span', { class: 'row-sub' }, q.title || ''),
      h('span', { class: 'row-sub' }, detail),
    ),
    h('span', { class: 'amount' }, formatMoney(amount, q.currency || currency)),
    action,
  );

  open.replaceChildren(...(waiting.length ? waiting.map((q) => {
    const share = one(q.quote_shares);
    const expired = effectiveStatus(q, today) === 'vencido';
    const days = Math.max(0, Math.floor((Date.now() - new Date(q.issued_at).getTime()) / 86400000));
    const detail = [
      expired ? 'Vencido' : days === 0 ? 'Emitido hoy' : `Hace ${days} ${days === 1 ? 'día' : 'días'}`,
      share?.views ? `lo vio (${formatIssued(share.last_viewed_at)})` : share ? 'no lo abrió' : 'sin link enviado',
      share?.last_followup_at ? `último aviso ${formatIssued(share.last_followup_at)}` : null,
    ].filter(Boolean).join(' · ');
    const button = h('a', { class: 'btn btn-secondary btn-sm', target: '_blank', rel: 'noopener' }, 'Recordar');
    const fill = (token) => {
      button.href = wa(q, followupText({
        name: q.customers?.name, number: q.number, title: q.title, total: q.quote_total, currency: q.currency,
        validUntil: q.valid_until, expired, link: token ? shareUrl(token) : '',
      }));
    };
    fill(share?.token);
    // El link se prepara antes del toque para que el navegador no bloquee WhatsApp.
    if (!share) db.rpc('create_share', { p_quote: q.id }).then(fill).catch(() => {});
    button.addEventListener('click', () => { db.rpc('mark_followup', { p_quote: q.id }).catch(() => {}); });
    return item(q, detail, q.quote_total, button);
  }) : [h('div', { class: 'empty' }, h('p', {}, 'No hay presupuestos esperando respuesta.'))]));

  const owing = accepted.map((q) => ({ q, sum: paymentSummary(q.quote_total, q.quote_payments) })).filter((x) => x.sum.balance > 0);
  due.replaceChildren(...(owing.length ? [
    h('p', { class: 'muted' }, `Total por cobrar: ${formatMoney(owing.reduce((s, x) => s + x.sum.balance, 0), currency)}`),
    ...owing.map(({ q, sum }) => item(q, sum.paid ? `Pagó ${formatMoney(sum.paid, q.currency || currency)}` : 'Sin seña', sum.balance,
      h('a', {
        class: 'btn btn-secondary btn-sm', target: '_blank', rel: 'noopener',
        href: wa(q, balanceText({ name: q.customers?.name, number: q.number, title: q.title, balance: sum.balance, currency: q.currency })),
      }, 'Recordar'))),
  ] : [h('div', { class: 'empty' }, h('p', {}, 'No hay saldos pendientes.'))]));
}

// Tarjetas del presupuesto emitido: link del cliente y seña/saldo.
import { h, mount, banner, busy, toast } from '../lib/dom.js';
import { db } from '../lib/api.js';
import { formatMoney, parseMoney, minorToInput } from '../lib/money.js';
import { formatDate, formatIssued, todayISO, waPhone } from '../lib/quotes.js';
import { paymentSummary, balanceText } from '../lib/followup.js';

export function linkCard(share, url) {
  if (!share) return banner('error', 'No se pudo crear el link para el cliente. Recargá la página para reintentar.');
  const seen = share.response
    ? `${share.response === 'aceptado' ? 'Aceptado' : 'Rechazado'} por ${share.responder_name} el ${formatIssued(share.responded_at)}.`
    : share.views > 0
      ? `Lo abrieron ${share.views} ${share.views === 1 ? 'vez' : 'veces'}. Última: ${formatIssued(share.last_viewed_at)}.`
      : 'Todavía no lo abrieron.';
  return h('section', { class: 'card stack-sm' },
    h('h2', {}, 'Link para el cliente'),
    h('p', { class: 'muted small' }, 'Lo ve sin crear cuenta y puede aceptar o rechazar.'),
    h('input', { readonly: true, value: url, 'aria-label': 'Link del presupuesto', onfocus: (e) => e.target.select() }),
    h('div', { class: 'action-bar' },
      h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: async () => {
        try { await navigator.clipboard.writeText(url); toast('Link copiado'); } catch { toast('No se pudo copiar'); }
      } }, 'Copiar link'),
      h('a', { class: 'btn btn-ghost btn-sm', href: url, target: '_blank', rel: 'noopener' }, 'Ver como cliente'),
    ),
    h('p', { class: 'share-status' }, seen),
    share.response_note ? h('p', { class: 'muted' }, `«${share.response_note}»`) : null,
  );
}

const METHODS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['mercado_pago', 'Mercado Pago'], ['tarjeta', 'Tarjeta'], ['otro', 'Otro']];

export function paymentsCard(q, m) {
  const box = h('section', { class: 'card stack-sm' }, h('h2', {}, 'Seña y saldo'), h('div', { class: 'skeleton row' }));
  const money = (v) => formatMoney(v, m.currency);

  async function load() {
    let rows;
    try {
      rows = await db.select('quote_payments', `select=*&quote_id=eq.${encodeURIComponent(q.id)}&order=paid_on.asc,created_at.asc`);
    } catch (err) {
      return mount(box, h('h2', {}, 'Seña y saldo'), banner('error', err.message));
    }
    paint(rows);
  }

  function paint(rows) {
    const sum = paymentSummary(m.totals.total_minor, rows);
    const status = h('div', { class: 'form-status' });
    const amount = h('input', { id: 'p-amount', inputmode: 'decimal', placeholder: '0', autocomplete: 'off' });
    const method = h('select', { id: 'p-method' }, METHODS.map(([v, t]) => h('option', { value: v }, t)));
    const date = h('input', { id: 'p-date', type: 'date', value: todayISO() });
    const note = h('input', { id: 'p-note', maxlength: 200, placeholder: 'Opcional' });
    const add = h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Registrar pago');
    const quick = (label, value) => h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { amount.value = minorToInput(value); } }, label);
    const form = h('form', { novalidate: true, class: 'form-grid' },
      h('div', { class: 'field' }, h('label', { for: 'p-amount' }, 'Importe'), amount),
      h('div', { class: 'field' }, h('label', { for: 'p-method' }, 'Medio'), method),
      h('div', { class: 'field' }, h('label', { for: 'p-date' }, 'Fecha'), date),
      h('div', { class: 'field' }, h('label', { for: 'p-note' }, 'Nota'), note),
      h('div', { class: 'action-bar span-all' }, add, sum.paid === 0 ? quick('Seña 50 %', Math.round(sum.total / 2)) : null, quick('Todo el saldo', sum.balance)),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p = parseMoney(amount.value);
      if (!p.ok || p.value === 0) return mount(status, banner('error', p.ok ? 'El importe tiene que ser mayor a cero.' : p.error));
      if (p.value > sum.balance) return mount(status, banner('error', `El importe supera el saldo (${money(sum.balance)}).`));
      try {
        await busy(add, () => db.insert('quote_payments', {
          organization_id: q.organization_id, quote_id: q.id, amount_minor: p.value,
          method: method.value, paid_on: date.value || todayISO(), note: note.value.trim() || null,
        }));
        toast('Pago registrado');
        load();
      } catch (err) { mount(status, banner('error', err.message)); }
    });

    const phone = waPhone(m.customer?.phone);
    mount(box,
      h('h2', {}, 'Seña y saldo'),
      h('dl', { class: 'totals' },
        h('dt', {}, 'Total'), h('dd', {}, money(sum.total)),
        h('dt', {}, 'Pagado'), h('dd', {}, money(sum.paid)),
        h('dt', { class: 'total-label' }, 'Saldo'), h('dd', { class: 'total-value' }, money(sum.balance)),
      ),
      rows.length ? h('ul', { class: 'pay-list' }, rows.map((r) => {
        const del = h('button', { type: 'button', class: 'icon-btn icon-danger', 'aria-label': `Borrar pago de ${money(r.amount_minor)}` }, '✕');
        del.addEventListener('click', async () => {
          if (!window.confirm(`¿Borrar el pago de ${money(r.amount_minor)}?`)) return;
          try { await db.remove('quote_payments', r.id); load(); } catch (err) { mount(status, banner('error', err.message)); }
        });
        return h('li', {},
          h('span', {}, `${formatDate(r.paid_on)} · ${METHODS.find(([v]) => v === r.method)?.[1] || r.method}${r.note ? ` · ${r.note}` : ''}`),
          h('strong', {}, money(r.amount_minor)), del);
      })) : null,
      sum.balance > 0 ? [form, rows.length ? h('a', {
        class: 'btn btn-secondary btn-sm', target: '_blank', rel: 'noopener',
        href: `https://wa.me/${phone || ''}?text=${encodeURIComponent(balanceText({ name: m.customer?.name, number: m.number, title: m.title, balance: sum.balance, currency: m.currency }))}`,
      }, 'Recordar saldo por WhatsApp') : null] : banner('info', 'Pagado completo.'),
      status,
    );
  }

  load();
  return box;
}

// Lo que ve el cliente al abrir su link: sin cuenta, solo ese presupuesto.
import { h, mount, banner, busy } from '../lib/dom.js';
import { db, getSession } from '../lib/api.js';
import { formatMoney } from '../lib/money.js';
import { formatDate, quoteNumber } from '../lib/quotes.js';
import { pdfFile, saveFile } from '../lib/pdf.js';
import { renderDoc, docFrame } from './quote-doc.js';

export async function publicQuoteView(ctx, route) {
  const page = (...content) => mount(ctx.app, h('main', { class: 'client-page' }, content));
  page(h('div', { class: 'boot' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, 'Cargando presupuesto…')));

  // Si lo abre el dueño del negocio con su sesión, no cuenta como visto por el cliente.
  const load = (track) => db.publicRpc('public_quote', { p_token: String(route.id || ''), p_track: track });
  let data;
  try {
    data = await load(!getSession());
  } catch (err) {
    return page(banner('error', err.message), h('button', { type: 'button', class: 'btn btn-primary', onclick: () => publicQuoteView(ctx, route) }, 'Reintentar'));
  }
  if (!data?.snapshot) return page(banner('error', 'Este enlace no existe o ya no está disponible. Pedile el presupuesto de nuevo a quien te lo envió.'));
  paint(data);

  function paint({ snapshot: m, status, photos, responder_name: who }) {
    const pdfBtn = h('button', { type: 'button', class: 'btn btn-secondary' }, 'Descargar PDF');
    pdfBtn.addEventListener('click', () => busy(pdfBtn, async () => saveFile(await pdfFile(m, photos)), 'Armando PDF…'));

    const DONE = {
      aceptado: ['info', `Presupuesto aceptado${who ? ` por ${who}` : ''}. ${m.issuer.name} ya lo puede ver.`],
      rechazado: ['info', 'Este presupuesto fue rechazado.'],
      cancelado: ['info', 'Este presupuesto fue cancelado. Consultá con quien te lo envió.'],
      vencido: ['info', `Este presupuesto venció el ${formatDate(m.valid_until)}. Pedí uno actualizado.`],
    };
    const phone = m.issuer.phone ? h('p', { class: 'muted' }, `Consultas: ${m.issuer.phone}`) : null;

    page(
      h('header', { class: 'client-head card' },
        h('p', { class: 'muted' }, `${m.issuer.name} · Presupuesto N.º ${quoteNumber(m.number)}`),
        h('h1', {}, m.title),
        h('p', { class: 'client-total' }, formatMoney(m.totals.total_minor, m.currency)),
        m.valid_until ? h('p', { class: 'muted' }, `Válido hasta el ${formatDate(m.valid_until)}`) : null,
        h('div', { class: 'action-bar' }, pdfBtn),
      ),
      DONE[status] ? banner(...DONE[status]) : answerCard(m),
      docFrame(renderDoc(m, { photos })),
      phone,
    );
  }

  function answerCard(m) {
    const name = h('input', { id: 'c-name', maxlength: 120, autocomplete: 'name', value: m.customer?.name || '' });
    const note = h('textarea', { id: 'c-note', rows: 2, maxlength: 1000, placeholder: 'Opcional: cuándo te conviene, dudas, cambios…' });
    const status = h('div', { class: 'form-status' });
    const yes = h('button', { type: 'button', class: 'btn btn-primary' }, 'Aceptar presupuesto');
    const no = h('button', { type: 'button', class: 'btn btn-ghost' }, 'No, gracias');
    let armed = null;
    const send = async (button, response) => {
      mount(status);
      if (name.value.trim().length < 2) { mount(status, banner('error', 'Escribí tu nombre para responder.')); name.focus(); return; }
      // Segundo toque para confirmar: evita respuestas sin querer.
      if (armed !== button) {
        armed = button;
        mount(status, banner('info', `Tocá otra vez «${button.textContent}» para confirmar. Después no se puede cambiar.`));
        return;
      }
      try {
        await busy(button, () => db.publicRpc('respond_quote', { p_token: route.id, p_response: response, p_name: name.value.trim(), p_note: note.value.trim() }), 'Enviando…');
        paint(await load(false));
        window.scrollTo(0, 0);
      } catch (err) {
        armed = null;
        mount(status, banner('error', err.message));
      }
    };
    yes.addEventListener('click', () => send(yes, 'aceptado'));
    no.addEventListener('click', () => send(no, 'rechazado'));
    return h('section', { class: 'card stack-sm' },
      h('h2', {}, '¿Qué te parece?'),
      h('div', { class: 'field' }, h('label', { for: 'c-name' }, 'Tu nombre'), name),
      h('div', { class: 'field' }, h('label', { for: 'c-note' }, 'Comentario'), note),
      status,
      h('div', { class: 'action-bar' }, yes, no),
    );
  }
}

// Fotos del presupuesto (hasta 4). Solo se cambian mientras es borrador.
import { h, mount, banner, toast } from '../lib/dom.js';
import { db } from '../lib/api.js';
import { shrinkPhoto } from '../lib/photos.js';

/** ensureSaved() guarda el borrador si hace falta y devuelve su id (o null si hay errores). */
export function photoCard({ orgId, photos, ensureSaved }) {
  const grid = h('div', { class: 'photo-grid' });
  const status = h('div', { class: 'form-status' });
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, id: 'q-photos', class: 'sr-only' });
  const label = h('label', { class: 'btn btn-secondary btn-sm', for: 'q-photos' }, '+ Agregar fotos');

  function paint() {
    label.hidden = photos.length >= 4;
    mount(grid, photos.map((p) => h('figure', {},
      h('img', { src: p.data_url, alt: p.caption || 'Foto del trabajo' }),
      h('button', { type: 'button', class: 'icon-btn icon-danger', 'aria-label': 'Quitar foto', onclick: async () => {
        try {
          await db.remove('quote_photos', p.id);
          photos.splice(photos.indexOf(p), 1);
          paint();
        } catch (err) { mount(status, banner('error', err.message)); }
      } }, '✕'),
    )));
  }

  input.addEventListener('change', async () => {
    const files = [...input.files].slice(0, 4 - photos.length);
    input.value = '';
    if (!files.length) return;
    mount(status);
    try {
      const quoteId = await ensureSaved();
      if (!quoteId) return mount(status, banner('error', 'Primero corregí los datos marcados.'));
      mount(status, banner('info', 'Subiendo…'));
      for (const file of files) {
        const data_url = await shrinkPhoto(file);
        photos.push(await db.insert('quote_photos', { organization_id: orgId, quote_id: quoteId, data_url }));
        paint();
      }
      mount(status);
      toast('Fotos agregadas');
    } catch (err) { mount(status, banner('error', err.message)); }
  });

  paint();
  return h('section', { class: 'card stack-sm' },
    h('h2', {}, 'Fotos'),
    h('p', { class: 'muted small' }, 'Hasta 4. Las ve el cliente en el link y van en el PDF.'),
    grid, input, label, status);
}

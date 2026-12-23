// Actualizar precios por porcentaje e importar la lista desde Excel.
import { h, mount, banner, busy, toast } from '../lib/dom.js';
import { db } from '../lib/api.js';
import { formatMoney } from '../lib/money.js';
import { readXlsx, parseDelimited, rowsToItems } from '../lib/xlsx-read.js';

function openDialog(title, ...content) {
  const dlg = h('dialog', { class: 'dialog dialog-tool', 'aria-label': title },
    h('h2', {}, title), content);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

/** "8", "-5", "12,5" → puntos básicos. */
export function parseChange(input) {
  const raw = String(input ?? '').trim().replace('%', '').replace(',', '.').replace(/^\+/, '');
  if (!/^-?\d{1,4}(\.\d{1,2})?$/.test(raw)) return null;
  const bp = Math.round(Number(raw) * 100);
  return bp === 0 || bp < -9000 || bp > 100000 ? null : bp;
}

export function bulkPriceDialog({ currency, kinds, onDone }) {
  const pctIn = h('input', { id: 'b-pct', inputmode: 'text', placeholder: 'Ej: 8 o -5', autocomplete: 'off' });
  const kind = h('select', { id: 'b-kind' }, h('option', { value: '' }, 'Todos'), kinds.map(([v, t]) => h('option', { value: v }, t)));
  const round = h('select', { id: 'b-round' }, [['1', 'Sin redondear'], ['100', 'A pesos enteros'], ['1000', 'A $ 10'], ['10000', 'A $ 100']]
    .map(([v, t]) => h('option', { value: v, selected: v === '100' }, t)));
  const cost = h('input', { type: 'checkbox', id: 'b-cost' });
  const status = h('div', { class: 'form-status' });
  const apply = h('button', { type: 'button', class: 'btn btn-primary' }, 'Actualizar');
  const sample = h('p', { class: 'hint' }, 'No cambia los presupuestos que ya emitiste.');
  pctIn.addEventListener('input', () => {
    const bp = parseChange(pctIn.value);
    sample.textContent = bp ? `Ejemplo: algo de ${formatMoney(1000000, currency)} pasa a ${formatMoney(Math.round((1000000 * (10000 + bp)) / 10000), currency)}.` : 'No cambia los presupuestos que ya emitiste.';
  });
  const dlg = openDialog('Actualizar precios',
    h('div', { class: 'field' }, h('label', { for: 'b-pct' }, 'Porcentaje'), pctIn),
    h('div', { class: 'field' }, h('label', { for: 'b-kind' }, 'Qué conceptos'), kind),
    h('div', { class: 'field' }, h('label', { for: 'b-round' }, 'Redondeo'), round),
    h('label', { class: 'toggle', for: 'b-cost' }, cost, ' Aplicar también al costo'),
    sample, status,
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dlg.close() }, 'Volver'), apply),
  );
  let armed = '';
  apply.addEventListener('click', async () => {
    const bp = parseChange(pctIn.value);
    if (!bp) return mount(status, banner('error', 'Poné un porcentaje entre -90 y 1000, distinto de cero.'));
    const key = `${bp}|${kind.value}|${round.value}|${cost.checked}`;
    if (armed !== key) {
      armed = key;
      return mount(status, banner('info', `Se van a cambiar los precios ${bp > 0 ? '+' : ''}${String(bp / 100).replace('.', ',')} %. Tocá «Actualizar» otra vez para confirmar.`));
    }
    try {
      const n = await busy(apply, () => db.rpc('bulk_update_prices', { p_bp: bp, p_kind: kind.value || null, p_round_minor: Number(round.value), p_cost: cost.checked }), 'Actualizando…');
      dlg.close();
      toast(`${n} ${n === 1 ? 'precio actualizado' : 'precios actualizados'}`);
      onDone();
    } catch (err) { mount(status, banner('error', err.message)); }
  });
}

export function importDialog({ orgId, currency, onDone }) {
  const file = h('input', { type: 'file', id: 'i-file', accept: '.xlsx,.csv,.txt' });
  const paste = h('textarea', { id: 'i-paste', rows: 4, placeholder: 'Descripción\tPrecio\tUnidad' });
  const update = h('input', { type: 'checkbox', id: 'i-update', checked: true });
  const status = h('div', { class: 'form-status', 'aria-live': 'polite' });
  const go = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, 'Importar');
  let parsed = { items: [], skipped: [] };

  function preview(rows) {
    parsed = rowsToItems(rows);
    const n = parsed.items.length;
    go.disabled = n === 0 || n > 1000;
    mount(status,
      n > 1000 ? banner('error', 'Son más de 1.000 filas. Importalas en partes.')
        : banner(n ? 'info' : 'error', n ? `${n} conceptos listos para importar.` : 'No encontramos filas con descripción y precio.'),
      n ? h('ul', { class: 'import-preview' }, parsed.items.slice(0, 5).map((i) => h('li', {}, h('span', {}, `${i.description} (${i.unit})`), h('strong', {}, formatMoney(i.price_minor, currency))))) : null,
      parsed.skipped.length ? h('p', { class: 'hint' }, `Se saltean ${parsed.skipped.length}: ${parsed.skipped.slice(0, 4).map((s) => `fila ${s.row} (${s.reason})`).join(', ')}.`) : null,
    );
  }

  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      if (f.size > 5e6) throw new Error('El archivo supera 5 MB.');
      if (/\.xlsx$/i.test(f.name)) preview(await readXlsx(await f.arrayBuffer()));
      else {
        const buffer = await f.arrayBuffer();
        let text = new TextDecoder('utf-8').decode(buffer);
        // Excel en español suele guardar CSV en Windows-1252.
        if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer);
        preview(parseDelimited(text));
      }
    } catch (err) { go.disabled = true; mount(status, banner('error', err.message)); }
  });
  paste.addEventListener('input', () => preview(parseDelimited(paste.value)));

  const dlg = openDialog('Importar precios',
    h('p', { class: 'hint' }, 'Subí tu Excel o CSV con columnas Descripción y Precio (opcionales: Unidad, Costo, Tipo), o pegá las celdas.'),
    h('div', { class: 'field' }, h('label', { for: 'i-file' }, 'Archivo'), file),
    h('div', { class: 'field' }, h('label', { for: 'i-paste' }, 'O pegá desde Excel'), paste),
    h('label', { class: 'toggle', for: 'i-update' }, update, ' Si ya existe, actualizar su precio'),
    status,
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dlg.close() }, 'Volver'), go),
  );

  go.addEventListener('click', async () => {
    try {
      const result = await busy(go, async () => {
        const have = await db.select('catalog_items', 'select=id,description&archived=eq.false&limit=1000');
        const byName = new Map(have.map((c) => [c.description.trim().toLowerCase(), c.id]));
        const fresh = new Map();
        const changes = [];
        for (const item of parsed.items) {
          const key = item.description.toLowerCase();
          if (byName.has(key)) changes.push([byName.get(key), item]);
          else fresh.set(key, item);
        }
        if (fresh.size) await db.insert('catalog_items', [...fresh.values()].map((i) => ({ ...i, organization_id: orgId })));
        let updated = 0;
        if (update.checked) {
          for (const [id, item] of changes) {
            await db.update('catalog_items', id, { price_minor: item.price_minor, ...(item.cost_minor === null ? {} : { cost_minor: item.cost_minor }) });
            updated += 1;
          }
        }
        return { added: fresh.size, updated };
      }, 'Importando…');
      dlg.close();
      toast(`${result.added} nuevos, ${result.updated} actualizados`);
      onDone();
    } catch (err) { mount(status, banner('error', err.message)); }
  });
}

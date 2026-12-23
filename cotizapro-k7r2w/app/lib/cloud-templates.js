// Plantillas guardadas en la cuenta: las mismas en el celular y en la compu.
import { db } from './api.js';
import { listTemplates, saveTemplate } from './quote-templates.js';

const toTemplate = (row) => ({ ...row.data, id: row.id, name: row.name });

/** Limpia los datos con las mismas reglas que las plantillas locales. */
function clean(orgId, name, data) {
  let stored = null;
  const memory = { getItem: () => stored, setItem: (_, v) => { stored = v; } };
  const { id, name: label, ...rest } = saveTemplate(orgId, name, data, memory);
  return { name: label, data: rest };
}

export async function loadTemplates(orgId) {
  let rows = await db.select('quote_templates', 'select=id,name,data&order=name.asc');
  // Las que estaban solo en este navegador se suben una vez (la copia local queda).
  const flag = `cotizapro:templates:uploaded:${orgId}`;
  if (!localStorage.getItem(flag)) {
    const have = new Set(rows.map((r) => r.name.toLocaleLowerCase('es')));
    for (const t of listTemplates(orgId)) {
      if (rows.length >= 30 || have.has(t.name.toLocaleLowerCase('es'))) continue;
      rows.push(await db.insert('quote_templates', { organization_id: orgId, ...clean(orgId, t.name, t) }));
      have.add(t.name.toLocaleLowerCase('es'));
    }
    localStorage.setItem(flag, '1');
  }
  return rows.map(toTemplate);
}

export async function storeTemplate(orgId, current, name, data) {
  const entry = clean(orgId, name, data);
  const match = current.find((t) => t.name.toLocaleLowerCase('es') === entry.name.toLocaleLowerCase('es'));
  if (!match && current.length >= 30) throw new Error('Máximo de 30 plantillas.');
  const row = match
    ? await db.update('quote_templates', match.id, { ...entry, updated_at: new Date().toISOString() })
    : await db.insert('quote_templates', { organization_id: orgId, ...entry });
  return toTemplate(row);
}

export const deleteTemplate = (id) => db.remove('quote_templates', id);

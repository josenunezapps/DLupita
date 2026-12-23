// Lee una lista de precios (.xlsx, .csv o texto pegado desde Excel) sin librerías externas.
import { parseMoney } from './money.js';

const decodeXml = (s) => s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(parseInt(e.slice(e[1] === 'x' ? 2 : 1), e[1] === 'x' ? 16 : 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
});

const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => decodeXml(m[1] || '')).join('');

async function unzip(buffer, wanted) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('El archivo no es un Excel válido.');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = {};
  for (let i = 0; i < count; i += 1) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const real = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    if (wanted(name)) {
      if (real > 20e6) throw new Error('La planilla es demasiado grande.');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      const raw = method === 0 ? data
        : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      out[name] = new TextDecoder().decode(raw);
    }
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return out;
}

/** Primera hoja de un .xlsx como matriz de textos. */
export async function readXlsx(buffer) {
  const files = await unzip(buffer, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = Object.keys(files).filter((n) => n.includes('worksheets')).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!sheetName) throw new Error('No encontramos ninguna hoja en el archivo.');
  const shared = [...(files['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const rows = [];
  for (const row of files[sheetName].matchAll(/<row\b[^>]*?(?<!\/)>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, attrs, body = ''] = c;
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const col = ref ? [...ref].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (col > 60) continue;
      const type = /\bt="(\w+)"/.exec(attrs)?.[1];
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
      if (type === 's') cells[col] = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') cells[col] = textOf(body);
      else if (type === 'str') cells[col] = decodeXml(value);
      // Número: se pasa a formato argentino, con 2 decimales como máximo.
      else cells[col] = value === '' ? '' : String(Math.round(Number(value) * 100) / 100).replace('.', ',');
    }
    rows.push(Array.from(cells, (v) => v ?? ''));
    if (rows.length > 2001) break;
  }
  return rows;
}

/** CSV (coma o punto y coma) o texto pegado desde Excel (tabulaciones). */
export function parseDelimited(text) {
  const src = String(text).replace(/^\uFEFF/, '').replace(/^sep=.\r?\n/, '');
  const first = src.split(/\r?\n/, 1)[0];
  const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const HEAD = {
  description: /^(descripcion|producto|concepto|nombre|articulo|detalle|item)/,
  price: /^(precio|venta|importe|valor|p\. ?venta)/,
  unit: /^(unidad|um|u\. ?m)/,
  cost: /^(costo|coste)/,
  kind: /^(tipo|rubro|categoria)/,
};

function kindOf(v) {
  const s = norm(v);
  if (s.startsWith('mat')) return 'material';
  if (s.startsWith('mano')) return 'mano_de_obra';
  if (s.startsWith('serv')) return 'servicio';
  return 'otro';
}

/**
 * Convierte la matriz en conceptos. Reconoce encabezados; sin ellos asume
 * Descripción | Precio | Unidad. Devuelve { items, skipped: [{ row, reason }] }.
 */
export function rowsToItems(rows) {
  const items = [];
  const skipped = [];
  let cols = null;
  let start = 0;
  for (let i = 0; i < Math.min(rows.length, 10) && !cols; i += 1) {
    const found = {};
    rows[i].forEach((v, c) => {
      for (const [key, re] of Object.entries(HEAD)) if (found[key] === undefined && re.test(norm(v))) { found[key] = c; break; }
    });
    if (found.description !== undefined && found.price !== undefined) { cols = found; start = i + 1; }
  }
  if (!cols) cols = { description: 0, price: 1, unit: 2 };
  for (let i = start; i < rows.length; i += 1) {
    const get = (k) => String(cols[k] === undefined ? '' : rows[i][cols[k]] ?? '').trim();
    if (rows[i].every((v) => !String(v ?? '').trim())) continue;
    const description = get('description');
    const price = parseMoney(get('price').replace(/^(ars|\$)\s*/i, ''));
    if (!description) skipped.push({ row: i + 1, reason: 'sin descripción' });
    else if (description.length > 300) skipped.push({ row: i + 1, reason: 'descripción demasiado larga' });
    else if (!price.ok) skipped.push({ row: i + 1, reason: 'precio no válido' });
    else {
      const cost = get('cost') ? parseMoney(get('cost').replace(/^\$\s*/, '')) : null;
      items.push({
        description, price_minor: price.value, unit: (get('unit') || 'unidad').slice(0, 20),
        cost_minor: cost?.ok ? cost.value : null, kind: kindOf(get('kind')),
      });
    }
  }
  return { items, skipped };
}

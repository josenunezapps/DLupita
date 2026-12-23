import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf, wrap, textWidth, winAnsi } from '../app/lib/pdf.js';
import { parseDelimited, rowsToItems, readXlsx } from '../app/lib/xlsx-read.js';
import { followupText, balanceText, paymentSummary, shareUrl } from '../app/lib/followup.js';
import { whatsappText } from '../app/lib/quotes.js';

export const model = (lines = 3) => ({
  number: 7, title: 'Ventanas del living', currency: 'ARS', issued_at: '2026-12-23T12:00:00Z', valid_until: '2027-01-07',
  notes: 'Incluye retiro de escombros (no incluye pintura).',
  issuer: { name: 'Aberturas Ñandú', tax_id: '20-12345678-9', phone: '2901 555555', brand_color: '#C2410C', terms: 'Seña 50 %. Saldo contra entrega.' },
  customer: { name: 'María Gómez', phone: '2901 444444' },
  items: Array.from({ length: lines }, (_, i) => ({ description: `Ventana de aluminio con vidrio doble, línea ${i + 1}`, unit: 'unidad', qty_milli: 2000, unit_price_minor: 18500000, discount_bp: i ? 0 : 500, net_minor: 37000000 })),
  discount: { type: 'percent', value: 1000 }, tax: { enabled: true, name: 'IVA', rate_bp: 2100 },
  totals: { subtotal_minor: 111000000, discount_minor: 11100000, tax_minor: 20979000, total_minor: 120879000 },
});

const latin = (bytes) => Buffer.from(bytes).toString('latin1');

test('PDF: estructura válida y tabla xref correcta', () => {
  const s = latin(buildPdf(model()));
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.endsWith('%%EOF'));
  const xref = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offsets.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o), `objeto ${i + 1}`));
});

test('PDF: muchas líneas generan varias páginas', () => {
  const s = latin(buildPdf(model(80)));
  assert.ok(Number(/\/Count (\d+)/.exec(s)[1]) >= 3);
});

test('PDF: texto en WinAnsi, sin emojis', () => {
  assert.deepEqual(winAnsi('Ñ€—😀'), [0xd1, 0x80, 0x97]);
  assert.ok(wrap('palabra '.repeat(30), 100, 10).every((l) => textWidth(l, 10) <= 100));
  assert.ok(wrap('x'.repeat(200), 100, 10).length > 1);
});

test('importar: encabezados en cualquier orden y filas inválidas', () => {
  const r = rowsToItems(parseDelimited('Precio;Descripción;Tipo;Unidad\n1.500,50;"Vidrio; 4 mm";Material;m²\nabc;Mal;;\n200;;;\n'));
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0], { description: 'Vidrio; 4 mm', price_minor: 150050, unit: 'm²', cost_minor: null, kind: 'material' });
  assert.deepEqual(r.skipped.map((s) => s.row), [3, 4]);
});

test('importar: pegado desde Excel sin encabezado', () => {
  const r = rowsToItems(parseDelimited('Colocación\t$ 35.000\thora\nTraslado\t12500'));
  assert.deepEqual(r.items.map((i) => [i.description, i.price_minor, i.unit]), [['Colocación', 3500000, 'hora'], ['Traslado', 1250000, 'unidad']]);
});

test('importar: .xlsx real', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync, mkdtempSync } = await import('node:fs');
  const file = `${mkdtempSync('/tmp/xl-')}/p.xlsx`;
  try {
    execFileSync('python3', ['-I', '-c', 'import openpyxl,sys\nw=openpyxl.Workbook();s=w.active\nfor r in [["Descripción","Precio","Unidad"],["Caño & codo <1/2>",1234.5,"m"],["Mano de obra",35000,None]]: s.append(r)\nw.save(sys.argv[1])', file]);
  } catch { return t.skip('sin openpyxl'); }
  const buf = readFileSync(file);
  const r = rowsToItems(await readXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  assert.deepEqual(r.items.map((i) => [i.description, i.price_minor, i.unit]), [['Caño & codo <1/2>', 123450, 'm'], ['Mano de obra', 3500000, 'unidad']]);
});

test('seguimiento, saldo y link en el mensaje', () => {
  assert.equal(shareUrl('abc', { origin: 'https://x.io', pathname: '/c/' }), 'https://x.io/c/#/p/abc');
  assert.match(followupText({ name: 'Ana', number: 3, total: 1000, currency: 'ARS', validUntil: '2027-01-01', link: 'L' }), /N\.º 0003.*responder acá: L/);
  assert.match(followupText({ number: 3, expired: true, validUntil: '2026-01-01', total: 1, link: 'L' }), /venció el 01\/01\/2026/);
  assert.match(balanceText({ number: 3, balance: 50000, currency: 'ARS' }), /saldo de \$ 500,00/);
  assert.deepEqual(paymentSummary(1000, [{ amount_minor: 400 }, { amount_minor: 100 }]), { total: 1000, paid: 500, balance: 500, over: 0 });
  assert.match(whatsappText(model(), 'https://l'), /responder acá: https:\/\/l/);
  assert.doesNotMatch(whatsappText(model()), /responder acá/);
});

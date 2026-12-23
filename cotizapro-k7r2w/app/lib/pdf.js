// PDF del presupuesto, sin librerías externas: texto vectorial con Helvetica estándar (WinAnsi).
// buildPdf() es puro (se prueba en Node); downloadPdf()/sharePdf() usan el navegador.
import { formatMoney } from './money.js';
import { formatQty } from './calc.js';
import { formatDate, formatIssued, quoteNumber, pdfFileName } from './quotes.js';

const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,278,222,556,333,1000,556,556,333,1000,667,333,1000,278,611,278,278,222,222,333,333,350,556,1000,333,1000,500,333,944,278,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,278,278,556,500,1000,556,556,333,1000,667,333,1000,278,611,278,278,278,278,500,500,350,556,1000,333,1000,556,333,944,278,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

const EXTRA = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, '−': 0x2d };

/** Texto a bytes WinAnsi. Lo que la fuente no tiene (emojis, etc.) se omite. */
export function winAnsi(text) {
  const out = [];
  for (const ch of String(text ?? '').normalize('NFC')) {
    const c = ch.codePointAt(0);
    if (EXTRA[ch] !== undefined) out.push(EXTRA[ch]);
    else if ((c >= 32 && c < 127) || (c >= 160 && c <= 255)) out.push(c);
    else if (/\s/.test(ch)) out.push(32);
    else if (c < 0x2000) out.push(63);
  }
  return out;
}

export function textWidth(text, size, bold = false) {
  const table = bold ? W_BOLD : W_REG;
  return winAnsi(text).reduce((s, c) => s + (table[c - 32] ?? 556), 0) * size / 1000;
}

/** Parte un texto en renglones que entran en `max` puntos (corta palabras muy largas). */
export function wrap(text, max, size, bold = false) {
  const lines = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= max) { line = next; continue; }
      if (line) lines.push(line);
      while (textWidth(word, size, bold) > max && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && textWidth(word.slice(0, n), size, bold) > max) n -= 1;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const pdfString = (text) => winAnsi(text).map((c) => {
  if (c === 0x28 || c === 0x29 || c === 0x5c) return `\\${String.fromCharCode(c)}`;
  return c < 127 ? String.fromCharCode(c) : `\\${c.toString(8).padStart(3, '0')}`;
}).join('');

const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const pct = (bp) => `${String((Number(bp) || 0) / 100).replace('.', ',')} %`;

const PW = 595.28;
const PH = 841.89;
const M = 42;
const INK = '#1c1b19';
const MUTED = '#6f6862';
const LINE = '#e4ddd7';

/**
 * m: snapshot del presupuesto (schema 1).
 * images: { logo: {bytes,width,height}|null, photos: [{bytes,width,height,caption}] } — todos JPEG.
 */
export function buildPdf(m, { logo = null, photos = [] } = {}) {
  const accent = /^#[0-9A-Fa-f]{6}$/.test(m.issuer.brand_color || '') ? m.issuer.brand_color : '#C2410C';
  const money = (v) => formatMoney(v, m.currency);
  const images = [];
  const pages = [];
  let ops;
  let y; // distancia desde arriba

  const n = (v) => v.toFixed(2);
  const text = (x, top, str, { size = 9.5, bold = false, color = INK, align = 'left' } = {}) => {
    const w = align === 'left' ? 0 : textWidth(str, size, bold);
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${n(px)} ${n(PH - top)} Td (${pdfString(str)}) Tj ET`);
  };
  const rect = (x, top, w, h, color) => ops.push(`${rgb(color)} rg ${n(x)} ${n(PH - top - h)} ${n(w)} ${n(h)} re f`);
  const image = (img, x, top, w, h) => {
    let i = images.indexOf(img);
    if (i < 0) i = images.push(img) - 1;
    ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(PH - top - h)} cm /Im${i} Do Q`);
  };
  const newPage = () => {
    ops = [];
    pages.push(ops);
    rect(0, 0, PW, 7, accent);
    y = 44;
  };
  const ensure = (height) => {
    if (y + height <= PH - 56) return false;
    newPage();
    return true;
  };

  newPage();

  // ---------- Encabezado ----------
  let x = M;
  if (logo) {
    const s = Math.min(70 / logo.width, 56 / logo.height);
    image(logo, M, y - 8, logo.width * s, logo.height * s);
    x = M + logo.width * s + 12;
  }
  const leftW = 340 - x;
  let ly = y + 4;
  for (const l of wrap(m.issuer.name, leftW, 15, true)) { text(x, ly, l, { size: 15, bold: true }); ly += 17; }
  const info = [
    m.issuer.legal_name && m.issuer.legal_name !== m.issuer.name ? m.issuer.legal_name : null,
    m.issuer.tax_id ? `CUIT ${m.issuer.tax_id}` : null,
    [m.issuer.phone, m.issuer.email].filter(Boolean).join(' · ') || null,
    m.issuer.address || null,
  ].filter(Boolean);
  for (const item of info) for (const l of wrap(item, leftW, 8.5)) { text(x, ly, l, { size: 8.5, color: MUTED }); ly += 11.5; }

  const R = PW - M;
  text(R, y, 'PRESUPUESTO', { size: 9, bold: true, color: accent, align: 'right' });
  text(R, y + 20, `N.º ${quoteNumber(m.number)}`, { size: 19, bold: true, align: 'right' });
  text(R, y + 36, `Fecha: ${m.issued_at ? formatIssued(m.issued_at) : ''}`, { size: 8.5, color: MUTED, align: 'right' });
  if (m.valid_until) text(R, y + 48, `Válido hasta: ${formatDate(m.valid_until)}`, { size: 8.5, color: MUTED, align: 'right' });
  y = Math.max(ly, y + 60) + 8;
  rect(M, y, PW - 2 * M, 0.8, LINE);
  y += 18;

  // ---------- Cliente y trabajo ----------
  const half = (PW - 2 * M) / 2 - 10;
  const block = (bx, label, main, extras) => {
    text(bx, y, label, { size: 8, bold: true, color: accent });
    let by = y + 14;
    for (const l of wrap(main, half, 11, true)) { text(bx, by, l, { size: 11, bold: true }); by += 13.5; }
    for (const item of extras) for (const l of wrap(item, half, 8.5)) { text(bx, by, l, { size: 8.5, color: MUTED }); by += 11.5; }
    return by;
  };
  const c = m.customer || {};
  const a = block(M, 'CLIENTE', c.name || '', [c.tax_id ? `CUIT/DNI ${c.tax_id}` : null, [c.phone, c.email].filter(Boolean).join(' · ') || null, c.address || null].filter(Boolean));
  const b = m.title ? block(M + half + 20, 'TRABAJO', m.title, []) : y;
  y = Math.max(a, b) + 14;

  // ---------- Líneas ----------
  const hasDisc = m.items.some((it) => Number(it.discount_bp) > 0);
  const colImp = R - 8;
  const colDisc = colImp - 82;
  const colPrice = hasDisc ? colDisc - 42 : colImp - 90;
  const colUnit = colPrice - 92;
  const colQty = colUnit - 10;
  const descW = colQty - 42 - (M + 8);
  const tableHead = () => {
    rect(M, y - 11, PW - 2 * M, 17, accent);
    const o = { size: 8, bold: true, color: '#ffffff' };
    text(M + 8, y, 'Descripción', o);
    text(colQty, y, 'Cant.', { ...o, align: 'right' });
    text(colUnit, y, 'Unidad', o);
    text(colPrice, y, 'Precio unit.', { ...o, align: 'right' });
    if (hasDisc) text(colDisc, y, 'Desc.', { ...o, align: 'right' });
    text(colImp, y, 'Importe', { ...o, align: 'right' });
    y += 20;
  };
  tableHead();
  for (const it of m.items) {
    const desc = wrap(it.description, descW, 9);
    const unit = wrap(it.unit, colPrice - colUnit - 56, 9);
    const rows = Math.max(desc.length, unit.length, 1);
    if (ensure(rows * 11.5 + 8)) { y += 8; tableHead(); }
    desc.forEach((l, i) => text(M + 8, y + i * 11.5, l, { size: 9 }));
    text(colQty, y, formatQty(it.qty_milli), { size: 9, align: 'right' });
    unit.forEach((l, i) => text(colUnit, y + i * 11.5, l, { size: 9 }));
    text(colPrice, y, money(it.unit_price_minor), { size: 9, align: 'right' });
    if (hasDisc) text(colDisc, y, Number(it.discount_bp) > 0 ? pct(it.discount_bp) : '-', { size: 9, align: 'right' });
    text(colImp, y, money(it.net_minor), { size: 9, align: 'right' });
    y += rows * 11.5 + 8;
    rect(M, y - 12, PW - 2 * M, 0.5, LINE);
  }

  // ---------- Totales ----------
  const t = m.totals;
  const sums = [['Subtotal', money(t.subtotal_minor)]];
  if (t.discount_minor > 0) sums.push([m.discount.type === 'percent' ? `Descuento ${pct(m.discount.value)}` : 'Descuento', `-${money(t.discount_minor)}`]);
  if (m.tax.enabled) sums.push([`${m.tax.name} ${pct(m.tax.rate_bp)}`, money(t.tax_minor)]);
  ensure(sums.length * 14 + 44);
  y += 4;
  for (const [label, value] of sums) {
    text(R - 190, y, label, { size: 9.5, color: MUTED });
    text(colImp, y, value, { size: 9.5, align: 'right' });
    y += 14;
  }
  rect(R - 200, y - 4, 200, 26, accent);
  text(R - 190, y + 13, 'TOTAL', { size: 10, bold: true, color: '#ffffff' });
  text(colImp, y + 14, money(t.total_minor), { size: 14, bold: true, color: '#ffffff', align: 'right' });
  y += 44;

  // ---------- Notas y condiciones ----------
  for (const [label, body] of [['NOTAS', m.notes], ['CONDICIONES', m.issuer.terms]]) {
    if (!body) continue;
    ensure(28);
    text(M, y, label, { size: 8, bold: true, color: accent });
    y += 13;
    for (const l of wrap(body, PW - 2 * M, 9)) { ensure(12); text(M, y, l, { size: 9 }); y += 12; }
    y += 10;
  }

  // ---------- Fotos ----------
  if (photos.length) {
    const cw = (PW - 2 * M - 12) / 2;
    const ch = 170;
    ensure(ch + 36);
    text(M, y, 'FOTOS', { size: 8, bold: true, color: accent });
    y += 10;
    photos.forEach((p, i) => {
      if (i % 2 === 0 && i > 0) { y += ch + 24; ensure(ch + 24); }
      const s = Math.min(cw / p.width, ch / p.height);
      const px = M + (i % 2) * (cw + 12);
      image(p, px, y, p.width * s, p.height * s);
      if (p.caption) text(px, y + p.height * s + 11, wrap(p.caption, cw, 8)[0] || '', { size: 8, color: MUTED });
    });
  }

  pages.forEach((page, i) => {
    ops = page;
    text(M, PH - 26, 'Documento no válido como factura.', { size: 7.5, color: MUTED });
    text(R, PH - 26, `Hecho con CotizaPro · ${i + 1}/${pages.length}`, { size: 7.5, color: MUTED, align: 'right' });
  });

  return serialize(pages, images);
}

function serialize(pages, images) {
  const enc = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 255);
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (data) => { const bytes = typeof data === 'string' ? enc(data) : data; chunks.push(bytes); length += bytes.length; };
  // 1 catálogo, 2 páginas, 3-4 fuentes, luego imágenes y páginas.
  const firstImage = 5;
  const firstPage = firstImage + images.length;
  const total = firstPage + pages.length * 2 - 1;
  const obj = (id, dict, stream) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${dict}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ')}] >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  images.forEach((img, i) => obj(firstImage + i,
    `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>`,
    img.bytes));
  const xobjects = images.map((_, i) => `/Im${i} ${firstImage + i} 0 R`).join(' ');
  pages.forEach((ops, i) => {
    const id = firstPage + i * 2;
    const stream = enc(ops.join('\n'));
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, `<< /Length ${stream.length} >>`, stream);
  });
  const xref = length;
  push(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= total; id += 1) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// ---------------------------------------------------------------------------
// Navegador
// ---------------------------------------------------------------------------

async function toJpeg(dataUrl, caption) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0);
  const b64 = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  return { bytes: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), width: canvas.width, height: canvas.height, caption };
}

export async function pdfFile(m, photos = []) {
  const logo = m.issuer.logo_data_url ? await toJpeg(m.issuer.logo_data_url).catch(() => null) : null;
  const pics = (await Promise.all(photos.map((p) => toJpeg(p.data_url, p.caption).catch(() => null)))).filter(Boolean);
  return new File([buildPdf(m, { logo, photos: pics })], `${pdfFileName(m)}.pdf`, { type: 'application/pdf' });
}

export function saveFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const canShareFiles = () => {
  try { return Boolean(navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); }
  catch { return false; }
};

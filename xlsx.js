// Yolanda's Workbook: branded Excel files (.xlsx), built right in the browser with no outside code.
// An .xlsx is a zip of small XML files, so this file holds a tiny zip writer and the sheet layout:
// plum title band with the lotus logo, coral accent line, plum column headings, soft banded rows.
const PLUM = '3B2649', PLUM2 = '4A3159', LAV = '5B3F86', SOFT = 'F1EAFB', BAND = 'FAF7FD', CORAL = 'F08A6C', INK = '241A2B', MUT = '6A5F73', LINE = 'E6E0EA', WHITE = 'FFFFFF';
const FMT = { plain: '"$"#,##0.00;-"$"#,##0.00', money: '"$"#,##0.00;[Red]-"$"#,##0.00', date: 'mmm d, yyyy', int: '#,##0', miles: '#,##0.0' };

const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const colName = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s };
const serial = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5) };
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

// ---------- cell styles ----------
class Styles {
  constructor() { this.fonts = []; this.fills = []; this.borders = []; this.fmts = []; this.xfs = []; this.seen = new Map(); this.font({}); this.fills.push('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'); this.border({}); this.get({}) }
  add(list, xml) { let i = list.indexOf(xml); if (i < 0) { i = list.length; list.push(xml) } return i }
  font({ b, i, sz = 11, color = INK }) { return this.add(this.fonts, `<font>${b ? '<b/>' : ''}${i ? '<i/>' : ''}<sz val="${sz}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`) }
  fill(c) { return c ? this.add(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`) : 0 }
  border(o) { const e = k => o[k] ? `<${k} style="${o[k][0]}"><color rgb="FF${o[k][1]}"/></${k}>` : `<${k}/>`; return this.add(this.borders, `<border>${e('left')}${e('right')}${e('top')}${e('bottom')}<diagonal/></border>`) }
  fmt(code) { if (!code) return 0; let i = this.fmts.indexOf(code); if (i < 0) { i = this.fmts.length; this.fmts.push(code) } return 164 + i }
  get(o) {
    const key = JSON.stringify(o); if (this.seen.has(key)) return this.seen.get(key);
    const al = `<alignment${o.h ? ` horizontal="${o.h}"` : ''} vertical="${o.v || 'center'}"${o.indent ? ` indent="${o.indent}"` : ''}${o.wrap ? ' wrapText="1"' : ''}/>`;
    const xml = `<xf numFmtId="${this.fmt(o.fmt)}" fontId="${this.font(o.font || {})}" fillId="${this.fill(o.fill)}" borderId="${this.border(o.border || {})}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`;
    const id = this.xfs.length; this.xfs.push(xml); this.seen.set(key, id); return id;
  }
  xml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      (this.fmts.length ? `<numFmts count="${this.fmts.length}">${this.fmts.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(c)}"/>`).join('')}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

// ---------- one worksheet ----------
// sh = { name, title, sub, cols: [{ h, type, w, wrap }], rows: [[...]], kinds?: [...], total?: { sum: [colIndexes] }, filter?, note?, landscape? }
// types: text, money, int, num, miles, date. kinds: normal, section, total, net.
const HEAD_ROW = 6;
function sheetXml(S, sh, biz, when, hasLogo) {
  const n = sh.cols.length, rows = [];
  const cell = (r, c, v, s, extra = '') => {
    const ref = colName(c) + r;
    if (v && typeof v === 'object' && v.f) return `<c r="${ref}" s="${s}"><f>${esc(v.f)}</f><v>${v.v}</v></c>`;
    if (v === null || v === undefined || v === '') return `<c r="${ref}" s="${s}"/>`;
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const row = (r, ht, cells) => rows.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells.join('')}</row>`);
  const fillRow = (r, ht, s, first) => row(r, ht, Array.from({ length: n }, (_, c) => cell(r, c, c === 0 ? first : '', s)));

  fillRow(1, 50, S.get({ fill: PLUM, font: { b: 1, sz: 20, color: WHITE }, h: 'left', indent: hasLogo ? 7 : 1 }), biz);
  fillRow(2, 4, S.get({ fill: CORAL }), '');
  fillRow(3, 32, S.get({ font: { b: 1, sz: 16, color: PLUM }, h: 'left', indent: 1 }), sh.title);
  fillRow(4, 20, S.get({ font: { sz: 11, color: MUT }, h: 'left', indent: 1 }), sh.sub || '');
  row(5, 8, []);
  // headings
  row(HEAD_ROW, 30, sh.cols.map((c, i) => cell(HEAD_ROW, i, c.h, S.get({ fill: PLUM, font: { b: 1, sz: 11, color: WHITE }, border: { bottom: ['medium', CORAL] }, h: ['text', 'date', undefined].includes(c.type) ? 'left' : 'right', indent: 1, wrap: 1 }))));
  // data
  let r = HEAD_ROW, k = 0;
  const first = HEAD_ROW + 1;
  sh.rows.forEach((vals, ri) => {
    r++; const kind = (sh.kinds && sh.kinds[ri]) || 'normal', banded = k % 2 === 1;
    if (kind === 'normal') k++;
    const cells = sh.cols.map((c, i) => {
      let v = vals[i], t = c.type || 'text', fmt = '';
      if (t === 'date' && isDate(v)) { v = serial(v); fmt = FMT.date } else if (t === 'date') t = 'text';
      else if (['money', 'int', 'miles'].includes(t) && typeof v === 'number') fmt = kind === 'net' && t === 'money' ? FMT.plain : FMT[t];
      else if (t !== 'text' && typeof v !== 'number') t = 'text';
      const numeric = typeof v === 'number', right = numeric && t !== 'date';
      const o = { fmt, h: right ? 'right' : (t === 'date' ? 'left' : 'left'), wrap: c.wrap ? 1 : 0, indent: kind === 'normal' && sh.indentItems && i === 1 && !numeric ? 2 : 1, border: { bottom: ['thin', LINE] }, fill: banded ? BAND : '', font: {} };
      if (kind === 'section') { o.fill = SOFT; o.font = { b: 1, color: LAV }; o.border = { top: ['thin', LINE], bottom: ['thin', LINE] } }
      if (kind === 'total') { o.fill = SOFT; o.font = { b: 1, color: PLUM }; o.border = { top: ['thin', PLUM], bottom: ['thin', LINE] } }
      if (kind === 'net') { o.fill = PLUM; o.font = { b: 1, sz: 13, color: WHITE }; o.border = { bottom: ['medium', CORAL] } }
      return cell(r, i, v, S.get(o));
    });
    row(r, kind === 'net' ? 28 : 21, cells);
  });
  const last = r;
  if (sh.total) {
    r++;
    const cells = sh.cols.map((c, i) => {
      const o = { fill: PLUM, font: { b: 1, color: WHITE }, border: { bottom: ['medium', CORAL] }, h: i === 0 ? 'left' : 'right', indent: 1, fmt: c.type === 'money' ? FMT.plain : (FMT[c.type] || '') };
      if (i === 0) return cell(r, i, 'Total', S.get(o));
      if (sh.total.sum.includes(i) && last >= first) {
        const col = colName(i); let v = 0; for (const x of sh.rows) v += typeof x[i] === 'number' ? x[i] : 0;
        return cell(r, i, { f: `SUBTOTAL(109,${col}${first}:${col}${last})`, v: Math.round(v * 100) / 100 }, S.get(o));
      }
      return cell(r, i, '', S.get(o));
    });
    row(r, 26, cells);
  }
  r += 1; row(r, 10, []);
  if (sh.note) { r++; fillRow(r, 20, S.get({ font: { i: 1, sz: 10, color: MUT }, h: 'left', indent: 1 }), sh.note) }
  r++; fillRow(r, 20, S.get({ font: { i: 1, sz: 10, color: LAV }, h: 'left', indent: 1 }), `Prepared with Yolanda's Workbook · ${when}`);

  const widths = sh.cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 16}" customWidth="1"/>`).join('');
  const lastRef = `${colName(n - 1)}${last}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheetPr><tabColor rgb="FF${CORAL}"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${colName(n - 1)}${r}"/>` +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${HEAD_ROW}" topLeftCell="A${HEAD_ROW + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${HEAD_ROW + 1}" sqref="A${HEAD_ROW + 1}"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="20"/><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData>` +
    (sh.filter && last >= first ? `<autoFilter ref="A${HEAD_ROW}:${lastRef}"/>` : '') +
    `<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/>` +
    `<pageSetup orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>` +
    `<headerFooter><oddFooter>&amp;L&amp;8${esc(biz)}&amp;C&amp;8Page &amp;P of &amp;N&amp;R&amp;8${esc(when)}</oddFooter></headerFooter>` +
    (hasLogo ? '<drawing r:id="rId1"/>' : '') + `</worksheet>`;
}

const drawingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>76200</xdr:rowOff></xdr:from><xdr:ext cx="457200" cy="457200"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="457200" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;

// ---------- zip (stored, no compression) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 };
export function zip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const u16 = v => [v & 255, v >> 8 & 255], u32 = v => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24 & 255];
  const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const head = Uint8Array.from([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(head, name, data);
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + data.length;
  }
  const cd = central.reduce((s, p) => s + p.length, 0);
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cd), ...u32(off), ...u16(0)]);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of all) { out.set(p, o); o += p.length }
  return out;
}

// ---------- the workbook ----------
// buildXlsx({ biz, when, logo: Uint8Array (png) | null, sheets: [sh, ...] }) -> Uint8Array
export function buildXlsx({ biz, when, logo, sheets }) {
  const S = new Styles(), NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const names = sheets.map((s, i) => String(s.name || 'Sheet' + (i + 1)).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31));
  const files = [], hasLogo = !!logo;
  const sheetFiles = sheets.map((s, i) => sheetXml(S, s, biz, when, hasLogo));
  files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${hasLogo ? sheets.map((_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('') : ''}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` });
  files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` });
  files.push({ name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(sheets[0].title || '')}</dc:title><dc:creator>${esc(biz)}</dc:creator></cp:coreProperties>` });
  files.push({ name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS} xmlns:r="${R}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>` });
  sheetFiles.forEach((x, i) => {
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x });
    if (hasLogo) {
      files.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>` });
      files.push({ name: `xl/drawings/drawing${i + 1}.xml`, data: drawingXml });
      files.push({ name: `xl/drawings/_rels/drawing${i + 1}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/image" Target="../media/logo.png"/></Relationships>` });
    }
  });
  if (hasLogo) files.push({ name: 'xl/media/logo.png', data: logo });
  files.push({ name: 'xl/styles.xml', data: S.xml() });
  return zip(files);
}

// the lotus logo as a PNG, drawn from icon.svg (browser only; returns null if it can't)
export async function logoPng(src = 'icon.svg', size = 192) {
  try {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = size; c.getContext('2d').drawImage(img, 0, 0, size, size);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch (e) { return null }
}

// ---------- turn a report (head + rows + money columns) into a sheet ----------
const textOf = v => v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : String(v);
export function reportSheet(r, name) {
  const cols = r.head.map((h, i) => {
    const sample = r.rows.find(x => x[i] !== '' && x[i] !== undefined)?.[i];
    const type = r.money.includes(i) ? 'money' : isDate(sample) ? 'date' : typeof sample === 'number' ? 'int' : 'text';
    const longest = Math.max(textOf(h).length, ...r.rows.map(x => isDate(x[i]) ? 12 : textOf(x[i]).length));
    return { h, type, w: type === 'money' ? 16 : type === 'date' ? 15 : Math.min(48, Math.max(i === 0 && !h ? 14 : 12, longest + 4)) };
  });
  const kinds = r.rows.map(x => /^total\b/i.test(textOf(x[0])) || /^total\b/i.test(textOf(x[1])) ? 'total' : x[0] === 'Net profit' ? 'net' : x[0] && !x[1] && (x[2] === '' || x[2] === undefined) ? 'section' : 'normal');
  return { name: name || r.title, title: r.title, sub: r.sub, cols, rows: r.rows, kinds, note: r.note || '', indentItems: kinds.includes('section'), landscape: cols.length > 5 };
}

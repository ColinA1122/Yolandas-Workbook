// Yolanda's Workbook: reading a photo of a receipt (PaddleOCR, run on the phone itself) and
// checking it against the bank charges and expenses already in the books so nothing is counted twice.
// The photo never leaves the device: only the reader's code and models are downloaded, once.
import { r2, daysBetween, todayStr, addDays } from './books.js';
import { normDesc } from './bank.js';

const PKG = 'https://cdn.jsdelivr.net/npm/@paddleocr/paddleocr-js@0.3.2/+esm';
const WASM = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const WORKER_ENTRY = 'https://cdn.jsdelivr.net/npm/@paddleocr/paddleocr-js@0.3.2/dist/assets/worker-entry-Dtffs1su.js';
let engine = null, noWorker = false;
export let engineMode = '';
// a tiny wrapper page lets the reader's own worker file load from the CDN, so reading happens off the main screen
const makeWorker = () => new Worker(URL.createObjectURL(new Blob([`import ${JSON.stringify(WORKER_ENTRY)};`], { type: 'text/javascript' })), { type: 'module' });
// loads the reader the first time it is needed (a big download, then kept by the browser).
// It runs in a background worker so the app stays smooth; if a phone can't do that, it runs on the main page instead.
export function loadEngine() {
  return engine ||= (async () => {
    const m = await import(PKG);
    const base = { lang: 'en', ocrVersion: 'PP-OCRv5' }, ortOptions = { backend: 'wasm', wasmPaths: WASM };
    if (!noWorker && typeof Worker === 'function') {
      try { const o = await m.PaddleOCR.create({ ...base, worker: { createWorker: makeWorker }, ortOptions }); engineMode = 'worker'; return o } catch (e) { noWorker = true }
    }
    engineMode = 'main';
    return m.PaddleOCR.create({ ...base, ortOptions });
  })().catch(e => { engine = null; throw e });
}
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('The reader took too long.')), ms))]);
export async function readPhoto(blob) {
  for (let tries = 0; ; tries++) {
    const ocr = await loadEngine();
    try { const [res] = await within(ocr.predict(blob), 180000); return (res && res.items) || [] }
    catch (e) {
      // the background worker misbehaved: switch to the main page once and try again
      if (engineMode === 'worker' && tries === 0) { noWorker = true; engine = null; try { ocr.dispose && ocr.dispose() } catch (x) { } continue }
      throw e;
    }
  }
}

// ---------- the OCR gives words and boxes; put them back into lines ----------
const pts = it => (it.poly || []).map(p => Array.isArray(p) ? p : [p.x, p.y]);
export function groupLines(items) {
  const w = items.map(it => { const p = pts(it), ys = p.map(q => q[1]), xs = p.map(q => q[0]); return { t: String(it.text || '').trim(), s: +it.score || 0, cy: (Math.min(...ys) + Math.max(...ys)) / 2, h: Math.max(...ys) - Math.min(...ys), x: Math.min(...xs) } }).filter(a => a.t && isFinite(a.cy));
  if (!w.length) return [];
  const hs = w.map(a => a.h).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)] || 20;
  w.sort((a, b) => a.cy - b.cy);
  const rows = [];
  for (const a of w) { const r = rows[rows.length - 1]; if (r && Math.abs(a.cy - r.cy) < med * 0.6) { r.w.push(a); r.cy = r.w.reduce((s, q) => s + q.cy, 0) / r.w.length } else rows.push({ cy: a.cy, w: [a] }) }
  return rows.map(r => { r.w.sort((a, b) => a.x - b.x); return { text: r.w.map(a => a.t).join(' '), score: Math.min(...r.w.map(a => a.s)) } });
}

// ---------- pulling out the facts ----------
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const AMT = /(?<![\d.])\$?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?!\d)/g;
export const amountsIn = s => [...String(s).matchAll(AMT)].map(m => r2(m[1].replace(/,/g, '')));
function validDate(y, m, d, today) {
  if (y < 100) y += 2000;
  const dt = new Date(y, m - 1, d); if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
  const s = todayStr(dt); return s <= addDays(today, 1) && s >= addDays(today, -1100) ? s : '';
}
export function findDate(lines, today = todayStr()) {
  const M = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  for (const { text: t } of lines) {
    let m;
    if ((m = t.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) { const d = validDate(+m[1], +m[2], +m[3], today); if (d) return d }
    if ((m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/))) { let a = +m[1], b = +m[2]; if (a > 12 && b <= 12) [a, b] = [b, a]; const d = validDate(+m[3], a, b, today); if (d) return d }
    if ((m = t.match(new RegExp(`\\b(${M})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i')))) { const d = validDate(+m[3], MON[m[1].toLowerCase()], +m[2], today); if (d) return d }
    if ((m = t.match(new RegExp(`\\b(\\d{1,2})\\s+(${M})[a-z]*\\.?,?\\s+(\\d{4})\\b`, 'i')))) { const d = validDate(+m[3], MON[m[2].toLowerCase()], +m[1], today); if (d) return d }
  }
  return '';
}
const NOT_NAME = /receipt|invoice|welcome|thank|order|check\s*#|store\s*#|\btel\b|phone|customer|cashier|server|www\.|http|@|\.com|^\W*$/i;
const titleCase = s => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-]|(?<=\b[a-z]['’]))([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s);
export function findVendor(lines) {
  for (const { text } of lines.slice(0, 8)) {
    const t = text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.!)]+$/g, '').trim(), letters = (t.match(/[A-Za-z]/g) || []).length;
    if (letters < 3 || letters / t.length < 0.55 || /^\d/.test(t) || NOT_NAME.test(t) || /\d{3}[-. )]\d{3,4}/.test(t) || amountsIn(t).length) continue;
    return titleCase(t).slice(0, 60);
  }
  return '';
}
const KEY = /grand\s*total|total\s*due|amount\s*due|balance\s*due|\btotal\b|\bamount\b|\bbalance\b/i;
const SKIP = /sub\s*-?\s*total|\btax|\btip\b|gratuity|saving|discount|change|tender|cash|paid|received|before|points|items?\b/i;
export function findTotal(lines) {
  const keyed = [];
  for (const l of lines) if (KEY.test(l.text) && !SKIP.test(l.text)) { const a = amountsIn(l.text); if (a.length) keyed.push({ amt: a[a.length - 1], score: l.score }) }
  const all = [...new Set(lines.flatMap(l => amountsIn(l.text)))].filter(a => a > 0).sort((a, b) => b - a);
  // the last "total" line is the final charge (a restaurant's balance due comes after the tip)
  const main = keyed.length ? keyed[keyed.length - 1] : all.length ? { amt: all[0], score: 0.5 } : null;
  const alt = [...new Set([...keyed.map(k => k.amt).reverse(), ...all])].filter(a => !main || a !== main.amt).slice(0, 4);
  return { total: main ? main.amt : 0, low: !main || main.score < 0.8, alt };
}
export function parseReceipt(items, today = todayStr()) {
  const lines = groupLines(items), t = findTotal(lines), all = lines.map(l => l.text).join(' ');
  return { vendor: findVendor(lines), date: findDate(lines, today), total: t.total, alt: t.alt, low: t.low, method: /debit/i.test(all) ? 'Debit card' : /visa|master\s*card|amex|american express|discover|credit/i.test(all) ? 'Credit card' : /\bcash\b/i.test(all) && !/change/i.test(all) ? 'Cash' : '', lines: lines.map(l => l.text) };
}

// ---------- not twice: compare with what is already in the books ----------
const tokens = s => new Set(normDesc(s).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
const likeness = (a, b) => { const A = tokens(a), B = tokens(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n };
// r = { vendor, date, total, alt }. Tries the main total first, then the other amounts seen (a restaurant tip, say).
// Returns { amount, expense } when an expense for it already exists, { amount, bank } when a bank charge is waiting for it, or null.
export function crossCheck(r, D, today = todayStr()) {
  const date = r.date || today;
  for (const amt of [...new Set([r.total, ...(r.alt || [])])].filter(a => a > 0)) {
    const ex = (D.expense || []).filter(x => r2(x.amount) === amt && Math.abs(daysBetween(x.date, date)) <= 4)
      .sort((a, b) => likeness(r.vendor, b.vendor) - likeness(r.vendor, a.vendor) || Math.abs(daysBetween(a.date, date)) - Math.abs(daysBetween(b.date, date)))[0];
    if (ex) return { amount: amt, expense: ex };
    // a bank charge posts a few days after the purchase, rarely before it
    const bk = (D.bank || []).filter(t => t.status === 'review' && t.amount < 0 && r2(-t.amount) === amt && daysBetween(date, t.date) >= -3 && daysBetween(date, t.date) <= 8)
      .sort((a, b) => likeness(r.vendor, b.desc) - likeness(r.vendor, a.desc) || Math.abs(daysBetween(date, a.date)) - Math.abs(daysBetween(date, b.date)))[0];
    if (bk) return { amount: amt, bank: bk };
  }
  return null;
}

// Yolanda's Workbook: bank linking. No screen code and no Firebase, so it can be tested in Node.
//
// Two ways in:
//   1. SimpleFIN Bridge (https://www.simplefin.org/protocol.html), a read-only bank connection (about $1.50/month).
//      She signs up there, connects her bank, and pastes a one-time "setup token" into Settings.
//      claim(token) trades it for an "access URL" (a username and password in a link). Keep it private.
//   2. A statement file (CSV) downloaded from her bank's website.
// Both become the same bank transactions, which she reviews one by one on the Bank screen.

import { r2, todayStr, addDays, daysBetween, CAT } from './books.js';

// ---------- SimpleFIN ----------
// The old bridge host redirects to the new one without CORS headers, so always talk to the new host.
const fixHost = u => u.replace('://bridge.simplefin.org', '://beta-bridge.simplefin.org');

export function decodeSetupToken(token) {
  const t = String(token || '').trim().replace(/\s+/g, '');
  let url; try { url = atob(t) } catch (e) { throw new Error("That doesn't look like a SimpleFIN setup token.") }
  if (!/^https:\/\/\S+$/.test(url)) throw new Error("That doesn't look like a SimpleFIN setup token.");
  return fixHost(url);
}
// POST to the claim URL; the reply is the access URL. A token works only once.
export async function claim(token, fetchFn = fetch) {
  const res = await fetchFn(decodeSetupToken(token), { method: 'POST', headers: { 'Content-Length': '0' } });
  if (res.status === 403) throw new Error('That setup token was already used or is not valid. Make a new one in SimpleFIN Bridge.');
  if (!res.ok) throw new Error(`SimpleFIN said ${res.status}. Try again in a minute.`);
  const access = (await res.text()).trim();
  if (!/^https:\/\/[^:@/]+:[^@/]+@/.test(access)) throw new Error('SimpleFIN sent back something unexpected. Try a new setup token.');
  return fixHost(access);
}
// Browsers won't send a user:password inside a URL, so split it into a plain URL and an Authorization header.
export function splitAccess(accessUrl) {
  const u = new URL(fixHost(accessUrl));
  const auth = 'Basic ' + btoa(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`);
  u.username = ''; u.password = '';
  return { base: u.toString().replace(/\/$/, ''), auth };
}
const epoch = d => Math.floor(new Date(d + 'T00:00:00').getTime() / 1000);
export const dateOf = sec => todayStr(new Date(sec * 1000));
export function errorsOf(j) {
  const list = (j && j.errlist || []).map(e => e.msg || e.code).filter(Boolean);
  for (const e of (j && j.errors) || []) if (typeof e === 'string' && !list.includes(e)) list.push(e);
  return list;
}
// GET /accounts. SimpleFIN asks for at most 45 days per request, so longer ranges go in pieces.
export async function fetchAccounts(accessUrl, start, fetchFn = fetch) {
  const { base, auth } = splitAccess(accessUrl);
  const get = async (s, e) => {
    const q = new URLSearchParams({ version: '2' });
    if (s) q.set('start-date', String(epoch(s))); if (e) q.set('end-date', String(epoch(e)));
    let res; try { res = await fetchFn(`${base}/accounts?${q}`, { headers: { Authorization: auth } }) }
    catch (err) { throw new Error("Couldn't reach SimpleFIN. Check the internet connection.") }
    if (res.status === 403) throw new Error('SimpleFIN refused the connection. It may have been turned off in SimpleFIN Bridge; connect again with a new setup token.');
    if (res.status === 402) throw new Error('The SimpleFIN Bridge subscription needs attention (payment required).');
    if (!res.ok) throw new Error(`SimpleFIN said ${res.status}. Try again later.`);
    return res.json();
  };
  const stop = addDays(todayStr(), 1), chunks = [];
  for (let s = start; s < stop;) { const e = addDays(s, 45) < stop ? addDays(s, 45) : stop; chunks.push([s, e]); s = e }
  const out = { accounts: [], errors: [], connections: [] }, byId = new Map();
  for (const [s, e] of chunks) {
    const j = await get(s, e);
    out.errors.push(...errorsOf(j));
    for (const c of j.connections || []) if (!out.connections.some(x => x.conn_id === c.conn_id)) out.connections.push(c);
    for (const a of j.accounts || []) {
      const k = keyOf(a), have = byId.get(k);
      if (!have) { const copy = { ...a, transactions: [...(a.transactions || [])] }; byId.set(k, copy); out.accounts.push(copy) }
      else { const seen = new Set(have.transactions.map(t => t.id)); for (const t of a.transactions || []) if (!seen.has(t.id)) have.transactions.push(t); if (+a['balance-date'] >= +have['balance-date']) Object.assign(have, { balance: a.balance, 'balance-date': a['balance-date'] }) }
    }
  }
  out.errors = [...new Set(out.errors)];
  return out;
}
export const keyOf = a => String((a.conn_id ?? a.conn ?? '') + '_' + a.id).replace(/[^\w-]/g, '_');
const money = v => r2(parseFloat(String(v ?? '0').replace(/[$,]/g, '')));
// short info about each account for the Bank screen
export const summary = j => (j.accounts || []).map(a => {
  const conn = (j.connections || []).find(c => c.conn_id === a.conn_id);
  return { key: keyOf(a), name: String(a.name || 'Account'), org: String(conn?.name || a.org?.name || ''), balance: money(a.balance), date: a['balance-date'] ? dateOf(+a['balance-date']) : '' };
});
// one SimpleFIN account -> bank transactions. Pending ones wait until they post.
export function fromSimplefin(a, acctName) {
  const out = [];
  for (const t of a.transactions || []) {
    if (t.pending || !+t.posted) continue;
    const amount = money(t.amount); if (!amount) continue;
    out.push({ id: ('sf_' + keyOf(a) + '_' + t.id).replace(/[^\w-]/g, '_').slice(0, 140), src: 'sf', acct: keyOf(a), acctName, date: dateOf(+t.posted), amount, desc: String(t.description || t.payee || '').trim().slice(0, 200), memo: String(t.memo || '').trim().slice(0, 200) });
  }
  return out;
}

// ---------- statement files (CSV) ----------
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
function toISO(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }
  return '';
}
const amt = s => { s = String(s || '').trim(); if (!s) return 0; const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/[$\s]/g, '')); const v = Math.abs(parseFloat(s.replace(/[^\d.]/g, ''))) || 0; return r2(neg ? -v : v) };
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36) };
// returns { rows: [bank transactions], error }
export function fromCsv(text, acctName = 'Uploaded statement') {
  const rows = parseCsv(text);
  const hi = rows.findIndex(r => r.some(c => /date/i.test(c)) && r.some(c => /amount|debit|credit|withdraw|deposit/i.test(c)));
  if (hi < 0) return { rows: [], error: "I couldn't find Date and Amount columns in that file. Download a CSV statement from the bank's website and try again." };
  const h = rows[hi].map(c => c.trim().toLowerCase());
  const col = re => h.findIndex(c => re.test(c));
  const iDate = col(/^(posting |posted |transaction |trans\.? )?date/), iDesc = col(/desc|payee|name|merchant|details|memo/), iAmt = col(/^amount|amount$/), iDeb = col(/debit|withdraw/), iCred = col(/credit|deposit/);
  const out = [], seen = {};
  for (const r of rows.slice(hi + 1)) {
    const date = toISO(r[iDate]); if (!date) continue;
    let v = iAmt >= 0 ? amt(r[iAmt]) : r2(amt(r[iCred]) - Math.abs(amt(r[iDeb])));
    if (iAmt < 0 && iDeb >= 0 && !r[iCred] && amt(r[iDeb]) > 0) v = -amt(r[iDeb]);
    if (!v) continue;
    const desc = String(r[iDesc] || '').trim().slice(0, 200);
    const base = `${date}|${v}|${desc}`; seen[base] = (seen[base] || 0) + 1;
    out.push({ id: 'csv_' + hash(base + '|' + seen[base]), src: 'csv', acct: 'csv', acctName, date, amount: v, desc, memo: '' });
  }
  return { rows: out, error: out.length ? '' : 'That file had no transactions I could read.' };
}

// ---------- understanding a bank description ----------
// "POS DEBIT SQ *MASSAGE WAREHOUSE 1234 ORLANDO FL" -> "MASSAGE WAREHOUSE"
export function normDesc(s) {
  return String(s || '').toUpperCase()
    .replace(/\b(POS|DEBIT|CREDIT|PURCHASE|CARD|CHECKCARD|RECURRING|PAYMENT|ONLINE|ACH|WEB|PPD|ID|VISA|MC|DDA|WITHDRAWAL|PREAUTHORIZED|AUTHORIZED ON \d+\/\d+)\b/g, ' ')
    .replace(/\b(SQ|TST|SP|PY|DD|IN)\s*\*/g, ' ').replace(/[*#]/g, ' ')
    .replace(/\b\d[\d\-\/.]*\b/g, ' ').replace(/\b[A-Z]{2}\s*$/, ' ')
    .replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
}
export const niceName = s => normDesc(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) || String(s || '').slice(0, 40);

// guesses for money going out, by store name (only used when she has no history with that store)
const GUESS = [
  [/MASSAGE WAREHOUSE|BODYWORK MALL|BIOTONE|SOOTHING TOUCH|EARTHLITE|OAKWORKS|MASSAGE OIL|LOTION/, 'supplies'],
  [/SQUARE FEE|STRIPE|PAYPAL FEE|SQUARE INC/, 'fees'],
  [/ABMP|AMTA|ASSOCIATED BODYWORK|AMERICAN MASSAGE/, 'dues'],
  [/HISCOX|INSURANCE|STATE FARM|NEXT INSUR/, 'ins'],
  [/BOARD OF MASSAGE|LICENSE|DEPT OF HEALTH|NCBTMB|FSMTB/, 'license'],
  [/VERIZON|AT&T|ATT\b|T-MOBILE|TMOBILE|COMCAST|XFINITY|SPECTRUM|COX COMM/, 'phone'],
  [/MASSAGEBOOK|VAGARO|MINDBODY|CLINICSENSE|ACUITY|SCHEDULICITY|GOOGLE WORKSPACE|GOOGLE \*|CANVA/, 'soft'],
  [/FACEBOOK|FB ADS|META|YELP|VISTAPRINT|GROUPON/, 'adv'],
  [/STAPLES|OFFICE DEPOT|OFFICEMAX|BEST BUY|USPS|UPS STORE|FEDEX/, 'office'],
  [/UBER\s*EATS|DOOR\s*DASH|GRUB\s*HUB|CHIPOTLE|STARBUCKS|MCDONALD|CHICK-FIL-A|PANERA|SUBWAY|DUNKIN|WENDY|TACO BELL/, 'meals'],
  [/SOUTHWEST AIR|DELTA AIR|AMERICAN AIR|UNITED AIR|SPIRIT AIR|JETBLUE|FRONTIER AIR|MARRIOTT|HILTON|HYATT|HOLIDAY INN|HAMPTON INN|COURTYARD|EMBASSY SUITES|BEST WESTERN|ENTERPRISE RENT|HERTZ|AVIS|\bUBER\b|\bLYFT\b/, 'travel'],
  [/SUNPASS|E-?ZPASS|TOLL BY PLATE|PARKMOBILE|PARKWHIZ|SPOTHERO|PARKING/, 'other'],
  [/LAUNDR|CLEANERS|WASH/, 'laundry'],
  [/DUKE ENERGY|ELECTRIC|WATER|UTILIT|GAS CO/, 'util'],
];
// gas is already covered by the mileage deduction, so it's personal by default
const GAS = /\b(SHELL|EXXON|MOBIL|CHEVRON|SUNOCO|WAWA|RACETRAC|CIRCLE K|SPEEDWAY|MARATHON|BP|7-ELEVEN|CITGO|VALERO|QUIKTRIP|QT)\b/;
const PERSONAL = /\b(NETFLIX|SPOTIFY|HULU|TRANSFER TO|ZELLE TO|VENMO PAYMENT|ATM)\b/;
const PROCESSORS = /SQUARE|SQ |VENMO|ZELLE|PAYPAL|STRIPE|CASH APP|MOBILE DEPOSIT|DEPOSIT/;

// what to suggest for one bank transaction: {action: 'expense'|'personal'|'counted'|'income', cat?, why, match?}
export function suggest(t, D) {
  const n = normDesc(t.desc), rules = (D.settings && D.settings.rules) || {};
  if (t.amount > 0) {
    if (rules[n] === 'income') return { action: 'income', why: 'Same as last time' };
    if (rules[n] === 'personal') return { action: 'personal', why: 'Same as last time' };
    if (rules[n] === 'counted' || PROCESSORS.test(n + ' ' + String(t.desc).toUpperCase())) return { action: 'counted', why: 'Looks like card or app payments you already record as sessions' };
    return { action: 'income', why: '' };
  }
  const match = findMatch(t, D);
  if (match) return { action: 'match', match, why: 'You already entered this' };
  if (rules[n] && CAT[rules[n]]) return { action: 'expense', cat: rules[n], why: 'Same as last time' };
  if (rules[n] === 'personal') return { action: 'personal', why: 'Same as last time' };
  const prev = [...D.expense].reverse().find(x => x.vendor && normDesc(x.vendor) === n);
  if (prev) return { action: 'expense', cat: prev.cat, why: 'Same store as before' };
  const up = String(t.desc).toUpperCase();
  if (GAS.test(up)) return { action: 'personal', why: 'Gas is already covered by your mileage deduction' };
  const g = GUESS.find(([re]) => re.test(n) || re.test(up));
  if (g) return { action: 'expense', cat: g[1], why: '' };
  if (PERSONAL.test(up)) return { action: 'personal', why: '' };
  return { action: 'expense', cat: '', why: '' };
}
// an expense she already typed in with the same amount within 4 days
export function findMatch(t, D) {
  if (t.noMatch) return null;
  const want = r2(Math.abs(t.amount));
  return D.expense.find(x => !x.bankId && r2(x.amount) === want && Math.abs(daysBetween(x.date, t.date)) <= 4) || null;
}
// the expense to create from a bank transaction
export const toExpense = (t, cat) => ({ id: 'bk_' + t.id.slice(-60), date: t.date, vendor: niceName(t.desc), cat, amount: r2(Math.abs(t.amount)), method: t.acctName || 'Bank', receipt: false, photo: false, note: '', bankId: t.id, ts: Date.now() });

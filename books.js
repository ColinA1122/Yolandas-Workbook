// Yolanda's Workbook: bookkeeping math. No screen code and no Firebase, so it can be tested in Node.
// Money is kept in dollars with 2 decimals; every total is rounded to cents.

// [key, label shown to her, Schedule C line, line name]
export const CATS = [
  ['supplies', 'Massage supplies (oils, lotions, linens)', '22', 'Supplies'],
  ['rent', 'Studio or room rent', '20b', 'Rent – other business property'],
  ['ins', 'Insurance (liability)', '15', 'Insurance'],
  ['license', 'Massage license, permits & fees', '23', 'Taxes and licenses'],
  ['fees', 'Card & payment app fees (Square, etc.)', '10', 'Commissions and fees'],
  ['adv', 'Advertising & marketing', '8', 'Advertising'],
  ['ce', 'Continuing education', '27a', 'Other expenses'],
  ['dues', 'Memberships (AMTA, ABMP, etc.)', '27a', 'Other expenses'],
  ['laundry', 'Laundry & linen service', '27a', 'Other expenses'],
  ['phone', 'Phone & internet (business share)', '27a', 'Other expenses'],
  ['soft', 'Booking app & software', '27a', 'Other expenses'],
  ['equip', 'Equipment (table, chair, hot stones)', '13', 'Depreciation / section 179'],
  ['repair', 'Repairs & maintenance', '21', 'Repairs and maintenance'],
  ['office', 'Office supplies & postage', '18', 'Office expense'],
  ['prof', 'Accountant & legal', '17', 'Legal and professional services'],
  ['util', 'Utilities', '25', 'Utilities'],
  ['travel', 'Travel (overnight trips)', '24a', 'Travel'],
  ['meals', 'Business meals (50% deductible)', '24b', 'Deductible meals'],
  ['contract', 'Contract labor', '11', 'Contract labor'],
  ['other', 'Other business expense', '27a', 'Other expenses'],
];
export const CAT = Object.fromEntries(CATS.map(c => [c[0], c]));
export const catName = k => (CAT[k] || CAT.other)[1];
export const catShort = k => catName(k).replace(/ \(.*\)/, '');
export const LINES = [['8', 'Advertising'], ['9', 'Car and truck (mileage)'], ['10', 'Commissions and fees'], ['11', 'Contract labor'], ['13', 'Depreciation / section 179'], ['15', 'Insurance'], ['17', 'Legal and professional services'], ['18', 'Office expense'], ['20b', 'Rent – other business property'], ['21', 'Repairs and maintenance'], ['22', 'Supplies'], ['23', 'Taxes and licenses'], ['24a', 'Travel'], ['24b', 'Deductible meals (50%)'], ['25', 'Utilities'], ['27a', 'Other expenses']];
export const PAY_IN = ['Cash', 'Card', 'Venmo', 'Zelle', 'Apple Pay', 'Check', 'Gift certificate', 'Other'];
export const PAY_OUT = ['Debit card', 'Credit card', 'Cash', 'Check', 'Bank transfer', 'Other'];
export const SERVICES = ['60-minute massage', '90-minute massage', '30-minute massage', 'Chair massage', 'Hot stone massage'];
// IRS business standard mileage rates (dollars per mile). 2026: 72.5¢ (Notice 2026-10). She can override any year in Settings.
export const KNOWN_RATES = { 2024: 0.67, 2025: 0.70, 2026: 0.725 };
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const r2 = n => Math.round((+n || 0) * 100) / 100;
export const pad = n => String(n).padStart(2, '0');
export const todayStr = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const monthOf = s => parseInt(String(s).slice(5, 7), 10) - 1;
export const yearOf = s => parseInt(String(s).slice(0, 4), 10);
export const ymOf = s => String(s).slice(0, 7);
const dateObj = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1) };
export const addDays = (s, n) => { const d = dateObj(s); d.setDate(d.getDate() + n); return todayStr(d) };
export const daysBetween = (a, b) => Math.round((dateObj(b) - dateObj(a)) / 86400000);
export const lastDayOf = (y, m) => new Date(y, m, 0).getDate(); // m is 1-12

export function rate(settings, y) {
  const r = { ...KNOWN_RATES, ...((settings && settings.rates) || {}) };
  if (r[y] != null && r[y] !== '') return +r[y];
  const ys = Object.keys(r).map(Number).filter(k => k <= y).sort((a, b) => b - a);
  return ys.length ? +r[ys[0]] : 0.725;
}
export const inYear = (list, y) => list.filter(x => String(x.date || '').startsWith(String(y)));
export const inRange = (list, a, b) => list.filter(x => x.date >= a && x.date <= b);
// a session that hasn't been paid yet isn't income until it is (cash basis)
export const isPaid = x => x.paid !== false;
export const paidIncome = list => list.filter(isPaid);
export const incAmt = x => (+x.amount || 0) + (+x.tip || 0);
export const deductible = x => x.cat === 'meals' ? (+x.amount || 0) / 2 : (+x.amount || 0);
export const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || (a.ts || 0) - (b.ts || 0);

// totals for a date range (inclusive, 'YYYY-MM-DD')
export function totalsBetween(D, a, b) {
  const inc = inRange(paidIncome(D.income), a, b), ex = inRange(D.expense, a, b), tr = inRange(D.trip, a, b);
  const income = inc.reduce((s, x) => s + incAmt(x), 0), tips = inc.reduce((s, x) => s + (+x.tip || 0), 0);
  const spent = ex.reduce((s, x) => s + (+x.amount || 0), 0), ded = ex.reduce((s, x) => s + deductible(x), 0);
  let mi = 0, miles = 0; for (const x of tr) { miles += +x.miles || 0; mi += (+x.miles || 0) * rate(D.settings, yearOf(x.date)) }
  return { inc: r2(income), tips: r2(tips), spent: r2(spent), ded: r2(ded), miles: r2(miles), mi: r2(mi), profit: r2(income - ded - mi), sessions: inc.length };
}
export const totals = (D, y) => totalsBetween(D, `${y}-01-01`, `${y}-12-31`);

export function months(D, y) {
  const inc = Array(12).fill(0), out = Array(12).fill(0), mi = Array(12).fill(0), R = rate(D.settings, y);
  for (const x of inYear(paidIncome(D.income), y)) inc[monthOf(x.date)] += incAmt(x);
  for (const x of inYear(D.expense, y)) out[monthOf(x.date)] += +x.amount || 0;
  for (const x of inYear(D.trip, y)) mi[monthOf(x.date)] += (+x.miles || 0) * R;
  const ded = Array(12).fill(0); for (const x of inYear(D.expense, y)) ded[monthOf(x.date)] += deductible(x);
  return { inc: inc.map(r2), out: out.map(r2), mi: mi.map(r2), profit: inc.map((v, i) => r2(v - ded[i] - mi[i])) };
}

export function spendingByCat(D, a, b) {
  const m = {}; for (const x of inRange(D.expense, a, b)) m[x.cat] = (m[x.cat] || 0) + (+x.amount || 0);
  return Object.entries(m).map(([cat, amt]) => ({ cat, amt: r2(amt) })).sort((x, y) => y.amt - x.amt);
}
export function spendingByVendor(D, a, b) {
  const m = new Map();
  for (const x of inRange(D.expense, a, b)) { const k = (x.vendor || '(no name)').trim(), key = k.toLowerCase(); const v = m.get(key) || { name: k, amt: 0, count: 0 }; v.amt += +x.amount || 0; v.count++; m.set(key, v) }
  return [...m.values()].map(v => ({ ...v, amt: r2(v.amt) })).sort((x, y) => y.amt - x.amt);
}
export function incomeByClient(D, a, b) {
  const m = new Map();
  for (const x of inRange(paidIncome(D.income), a, b)) { const k = (x.client || '(no name)').trim(), key = k.toLowerCase(); const v = m.get(key) || { name: k, amt: 0, count: 0 }; v.amt += incAmt(x); v.count++; m.set(key, v) }
  return [...m.values()].map(v => ({ ...v, amt: r2(v.amt) })).sort((x, y) => y.amt - x.amt);
}

// ---------- estimated tax: the IRS's four payment periods (not equal quarters) ----------
// due dates move to the next weekday when they land on a weekend (federal holidays not included)
// (Martin Luther King Jr. Day, the third Monday of January, is skipped too, since it can touch the January due date)
const isMLK = s => { const d = dateObj(s); return d.getMonth() === 0 && d.getDay() === 1 && d.getDate() >= 15 && d.getDate() <= 21 };
export function nextWeekday(s) { let d = s; while ([0, 6].includes(dateObj(d).getDay()) || isMLK(d)) d = addDays(d, 1); return d }
export function taxPeriods(y) {
  return [
    { q: 1, label: 'Jan – Mar', start: `${y}-01-01`, end: `${y}-03-31`, due: nextWeekday(`${y}-04-15`) },
    { q: 2, label: 'Apr – May', start: `${y}-04-01`, end: `${y}-05-31`, due: nextWeekday(`${y}-06-15`) },
    { q: 3, label: 'Jun – Aug', start: `${y}-06-01`, end: `${y}-08-31`, due: nextWeekday(`${y}-09-15`) },
    { q: 4, label: 'Sep – Dec', start: `${y}-09-01`, end: `${y}-12-31`, due: nextWeekday(`${y + 1}-01-15`) },
  ];
}
// self-employment tax: 15.3% of 92.35% of net profit, only owed at $400 or more for the year
export const seTax = net => net >= 400 ? r2(net * 0.9235 * 0.153) : 0;
export function taxQuarters(D, y, today = todayStr()) {
  const pct = (+D.settings.setAside || 0) / 100;
  return taxPeriods(y).map(p => {
    const t = totalsBetween(D, p.start, p.end);
    const paid = r2((D.taxpay || []).filter(x => +x.year === y && +x.q === p.q).reduce((s, x) => s + (+x.amount || 0), 0));
    const suggested = r2(Math.max(0, t.profit) * pct);
    const left = r2(Math.max(0, suggested - paid));
    const status = paid > 0 && left === 0 ? 'paid' : today > p.due ? (suggested > 0 ? 'late' : 'none') : today < p.start ? 'future' : 'open';
    return { ...p, profit: t.profit, suggested, paid, left, status, daysLeft: daysBetween(today, p.due) };
  });
}
// the next tax payment worth reminding her about
export function nextTaxDue(D, today = todayStr()) {
  const y = yearOf(today);
  const all = [...taxQuarters(D, y - 1, today), ...taxQuarters(D, y, today)];
  return all.find(q => q.left > 0 && (q.status === 'late' || (q.status === 'open' && q.end < today) || (q.daysLeft <= 45 && q.daysLeft >= 0))) || null;
}

// Schedule C view of the year
export function schedule(D, y) {
  const t = totals(D, y), amt = {}, other = {}; let mealsFull = 0;
  for (const x of inYear(D.expense, y)) {
    const c = CAT[x.cat] || CAT.other;
    amt[c[2]] = (amt[c[2]] || 0) + deductible(x);
    if (c[2] === '27a') other[c[1]] = (other[c[1]] || 0) + (+x.amount || 0);
    if (x.cat === 'meals') mealsFull += +x.amount || 0;
  }
  amt['9'] = t.mi;
  const lines = LINES.map(([line, name]) => ({ line, name, amt: r2(amt[line] || 0) }));
  const total = r2(lines.reduce((a, l) => a + l.amt, 0)), net = r2(t.inc - total);
  return { t, lines, other, mealsFull: r2(mealsFull), total, net, se: seTax(net) };
}
export function quarters(D, y) { return taxPeriods(y).map(p => totalsBetween(D, p.start, p.end).profit) }

// ---------- clients ----------
export const clientKey = name => String(name || '').trim().toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export function clients(D) {
  const m = new Map();
  for (const x of D.income) {
    const k = (x.client || '').trim(); if (!k) continue;
    const key = clientKey(k);
    const c = m.get(key) || { key, name: k, visits: 0, total: 0, last: '', first: '9999', owed: 0 };
    c.visits++; if (isPaid(x)) c.total += incAmt(x); else c.owed += +x.amount || 0;
    if (x.date > c.last) { c.last = x.date; c.name = k } if (x.date < c.first) c.first = x.date;
    m.set(key, c);
  }
  for (const d of D.clients || []) if (d.id && !m.has(d.id) && d.name) m.set(d.id, { key: d.id, name: d.name, visits: 0, total: 0, last: '', first: '', owed: 0 });
  return [...m.values()].map(c => ({ ...c, total: r2(c.total), owed: r2(c.owed) })).sort((a, b) => b.last.localeCompare(a.last));
}

// ---------- monthly bills: which expenses are due to be added ----------
// each one gets a fixed id, so two devices adding the same month write the same record
export function dueBills(bills, expenses, today = todayStr()) {
  const have = new Set(expenses.map(x => x.id)), out = [];
  for (const b of bills || []) {
    if (!b.active || !(+b.amount > 0) || !/^\d{4}-\d{2}/.test(b.start || '')) continue;
    let y = yearOf(b.start), m = monthOf(b.start) + 1;
    const skip = new Set(b.skip || []);
    for (let guard = 0; guard < 60; guard++) {
      const ym = `${y}-${pad(m)}`, day = Math.min(+b.day || 1, lastDayOf(y, m)), date = `${ym}-${pad(day)}`;
      if (date > today) break;
      const id = `bill-${b.id}-${ym}`;
      if (date >= b.start && !have.has(id) && !skip.has(ym)) out.push({ id, date, vendor: b.vendor, cat: b.cat, amount: r2(b.amount), method: b.method || 'Bank transfer', receipt: true, photo: false, note: 'Monthly bill', billId: b.id, ts: Date.now() });
      if (++m > 12) { m = 1; y++ }
    }
  }
  return out;
}

// ---------- gift certificates and packages ----------
export function giftLeft(g) {
  const used = (g.used || []);
  return g.kind === 'package' ? Math.max(0, (+g.sessions || 0) - used.length) : r2(Math.max(0, (+g.value || 0) - used.reduce((s, u) => s + (+u.amount || 0), 0)));
}
export function giftSummary(D) {
  const open = (D.gifts || []).filter(g => giftLeft(g) > 0 && !g.closed);
  const owedGift = r2(open.filter(g => g.kind !== 'package').reduce((s, g) => s + giftLeft(g), 0));
  const owedSessions = open.filter(g => g.kind === 'package').reduce((s, g) => s + giftLeft(g), 0);
  return { open, owedGift, owedSessions };
}

// ---------- trips she makes often, for one-tap logging ----------
export function frequentTrips(D, n = 6) {
  const m = new Map();
  for (const x of D.trip) { const k = (x.purpose || '').trim(); if (!k) continue; const key = k.toLowerCase() + '|' + x.miles; const v = m.get(key) || { purpose: k, miles: +x.miles, count: 0, last: '' }; v.count++; if (x.date > v.last) v.last = x.date; m.set(key, v) }
  return [...m.values()].filter(v => v.count >= 2 || m.size <= n).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, n);
}

// ---------- CSV ----------
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s };
export const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');
export function entriesCsv(D, y) {
  const R = rate(D.settings, y);
  const rows = [['Type', 'Date', 'Who / where', 'Description', 'Category', 'Schedule C line', 'Amount', 'Tip', 'Payment method', 'Miles', 'Receipt kept', 'Notes']];
  for (const x of inYear(paidIncome(D.income), y).sort(byDate)) rows.push(['Income', x.date, x.client, x.service, 'Gross receipts', '1', (+x.amount || 0).toFixed(2), (+x.tip || 0).toFixed(2), x.method, '', '', x.note]);
  for (const x of inYear(D.expense, y).sort(byDate)) { const c = CAT[x.cat] || CAT.other; rows.push(['Expense', x.date, x.vendor, x.note || '', c[1], c[2], (+x.amount || 0).toFixed(2), '', x.method, '', x.receipt ? 'Yes' : 'No', '']) }
  for (const x of inYear(D.trip, y).sort(byDate)) rows.push(['Mileage', x.date, '', x.purpose, 'Car and truck', '9', ((+x.miles || 0) * R).toFixed(2), '', '', x.miles, '', x.note]);
  return toCsv(rows);
}
export function summaryCsv(D, y) {
  const s = schedule(D, y), rows = [['Schedule C line', 'Description', 'Amount']];
  rows.push(['1', 'Gross receipts', s.t.inc.toFixed(2)]);
  for (const l of s.lines) if (l.amt) rows.push([l.line, l.name, l.amt.toFixed(2)]);
  rows.push(['28', 'Total expenses', s.total.toFixed(2)], ['31', 'Net profit', s.net.toFixed(2)], ['', 'Estimated self-employment tax', s.se.toFixed(2)]);
  return toCsv(rows);
}

// ---------- the same data as branded Excel sheets (see xlsx.js) ----------
export function entriesSheets(D, y, photos, label) {
  const R = rate(D.settings, y), L = label || y, sub = label || `${y} (Jan 1, ${y} – Dec 31, ${y})`, f = x => r2(+x || 0);
  const inc = inYear(paidIncome(D.income), y).sort(byDate), exp = inYear(D.expense, y).sort(byDate), trip = inYear(D.trip, y).sort(byDate);
  return [
    { name: 'Income', title: `Income ${L}`, sub, filter: true, landscape: true, total: { sum: [3, 4] },
      cols: [{ h: 'Date', type: 'date', w: 15 }, { h: 'Client', w: 24 }, { h: 'Service', w: 34 }, { h: 'Amount', type: 'money', w: 14 }, { h: 'Tip', type: 'money', w: 12 }, { h: 'Paid by', w: 16 }, { h: 'Notes', w: 34, wrap: 1 }],
      rows: inc.map(x => [x.date, x.client, x.service, f(x.amount), f(x.tip), x.method, x.note]) },
    { name: 'Expenses', title: `Expenses ${L}`, sub, filter: true, landscape: true, total: { sum: [4] },
      cols: [{ h: 'Date', type: 'date', w: 15 }, { h: 'Paid to', w: 26 }, { h: 'Category', w: 32 }, { h: 'Schedule C line', w: 15 }, { h: 'Amount', type: 'money', w: 14 }, { h: 'Paid with', w: 16 }, { h: 'Receipt kept', w: 13 }, { h: 'Notes', w: 30, wrap: 1 }].concat(photos ? [{ h: 'Photo file (in the receipts folder)', w: 44 }] : []),
      rows: exp.map(x => { const c = CAT[x.cat] || CAT.other; return [x.date, x.vendor, c[1], c[2], f(x.amount), x.method, x.receipt ? 'Yes' : 'No', x.note].concat(photos ? [photos[x.id] || ''] : []) }) },
    { name: 'Mileage', title: `Mileage ${L}`, sub: `${sub} · deducted at ${(R * 100).toFixed(1)}¢ a mile`, filter: true, total: { sum: [2, 3] },
      cols: [{ h: 'Date', type: 'date', w: 15 }, { h: 'Where and why', w: 42 }, { h: 'Miles', type: 'miles', w: 12 }, { h: 'Deduction', type: 'money', w: 14 }, { h: 'Notes', w: 30, wrap: 1 }],
      rows: trip.map(x => [x.date, x.purpose, +x.miles || 0, r2((+x.miles || 0) * R), x.note]) },
  ];
}
export function summarySheet(D, y, label) {
  const s = schedule(D, y), rows = [['1', 'Gross receipts', r2(s.t.inc)]], kinds = ['normal'];
  for (const l of s.lines) if (l.amt) { rows.push([l.line, l.name, r2(l.amt)]); kinds.push('normal') }
  rows.push(['28', 'Total expenses', r2(s.total)], ['31', 'Net profit', r2(s.net)], ['', 'Estimated self-employment tax', r2(s.se)]); kinds.push('total', 'net', 'normal');
  return { name: 'Schedule C', title: `Tax summary ${label || y}`, sub: `Where each number goes on Schedule C, for ${label || y}`, kinds, note: 'These are estimates to help you and your accountant. Your accountant has the final say.',
    cols: [{ h: 'Schedule C line', w: 18 }, { h: 'Description', w: 46 }, { h: 'Amount', type: 'money', w: 18 }], rows };
}

// ---------- clean one entry from a form or a backup file ----------
const S = v => String(v ?? '').slice(0, 200), N = v => r2(parseFloat(v));
export const cleanId = v => String(v ?? '').replace(/[^\w-]/g, '_').slice(0, 120);
export function clean(kind, x, now = Date.now()) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : todayStr();
  const base = { id: cleanId(x.id) || now.toString(36), date: d, note: S(x.note), ts: +x.ts || now };
  if (kind === 'income') {
    const o = { ...base, client: S(x.client), service: S(x.service), amount: N(x.amount), tip: N(x.tip), method: S(x.method) };
    if (x.paid === false) { o.paid = false; o.svcDate = /^\d{4}-\d{2}-\d{2}$/.test(x.svcDate) ? x.svcDate : d } else if (x.svcDate) o.svcDate = S(x.svcDate);
    if (x.giftId) o.giftId = cleanId(x.giftId);
    return o;
  }
  if (kind === 'expense') {
    const o = { ...base, vendor: S(x.vendor), cat: CAT[x.cat] ? x.cat : 'other', amount: N(x.amount), method: S(x.method), receipt: !!x.receipt, photo: !!x.photo };
    if (x.billId) o.billId = cleanId(x.billId); if (x.bankId) o.bankId = cleanId(x.bankId);
    return o;
  }
  return { ...base, purpose: S(x.purpose), miles: N(x.miles) };
}

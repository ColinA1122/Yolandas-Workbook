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
export const LINES = [['8', 'Advertising'], ['9', 'Car and truck (mileage)'], ['10', 'Commissions and fees'], ['11', 'Contract labor'], ['13', 'Depreciation / section 179'], ['15', 'Insurance'], ['17', 'Legal and professional services'], ['18', 'Office expense'], ['20b', 'Rent – other business property'], ['21', 'Repairs and maintenance'], ['22', 'Supplies'], ['23', 'Taxes and licenses'], ['24a', 'Travel'], ['24b', 'Deductible meals (50%)'], ['25', 'Utilities'], ['27a', 'Other expenses']];
export const PAY_IN = ['Cash', 'Card', 'Venmo', 'Zelle', 'Apple Pay', 'Check', 'Gift certificate', 'Other'];
export const PAY_OUT = ['Debit card', 'Credit card', 'Cash', 'Check', 'Bank transfer', 'Other'];
export const SERVICES = ['60-minute massage', '90-minute massage', '30-minute massage', 'Chair massage', 'Hot stone massage', 'Gift certificate sold', 'Package of sessions'];
// IRS business standard mileage rates (dollars per mile). 2026: 72.5¢ (Notice 2026-10). She can override any year in Settings.
export const KNOWN_RATES = { 2024: 0.67, 2025: 0.70, 2026: 0.725 };
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const r2 = n => Math.round((+n || 0) * 100) / 100;
export const pad = n => String(n).padStart(2, '0');
export const todayStr = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const monthOf = s => parseInt(String(s).slice(5, 7), 10) - 1;
export const yearOf = s => parseInt(String(s).slice(0, 4), 10);

export function rate(settings, y) {
  const r = { ...KNOWN_RATES, ...((settings && settings.rates) || {}) };
  if (r[y] != null && r[y] !== '') return +r[y];
  const ys = Object.keys(r).map(Number).filter(k => k <= y).sort((a, b) => b - a);
  return ys.length ? +r[ys[0]] : 0.725;
}
export const inYear = (list, y) => list.filter(x => String(x.date || '').startsWith(String(y)));
export const incAmt = x => (+x.amount || 0) + (+x.tip || 0);
export const deductible = x => x.cat === 'meals' ? (+x.amount || 0) / 2 : (+x.amount || 0);
export const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || (a.ts || 0) - (b.ts || 0);

export function totals(D, y) {
  const inc = inYear(D.income, y).reduce((a, x) => a + incAmt(x), 0);
  const ex = inYear(D.expense, y);
  const spent = ex.reduce((a, x) => a + (+x.amount || 0), 0), ded = ex.reduce((a, x) => a + deductible(x), 0);
  const miles = inYear(D.trip, y).reduce((a, x) => a + (+x.miles || 0), 0), mi = miles * rate(D.settings, y);
  return { inc: r2(inc), spent: r2(spent), ded: r2(ded), miles: r2(miles), mi: r2(mi), profit: r2(inc - ded - mi), sessions: inYear(D.income, y).length };
}

export function months(D, y) {
  const inc = Array(12).fill(0), out = Array(12).fill(0);
  for (const x of inYear(D.income, y)) inc[monthOf(x.date)] += incAmt(x);
  for (const x of inYear(D.expense, y)) out[monthOf(x.date)] += +x.amount || 0;
  return { inc: inc.map(r2), out: out.map(r2) };
}

export function quarters(D, y) {
  const q = [0, 0, 0, 0], R = rate(D.settings, y), qi = d => Math.floor(monthOf(d) / 3);
  for (const x of inYear(D.income, y)) q[qi(x.date)] += incAmt(x);
  for (const x of inYear(D.expense, y)) q[qi(x.date)] -= deductible(x);
  for (const x of inYear(D.trip, y)) q[qi(x.date)] -= (+x.miles || 0) * R;
  return q.map(r2);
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
  // self-employment tax: 15.3% of 92.35% of net profit, only owed at $400 or more
  const se = net >= 400 ? r2(net * 0.9235 * 0.153) : 0;
  return { t, lines, other, mealsFull: r2(mealsFull), total, net, se };
}

// clients: visits, total paid, last visit (all years)
export function clients(D) {
  const m = new Map();
  for (const x of D.income) {
    const k = (x.client || '').trim(); if (!k) continue;
    const c = m.get(k.toLowerCase()) || { name: k, visits: 0, total: 0, last: '' };
    c.visits++; c.total += incAmt(x); if (x.date > c.last) { c.last = x.date; c.name = k }
    m.set(k.toLowerCase(), c);
  }
  return [...m.values()].map(c => ({ ...c, total: r2(c.total) })).sort((a, b) => b.last.localeCompare(a.last));
}

const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s };
export const toCsv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n');
export function entriesCsv(D, y) {
  const R = rate(D.settings, y);
  const rows = [['Type', 'Date', 'Who / where', 'Description', 'Category', 'Schedule C line', 'Amount', 'Tip', 'Payment method', 'Miles', 'Receipt kept', 'Notes']];
  for (const x of inYear(D.income, y).sort(byDate)) rows.push(['Income', x.date, x.client, x.service, 'Gross receipts', '1', (+x.amount || 0).toFixed(2), (+x.tip || 0).toFixed(2), x.method, '', '', x.note]);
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

// clean one entry from a form or a backup file
export function clean(kind, x, now = Date.now()) {
  const s = v => String(v ?? '').slice(0, 200), n = v => r2(parseFloat(v)), d = /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : todayStr();
  const base = { id: s(x.id).replace(/[^\w-]/g, '') || now.toString(36), date: d, note: s(x.note), ts: +x.ts || now };
  if (kind === 'income') return { ...base, client: s(x.client), service: s(x.service), amount: n(x.amount), tip: n(x.tip), method: s(x.method) };
  if (kind === 'expense') return { ...base, vendor: s(x.vendor), cat: CAT[x.cat] ? x.cat : 'other', amount: n(x.amount), method: s(x.method), receipt: !!x.receipt, photo: !!x.photo };
  return { ...base, purpose: s(x.purpose), miles: n(x.miles) };
}

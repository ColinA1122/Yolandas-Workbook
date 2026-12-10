// Yolanda's Workbook: screens, sign-in and Firebase sync. The math lives in books.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, onSnapshot, setDoc, deleteDoc, getDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
import { firebaseConfig, BOOK } from './config.js';
import * as B from './books.js';

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = n => fmt.format(B.r2(n));
const dt = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1) };
const fdate = s => dt(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fdateY = s => dt(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const KINDS = ['income', 'expense', 'trip'];

// ---------- state ----------
const D = { income: [], expense: [], trip: [], settings: { biz: '', setAside: 25, rates: {} } };
const ui = { view: 'home', year: new Date().getFullYear(), q: '', cat: '', flt: '', incMode: 'list', loaded: 0, user: null };
const meta = {};

// ---------- Firebase ----------
const configured = !/PASTE/.test(firebaseConfig.apiKey);
let auth = null, fdb = null;
if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  fdb = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
}
const ref = (kind, id) => doc(fdb, 'books', BOOK, kind, id);
const bookRef = () => doc(fdb, 'books', BOOK);

function gate(on, msg, showOut) {
  $('#gate').hidden = !on;
  if (msg) $('#gateMsg').textContent = msg;
  $('#signin').hidden = !!showOut;
  $('#signout2').hidden = !showOut;
}
function syncText() {
  const m = Object.values(meta);
  const t = !m.length ? 'Connecting…' : m.some(x => x.hasPendingWrites) ? (m.some(x => x.fromCache) ? 'Saved on this device, will sync when online' : 'Saving…') : m.some(x => x.fromCache) ? 'Offline: showing saved copy' : 'All changes saved';
  $('#sync').textContent = t;
}
let unsubs = [];
function start(user) {
  ui.user = user;
  const fail = e => {
    if (e && e.code === 'permission-denied') gate(true, `${user.email} isn't allowed to open these books. Sign in with the account that was set up for them.`, true);
    else toast('Could not load your books: ' + (e && (e.code || e.message)));
  };
  unsubs.push(onSnapshot(bookRef(), { includeMetadataChanges: true }, s => {
    meta.book = s.metadata; if (s.exists()) D.settings = { ...D.settings, ...s.data() }; render();
  }, fail));
  for (const k of KINDS) unsubs.push(onSnapshot(collection(fdb, 'books', BOOK, k), { includeMetadataChanges: true }, s => {
    meta[k] = s.metadata; D[k] = s.docs.map(d => ({ ...d.data(), id: d.id })); ui.loaded |= 1 << KINDS.indexOf(k); render();
  }, fail));
}
function stop() { for (const u of unsubs) u(); unsubs = []; for (const k in meta) delete meta[k]; KINDS.forEach(k => D[k] = []); ui.loaded = 0 }

const saveErr = e => toast('That change could not be saved: ' + (e && (e.code || e.message)));
function put(kind, item) {
  const i = D[kind].findIndex(x => x.id === item.id); if (i >= 0) D[kind][i] = item; else D[kind].push(item);
  render(); setDoc(ref(kind, item.id), item).catch(saveErr);
}
function remove(kind, id) {
  const item = D[kind].find(x => x.id === id); if (!item) return;
  D[kind] = D[kind].filter(x => x.id !== id); render();
  deleteDoc(ref(kind, id)).catch(saveErr);
  if (kind === 'expense' && item.photo) deleteDoc(ref('receipts', id)).catch(() => { });
  toast('Deleted.', () => put(kind, item));
}
function putSettings() { render(); setDoc(bookRef(), { ...D.settings }, { merge: true }).catch(saveErr) }

// ---------- toast ----------
let toastT;
function toast(msg, undo) {
  const t = $('#toast'); $('#toastTxt').textContent = msg; const b = $('#toastBtn');
  b.hidden = !undo; b.onclick = () => { t.hidden = true; undo && undo() };
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 8000 : 4500);
}

// ---------- files out ----------
async function sendFile(name, text, type) {
  const file = new File([text], name, { type });
  // iPhone: the share sheet lets her save to Files, email or AirDrop it
  if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ files: [file], title: name }); return } catch (e) { if (e.name === 'AbortError') return }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fileBase = () => (D.settings.biz || "Yolanda's Workbook").replace(/[^\w -]/g, '').trim();

// ---------- receipt photos ----------
// shrinks a photo to a JPEG under ~800 KB so it fits in one Firestore document
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file is not a photo I can read.')); i.src = url });
    let max = 1600;
    for (let tries = 0; tries < 6; tries++) {
      const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.72, 0.6, 0.48]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 800000) return d }
      max = Math.round(max * 0.75);
    }
    throw new Error('That photo is too large.');
  } finally { URL.revokeObjectURL(url) }
}
async function showReceipt(id) {
  openSheet(`<h3>Receipt</h3><div class="receipt" id="rcp"><p class="empty">Loading the photo…</p></div><div class="fbtn"><button type="button" class="btn" data-a="close">Close</button></div>`);
  try {
    const s = await getDoc(ref('receipts', id)); const box = $('#rcp'); if (!box) return;
    const img = s.exists() && s.data().img;
    if (img && /^data:image\/jpeg;base64,/.test(img)) { box.innerHTML = '<img alt="Receipt photo">'; box.querySelector('img').src = img }
    else box.innerHTML = '<p class="empty">No photo was found for this expense.</p>';
  } catch (e) { const box = $('#rcp'); if (box) box.innerHTML = '<p class="empty">The photo could not be loaded. Check the internet connection.</p>' }
}

// ---------- rendering ----------
const T = () => B.totals(D, ui.year);
function years() {
  const s = new Set([new Date().getFullYear(), ui.year]);
  for (const k of KINDS) for (const x of D[k]) { const y = B.yearOf(x.date); if (y) s.add(y) }
  return [...s].sort((a, b) => b - a);
}
function render() {
  document.title = D.settings.biz ? `${D.settings.biz} · Workbook` : "Yolanda's Workbook";
  $('#bizName').textContent = D.settings.biz || "Yolanda's Workbook";
  syncText();
  $('#yearSel').innerHTML = years().map(y => `<option${y === ui.year ? ' selected' : ''}>${y}</option>`).join('');
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = a.dataset.nav === ui.view || (a.dataset.nav === 'more' && ['trip', 'tax', 'settings', 'more'].includes(ui.view) && a.closest('.bnav'));
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  }
  const v = $('#view');
  if (ui.loaded !== 7) { v.innerHTML = '<p class="empty">Opening your books…</p>'; return }
  v.innerHTML = (VIEWS[ui.view] || home)();
  // phone tables: give each cell its column name so rows read as little cards
  for (const tb of v.querySelectorAll('table.stack')) { const hd = [...tb.rows[0].cells].map(c => c.textContent); for (const tr of tb.querySelectorAll('tbody tr, tfoot tr')) { let i = 0; for (const c of tr.cells) { c.dataset.l = hd[i] || ''; i += c.colSpan } } }
  if (refocus) { refocus = false; const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length) } }
}
let refocus = false;

function home() {
  const t = T(), y = ui.year, now = new Date(), M = B.months(D, y), mx = Math.max(1, ...M.inc, ...M.out), pct = +D.settings.setAside || 0;
  const rows = B.MONTHS.map((m, i) => `<div class="mo${y === now.getFullYear() && i === now.getMonth() ? ' cur' : ''}"><span class="m">${m}</span><div class="bars"><div class="bar1" style="width:${M.inc[i] / mx * 100}%"></div><div class="bar1 o" style="width:${M.out[i] / mx * 100}%"></div></div><div class="vv"><b class="pos">${money(M.inc[i])}</b><br>${money(M.out[i])}</div></div>`).join('');
  const all = [
    ...B.inYear(D.income, y).map(x => ({ d: x.date, ts: x.ts, w: x.client || 'Client', s: x.service || 'Session', a: B.incAmt(x), k: 1 })),
    ...B.inYear(D.expense, y).map(x => ({ d: x.date, ts: x.ts, w: x.vendor || 'Expense', s: (B.CAT[x.cat] || B.CAT.other)[1], a: +x.amount || 0, k: -1 })),
    ...B.inYear(D.trip, y).map(x => ({ d: x.date, ts: x.ts, w: x.purpose || 'Business trip', s: plural(+x.miles || 0, 'mile'), a: null, k: 0 }))]
    .sort((a, b) => String(b.d).localeCompare(String(a.d)) || (b.ts || 0) - (a.ts || 0)).slice(0, 8);
  const noRec = B.inYear(D.expense, y).filter(x => !x.receipt).length;
  return `<section class="hero">
    <div class="tot">
      <div class="t big"><div class="k">Profit so far in ${y}</div><div class="v">${money(t.profit)}</div><div class="s">${t.profit > 0 && pct ? `Set aside about ${money(t.profit * pct / 100)} for taxes (${pct}%)` : 'After expenses and mileage'}</div></div>
      <div class="t"><div class="k">Money in</div><div class="v">${money(t.inc)}</div></div>
      <div class="t"><div class="k">Expenses</div><div class="v">${money(t.spent)}</div></div>
      <div class="t"><div class="k">Mileage deduction</div><div class="v">${money(t.mi)}</div></div>
    </div>
    <div class="acts"><button class="bigb" data-new="income">+ Record a session</button><button class="bigb alt" data-new="expense">+ Add an expense</button><button class="bigb alt" data-new="trip">+ Log a business trip</button></div>
  </section>
  <div class="grid2"><section><h2>${y} month by month</h2><p class="lead">Money in compared with money spent each month.</p>
    <div class="key"><span><i style="background:var(--lav)"></i>Money in</span><span><i style="background:var(--coral)"></i>Expenses</span></div>${rows}</section>
  <section><h2>Recent activity</h2><p class="lead">${plural(t.sessions, 'session')} recorded in ${y}${t.sessions ? `, averaging ${money(t.inc / t.sessions)} each` : ''}.</p>
    <div class="card">${all.length ? all.map(a => `<div class="act"><div><div>${esc(a.w)}</div><div class="w">${fdate(a.d)} · ${esc(a.s)}</div></div><div class="a ${a.k > 0 ? 'pos' : a.k < 0 ? 'neg' : ''}">${a.a == null ? '' : (a.k > 0 ? '+' : '−') + money(a.a)}</div></div>`).join('') : '<p class="empty">Nothing recorded for this year yet. Tap + to add your first session or expense.</p>'}</div>
    ${noRec ? `<div class="note"><b>${plural(noRec, 'expense')} without a receipt.</b> Keep a receipt for anything you deduct; you can snap a photo of it right in the app. <a href="#expense" data-a="noReceipt">Show them</a></div>` : ''}
    <div class="note">Tip: record each session the day it happens, and log card fees from Square or similar apps as an expense.</div></section></div>`;
}

const ops = (k, id) => `<td class="ops"><button class="rb" data-edit="${k}" data-id="${esc(id)}">Edit</button> <button class="rb del" data-del="${k}" data-id="${esc(id)}">Delete</button></td>`;
const match = (x, fs) => !ui.q || fs.some(f => String(x[f] || '').toLowerCase().includes(ui.q.toLowerCase()));
const search = (ph, extra = '') => `<div class="tools"><input id="q" type="search" placeholder="${ph}" value="${esc(ui.q)}" aria-label="Search">${extra}</div>`;

function incomeV() {
  const seg = `<div class="seg" role="group" aria-label="View"><button data-a="incMode" data-m="list" aria-pressed="${ui.incMode === 'list'}">Sessions</button><button data-a="incMode" data-m="clients" aria-pressed="${ui.incMode === 'clients'}">Clients</button></div>`;
  if (ui.incMode === 'clients') {
    const cl = B.clients(D).filter(c => !ui.q || c.name.toLowerCase().includes(ui.q.toLowerCase()));
    return `<h2>Clients</h2><p class="lead">Everyone you've recorded a session for, most recent first.</p>${seg}${search('Search clients')}
    ${cl.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Client</th><th>Last visit</th><th class="num">Visits</th><th class="num">Total paid</th><th></th></tr></thead><tbody>
    ${cl.map(c => `<tr><td>${esc(c.name)}</td><td>${fdateY(c.last)}</td><td class="num">${c.visits}</td><td class="num">${money(c.total)}</td><td class="ops"><button class="rb" data-a="bookAgain" data-c="${esc(c.name)}">Record a session</button></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="empty">${ui.q ? 'No matches.' : 'Clients appear here once you record sessions.'}</p>`}`;
  }
  const l = B.inYear(D.income, ui.year).filter(x => match(x, ['client', 'service', 'method', 'note'])).sort(B.byDate).reverse();
  const tips = l.reduce((a, x) => a + (+x.tip || 0), 0), tot = l.reduce((a, x) => a + B.incAmt(x), 0);
  return `<h2>Sessions &amp; income</h2><p class="lead">Every payment you received in ${ui.year}. Tips count as income too.</p>${seg}
  ${search('Search clients, services, notes')}
  ${l.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Client</th><th>Service</th><th>Paid by</th><th class="num">Amount</th><th class="num">Tip</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.client)}</td><td>${esc(x.service)}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td>${esc(x.method)}</td><td class="num">${money(x.amount)}</td><td class="num">${x.tip ? money(x.tip) : ''}</td>${ops('income', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="4">${plural(l.length, 'payment')} · total ${money(tot)}</td><td></td><td class="num">${money(tips)}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q ? 'No matches.' : 'No sessions recorded for this year yet.'}</p>`}`;
}

function expenseV() {
  const l = B.inYear(D.expense, ui.year).filter(x => match(x, ['vendor', 'note', 'method']) && (!ui.cat || x.cat === ui.cat) && (ui.flt !== 'noreceipt' || !x.receipt)).sort(B.byDate).reverse();
  const by = {}; for (const x of B.inYear(D.expense, ui.year)) by[x.cat] = (by[x.cat] || 0) + (+x.amount || 0);
  const sel = `<select id="catF" aria-label="Category"><option value="">All categories</option>${B.CATS.map(c => `<option value="${c[0]}"${ui.cat === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select><label class="ck"><input type="checkbox" id="nrF"${ui.flt === 'noreceipt' ? ' checked' : ''}> Missing receipt only</label>`;
  return `<h2>Expenses</h2><p class="lead">What you spent on the business in ${ui.year}, sorted into the categories your tax return uses.</p>
  <div class="chips">${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, a]) => `<span class="chip">${esc((B.CAT[k] || B.CAT.other)[1].replace(/ \(.*\)/, ''))}<b>${money(a)}</b></span>`).join('')}</div>
  ${search('Search store, vendor, notes', sel)}
  ${l.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Paid to</th><th>Category</th><th>Receipt</th><th class="num">Amount</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.vendor)}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td>${esc((B.CAT[x.cat] || B.CAT.other)[1])}</td><td>${x.photo ? `<button class="rb" data-a="photo" data-id="${esc(x.id)}">See photo</button>` : x.receipt ? 'Kept' : '<span class="neg">Missing</span>'}</td><td class="num">${money(x.amount)}</td>${ops('expense', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="4">${plural(l.length, 'expense')}</td><td class="num">${money(l.reduce((a, x) => a + (+x.amount || 0), 0))}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q || ui.cat || ui.flt ? 'No matches.' : 'No expenses recorded for this year yet.'}</p>`}`;
}

function tripV() {
  const r = B.rate(D.settings, ui.year), l = B.inYear(D.trip, ui.year).filter(x => match(x, ['purpose', 'note'])).sort(B.byDate).reverse(), mi = l.reduce((a, x) => a + (+x.miles || 0), 0);
  return `<h2>Mileage</h2><p class="lead">Business driving in ${ui.year}: trips to clients' homes, events, supply runs and classes. Deducted at ${(r * 100).toFixed(1)}¢ a mile, the IRS standard rate (you can change it in Settings).</p>
  <div class="tools"><button class="btn" data-new="trip">+ Log a business trip</button></div>
  ${search('Search trips')}
  ${l.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Where and why</th><th class="num">Miles</th><th class="num">Deduction</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.purpose)}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td class="num">${(+x.miles || 0).toLocaleString()}</td><td class="num">${money((+x.miles || 0) * r)}</td>${ops('trip', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="2">${plural(l.length, 'trip')}</td><td class="num">${B.r2(mi).toLocaleString()}</td><td class="num">${money(mi * r)}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q ? 'No matches.' : 'No trips logged yet. Driving from home to a client counts; a regular commute to the same studio usually does not.'}</p>`}
  <div class="note">The IRS expects a record made at the time: date, where you went, why, and the miles. Logging each trip here is that record.</div>`;
}

function taxV() {
  const y = ui.year, s = B.schedule(D, y), q = B.quarters(D, y), pct = +D.settings.setAside || 0;
  return `<h2>Tax summary for ${y}</h2><p class="lead">Your numbers arranged like Schedule C (Profit or Loss From Business), ready for your accountant or tax software.</p>
  <div class="grid2" style="margin-top:0"><div class="scroll"><table class="sch"><thead><tr><th>Line</th><th>Item</th><th class="num">Amount</th></tr></thead><tbody>
  <tr><td>1</td><td>Gross receipts (sessions and tips)</td><td class="num">${money(s.t.inc)}</td></tr>
  ${s.lines.filter(l => l.amt).map(l => `<tr><td>${l.line}</td><td>${esc(l.name)}${l.line === '9' ? `<div class="hint">${s.t.miles.toLocaleString()} miles × ${(B.rate(D.settings, y) * 100).toFixed(1)}¢</div>` : ''}${l.line === '24b' ? `<div class="hint">50% of ${money(s.mealsFull)} spent</div>` : ''}${l.line === '13' ? '<div class="hint">Ask your accountant whether to deduct equipment all at once or over several years</div>' : ''}</td><td class="num">${money(l.amt)}</td></tr>${l.line === '27a' ? Object.entries(s.other).map(([k, a]) => `<tr class="sub"><td></td><td>${esc(k)}</td><td class="num">${money(a)}</td></tr>`).join('') : ''}`).join('')}
  <tr class="sum"><td>28</td><td>Total expenses</td><td class="num">${money(s.total)}</td></tr>
  <tr class="sum"><td>31</td><td>Net profit</td><td class="num">${money(s.net)}</td></tr>
  </tbody></table></div>
  <div><div class="card"><h3 style="font-size:19px;margin-bottom:8px">Planning for the tax bill</h3>
    <div class="act"><span>Estimated self-employment tax</span><b class="num">${money(s.se)}</b></div>
    <div class="act"><span>Your set-aside goal (${pct}% of profit)</span><b class="num">${money(Math.max(0, s.net) * pct / 100)}</b></div>
    <p class="hint">Self-employment tax is about 15.3% of 92.35% of profit. Income tax comes on top and depends on your whole return. Estimated payments are usually due in mid-April, June, September and January.</p>
    <h3 style="font-size:17px;margin:14px 0 4px">Profit by quarter</h3>${q.map((v, i) => `<div class="act"><span>Q${i + 1} (${B.MONTHS[i * 3]}–${B.MONTHS[i * 3 + 2]})</span><b class="num">${money(v)}</b></div>`).join('')}</div>
    <div class="tools" style="margin-top:16px"><button class="btn" data-a="dlEntries">Export all ${y} entries</button><button class="btn ghost" data-a="dlSummary">Export this summary</button></div>
    <p class="hint">Exports are spreadsheet (CSV) files that open in Excel, Numbers or Google Sheets. This is an organizer, not tax advice; have a tax professional review the return, especially equipment, a home treatment room and health insurance.</p></div></div>`;
}

function settingsV() {
  const y = ui.year;
  return `<h2>Settings</h2><p class="lead">Set these once. Everything else happens on the other screens.</p><div class="grid2" style="margin-top:0"><form class="set" id="setF">
  <label>Business name<input id="sBiz" value="${esc(D.settings.biz)}" placeholder="e.g. Healing Hands Massage" maxlength="60"></label>
  <label>Set aside for taxes (% of profit)<input id="sPct" type="number" inputmode="numeric" min="0" max="60" step="1" value="${esc(D.settings.setAside)}"><span class="hint">25–30% is a common rule of thumb for a sole proprietor; your accountant can suggest a better number.</span></label>
  <label>Mileage rate for ${y} (dollars per mile)<input id="sRate" type="number" inputmode="decimal" min="0" max="5" step="0.005" value="${B.rate(D.settings, y)}"><span class="hint">The IRS rate is 72.5¢ for 2026 and 70¢ for 2025. It is announced each December for the coming year.</span></label>
  <div><button class="btn" type="submit">Save settings</button></div></form>
  <div><div class="card"><h3 style="font-size:19px;margin-bottom:6px">Backup</h3>
    <p class="hint" style="margin-top:0">Your books are saved online and sync between your phone and computer. A backup file is an extra copy to keep somewhere safe (receipt photos aren't included).</p>
    <div class="tools"><button class="btn" data-a="backup">Download a backup</button><label class="btn ghost" style="display:inline-grid;place-items:center">Restore a backup<input type="file" id="restore" accept=".json,application/json" hidden></label></div>
    <p class="hint">Restoring adds the entries in the file and updates matching ones; it never deletes anything.</p></div>
  <div class="card" style="margin-top:16px"><h3 style="font-size:19px;margin-bottom:6px">Account</h3><p class="hint" style="margin-top:0">Signed in as ${esc(ui.user && ui.user.email)}</p><button class="btn ghost" data-a="signout">Sign out</button></div>
  <div class="card" style="margin-top:16px"><h3 style="font-size:19px;margin-bottom:6px">Put it on your home screen</h3><p class="hint" style="margin-top:0"><b>iPhone:</b> open this page in Safari, tap the Share button, then <b>Add to Home Screen</b>.<br><b>Computer:</b> in Chrome or Edge, click the install icon at the right end of the address bar.</p></div></div></div>`;
}

function moreV() {
  return `<h2>More</h2><p class="lead">Mileage, your tax summary, and settings.</p><div class="more">
  <a href="#trip">Mileage<span>${money(T().mi)} deduction</span></a>
  <a href="#tax">Taxes<span>Schedule C summary &amp; export</span></a>
  <a href="#settings">Settings &amp; backup<span>Name, rates, backup</span></a></div>`;
}
const VIEWS = { home, income: incomeV, expense: expenseV, trip: tripV, tax: taxV, settings: settingsV, more: moreV };

// ---------- forms ----------
const uniq = a => [...new Set(a.filter(Boolean))];
const opt = (list, v) => list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
const field = (id, label, input) => `<div class="fr"><label for="${id}">${label}</label>${input}</div>`;
function openSheet(html) { const f = $('#form'); f.innerHTML = html; f.onsubmit = e => e.preventDefault(); $('#modal').hidden = false }
function closeSheet() { $('#modal').hidden = true; pendingPhoto = null }
let pendingPhoto = null;

function openForm(kind, item, preset = {}) {
  const x = item || preset, isNew = !item;
  let body = '';
  if (kind === 'income') {
    body = field('fDate', 'Date', `<input id="fDate" type="date" value="${esc(x.date || B.todayStr())}" required>`) +
      field('fClient', 'Client name', `<input id="fClient" list="lClient" value="${esc(x.client)}" autocomplete="off" placeholder="Start typing a name"><datalist id="lClient">${opt(uniq(D.income.map(i => i.client)).sort(), '')}</datalist>`) +
      field('fService', 'Service', `<input id="fService" list="lServ" value="${esc(x.service)}" autocomplete="off" placeholder="e.g. 60-minute massage"><datalist id="lServ">${opt(uniq([...D.income.map(i => i.service), ...B.SERVICES]), '')}</datalist>`) +
      `<div class="two">${field('fAmt', 'Amount paid ($)', `<input id="fAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount ?? ''}">`)}${field('fTip', 'Tip ($)', `<input id="fTip" type="number" inputmode="decimal" min="0" step="0.01" value="${x.tip || ''}" placeholder="0">`)}</div>` +
      field('fMethod', 'Paid by', `<select id="fMethod">${opt(B.PAY_IN, x.method || 'Card')}</select>`) +
      field('fNote', 'Note (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  } else if (kind === 'expense') {
    body = field('fDate', 'Date', `<input id="fDate" type="date" value="${esc(x.date || B.todayStr())}" required>`) +
      field('fVendor', 'Paid to (store or company)', `<input id="fVendor" list="lVen" value="${esc(x.vendor)}" autocomplete="off" placeholder="e.g. Massage Warehouse"><datalist id="lVen">${opt(uniq(D.expense.map(i => i.vendor)).sort(), '')}</datalist>`) +
      field('fCat', 'Category', `<select id="fCat">${B.CATS.map(c => `<option value="${c[0]}"${(x.cat || 'supplies') === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`) +
      `<div class="two">${field('fAmt', 'Amount ($)', `<input id="fAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount ?? ''}">`)}${field('fMethod', 'Paid with', `<select id="fMethod">${opt(B.PAY_OUT, x.method || 'Debit card')}</select>`)}</div>` +
      `<div class="fr"><label>Receipt</label><div class="photo"><span id="phPrev">${x.photo ? '<span class="hint">Photo saved</span>' : ''}</span><label class="btn ghost">${x.photo ? 'Replace photo' : 'Take or choose a photo'}<input type="file" id="fPhoto" accept="image/*" hidden></label></div>
       <label class="ck"><input type="checkbox" id="fRec"${x.receipt || isNew ? ' checked' : ''}> I have kept the receipt</label></div>` +
      field('fNote', 'What was it for? (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  } else {
    body = field('fDate', 'Date', `<input id="fDate" type="date" value="${esc(x.date || B.todayStr())}" required>`) +
      field('fPurpose', 'Where and why', `<input id="fPurpose" list="lPur" value="${esc(x.purpose)}" autocomplete="off" placeholder="e.g. Home visit – Smith, Oak St"><datalist id="lPur">${opt(uniq(D.trip.map(i => i.purpose)).slice(-30), '')}</datalist>`) +
      field('fMiles', 'Miles (round trip)', `<input id="fMiles" type="number" inputmode="decimal" min="0" step="0.1" value="${x.miles ?? ''}">`) +
      field('fNote', 'Note (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  }
  const title = { income: isNew ? 'Record a session' : 'Edit session', expense: isNew ? 'Add an expense' : 'Edit expense', trip: isNew ? 'Log a business trip' : 'Edit trip' }[kind];
  openSheet(`<h3>${title}</h3>${body}<div class="err" id="fErr" role="alert"></div><div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button><button class="btn" type="submit" id="fSave">Save</button></div>`);
  if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => ($('#fClient') || $('#fVendor') || $('#fPurpose')).focus(), 30);
  if (kind === 'income') $('#fService').onchange = () => { if (!$('#fAmt').value) { const last = [...D.income].sort(B.byDate).reverse().find(i => i.service === $('#fService').value); if (last) $('#fAmt').value = last.amount } };
  if (kind === 'expense') {
    $('#fVendor').onchange = () => { const last = [...D.expense].sort(B.byDate).reverse().find(i => i.vendor === $('#fVendor').value); if (last && isNew) $('#fCat').value = last.cat };
    $('#fPhoto').onchange = async e => {
      const f = e.target.files[0]; if (!f) return; $('#phPrev').innerHTML = '<span class="hint">Preparing photo…</span>'; $('#fSave').disabled = true;
      try { pendingPhoto = await shrink(f); $('#phPrev').innerHTML = '<img alt="Receipt photo">'; $('#phPrev img').src = pendingPhoto; $('#fRec').checked = true }
      catch (err) { pendingPhoto = null; $('#phPrev').innerHTML = `<span class="neg hint">${esc(err.message)}</span>` }
      finally { if ($('#fSave')) $('#fSave').disabled = false }
    };
  }
  $('#form').onsubmit = e => {
    e.preventDefault(); const g = id => ($(id) ? $(id).value.trim() : ''), n = id => parseFloat(g(id)), err = m => { $('#fErr').textContent = m };
    const date = g('#fDate'); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err('Please choose a date.');
    let it;
    if (kind === 'income') { if (g('#fAmt') === '' || !(n('#fAmt') >= 0)) return err('Please enter the amount paid.'); it = { client: g('#fClient'), service: g('#fService'), amount: n('#fAmt'), tip: n('#fTip') || 0, method: g('#fMethod'), note: g('#fNote') } }
    else if (kind === 'expense') { if (!(n('#fAmt') > 0)) return err('Please enter the amount.'); it = { vendor: g('#fVendor'), cat: g('#fCat'), amount: n('#fAmt'), method: g('#fMethod'), receipt: $('#fRec').checked, photo: !!(x.photo || pendingPhoto), note: g('#fNote') } }
    else { if (!(n('#fMiles') > 0)) return err('Please enter the miles driven.'); it = { purpose: g('#fPurpose'), miles: n('#fMiles'), note: g('#fNote') } }
    const full = B.clean(kind, { ...it, date, id: (item && item.id) || newId(), ts: (item && item.ts) || Date.now() });
    if (kind === 'expense' && pendingPhoto) setDoc(ref('receipts', full.id), { img: pendingPhoto, ts: Date.now() }).catch(saveErr);
    closeSheet(); if (B.yearOf(date) !== ui.year) ui.year = B.yearOf(date);
    put(kind, full); toast(isNew ? 'Saved.' : 'Changes saved.');
  };
}

// ---------- actions ----------
const A = {
  close: closeSheet,
  addMenu: () => openSheet(`<h3>What would you like to add?</h3><div class="pick"><button type="button" class="bigb" data-new="income">Record a session</button><button type="button" class="bigb alt" data-new="expense">Add an expense</button><button type="button" class="bigb alt" data-new="trip">Log a business trip</button></div><div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button></div>`),
  incMode: b => { ui.incMode = b.dataset.m; ui.q = ''; render() },
  bookAgain: b => { const last = [...D.income].sort(B.byDate).reverse().find(i => i.client === b.dataset.c) || {}; openForm('income', null, { client: b.dataset.c, service: last.service, amount: last.amount, method: last.method }) },
  noReceipt: (b, e) => { e.preventDefault(); ui.flt = 'noreceipt'; ui.cat = ''; ui.q = ''; go('expense') },
  photo: b => showReceipt(b.dataset.id),
  dlEntries: () => sendFile(`${fileBase()} ${ui.year} entries.csv`, B.entriesCsv(D, ui.year), 'text/csv'),
  dlSummary: () => sendFile(`${fileBase()} ${ui.year} tax summary.csv`, B.summaryCsv(D, ui.year), 'text/csv'),
  backup: () => sendFile(`${fileBase()} backup ${B.todayStr()}.json`, JSON.stringify({ app: 'yolandas-workbook', version: 1, saved: B.todayStr(), income: D.income, expense: D.expense, trip: D.trip, settings: D.settings }, null, 1), 'application/json'),
  signout: () => { stop(); signOut(auth) },
};
async function restore(file) {
  let j; try { j = JSON.parse(await file.text()) } catch (e) { return toast('That file is not a backup from this app.') }
  const ops = [];
  for (const k of KINDS) for (const x of (Array.isArray(j[k]) ? j[k] : [])) if (x && typeof x === 'object' && x.id && x.date) ops.push([k, B.clean(k, x)]);
  if (!ops.length && !j.settings) return toast('That file is not a backup from this app.');
  for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(fdb); for (const [k, x] of ops.slice(i, i + 400)) b.set(ref(k, x.id), x); await b.commit().catch(saveErr) }
  if (j.settings && typeof j.settings === 'object') { const s = j.settings; D.settings = { ...D.settings, biz: String(s.biz || D.settings.biz || '').slice(0, 60), setAside: +s.setAside || D.settings.setAside, rates: { ...(D.settings.rates || {}), ...(s.rates || {}) } }; putSettings() }
  toast(`Restored ${plural(ops.length, 'entry').replace('entrys', 'entries')}.`);
}

function go(view) { if (location.hash !== '#' + view) location.hash = view; else route() }
function route() {
  const v = location.hash.slice(1) || 'home';
  if (v !== ui.view) { if (!(v === 'expense' && ui.flt)) { ui.q = ''; ui.cat = ''; ui.flt = '' } }
  ui.view = VIEWS[v] ? v : 'home'; closeSheet(); render(); window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

document.addEventListener('click', e => {
  const b = e.target.closest('button,a'); if (!b) return;
  if (b.dataset.new) { e.preventDefault(); return openForm(b.dataset.new) }
  if (b.dataset.edit) { const it = D[b.dataset.edit].find(x => x.id === b.dataset.id); if (it) openForm(b.dataset.edit, it); return }
  if (b.dataset.del) return remove(b.dataset.del, b.dataset.id);
  if (b.dataset.a && A[b.dataset.a]) A[b.dataset.a](b, e);
});
document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; refocus = true; render() } });
document.addEventListener('change', e => {
  const id = e.target.id;
  if (id === 'catF') { ui.cat = e.target.value; render() }
  else if (id === 'nrF') { ui.flt = e.target.checked ? 'noreceipt' : ''; render() }
  else if (id === 'yearSel') { ui.year = parseInt(e.target.value, 10); render() }
  else if (id === 'restore' && e.target.files[0]) restore(e.target.files[0]);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'setF') return; e.preventDefault();
  const r = parseFloat($('#sRate').value);
  D.settings = { ...D.settings, biz: $('#sBiz').value.trim().slice(0, 60), setAside: Math.max(0, Math.min(60, parseFloat($('#sPct').value) || 0)), rates: { ...(D.settings.rates || {}), ...(r >= 0 ? { [ui.year]: r } : {}) } };
  putSettings(); toast('Settings saved.');
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeSheet() });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeSheet() });

// ---------- sign-in ----------
$('#signin').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p) }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) return signInWithRedirect(auth, p);
    if (e.code !== 'auth/popup-closed-by-user') gate(true, 'Sign-in did not finish: ' + (e.code || e.message));
  }
};
$('#signout2').onclick = () => { stop(); signOut(auth); gate(true, 'Sign in with your Google account to open your books.') };

route();
if (!configured) gate(true, 'Almost ready: this app still needs its Firebase settings (config.js).');
else {
  getRedirectResult(auth).catch(e => gate(true, 'Sign-in did not finish: ' + (e.code || e.message)));
  onAuthStateChanged(auth, u => { if (u) { gate(false); stop(); start(u) } else { stop(); gate(true, 'Sign in with your Google account to open your books. They stay in sync on your phone and computer.') } });
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });

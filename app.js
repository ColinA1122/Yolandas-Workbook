// Yolanda's Workbook: screens, sign-in and Firebase sync. The math lives in books.js, the bank in bank.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut, reauthenticateWithPopup } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, onSnapshot, setDoc, deleteDoc, getDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
import { firebaseConfig, BOOK } from './config.js';
import * as B from './books.js';
import * as K from './bank.js';
import * as G from './giftcard.js';
import * as RC from './receipt.js';
import * as DR from './drive.js';
import * as XL from './xlsx.js';
import * as H from './help.js';
import * as BA from './batch.js';
import * as IV from './invoice.js';

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = n => fmt.format(B.r2(n));
const dt = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1) };
const fdate = s => s ? dt(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
const fdateY = s => s ? dt(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const fdateL = s => s ? dt(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : '';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, w, ws) => `${n} ${n === 1 ? w : (ws || w + 's')}`;
const today = () => B.todayStr();
const KINDS = ['income', 'expense', 'trip', 'clients', 'bills', 'taxpay', 'gifts', 'bank', 'invoices'];

// ---------- state ----------
const D = { settings: { biz: '', setAside: 25, rates: {}, services: [], rules: {} } };
for (const k of KINDS) D[k] = [];
// tiles or list, remembered per page on this device
const LAY_DEFAULT = { income: 'list', clients: 'list', expense: 'list', bills: 'list', trip: 'list', invoices: 'tile', gifts: 'tile', tax: 'tile' };
function loadLay() { try { return { ...LAY_DEFAULT, ...JSON.parse(localStorage.getItem('wb_layout') || '{}') } } catch (e) { return { ...LAY_DEFAULT } } }
const ui = { view: 'home', arg: '', year: new Date().getFullYear(), pkgM: '', q: '', cat: '', flt: '', lay: loadLay(), incMode: 'list', expMode: 'list', bankTab: 'review', rep: 'pl', period: 'year', from: '', to: '', loaded: new Set(), user: null };
let bankPriv = null; // { access, accounts, lastSync, since } — the SimpleFIN link, kept out of backups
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
const privRef = () => doc(fdb, 'books', BOOK, 'private', 'bank');
const ready = () => ui.loaded.size >= KINDS.length + 1;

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
let unsubs = [], afterLoadDone = false;
function start(user) {
  ui.user = user;
  const fail = e => {
    if (e && e.code === 'permission-denied') gate(true, `${user.email} isn't allowed to open these books. Sign in with the account that was set up for them.`, true);
    else toast('Could not load your books: ' + (e && (e.code || e.message)));
  };
  unsubs.push(onSnapshot(bookRef(), { includeMetadataChanges: true }, s => {
    meta.book = s.metadata; if (s.exists()) D.settings = { ...D.settings, ...s.data() }; ui.loaded.add('book'); changed();
  }, fail));
  driveInit();
  unsubs.push(onSnapshot(privRef(), s => { bankPriv = s.exists() ? s.data() : null; changed() }, () => { }));
  for (const k of KINDS) unsubs.push(onSnapshot(collection(fdb, 'books', BOOK, k), { includeMetadataChanges: true }, s => {
    meta[k] = s.metadata; D[k] = s.docs.map(d => ({ ...d.data(), id: d.id })); ui.loaded.add(k); changed();
  }, fail));
}
function stop() { driveHalt();  for (const u of unsubs) u(); unsubs = []; for (const k in meta) delete meta[k]; KINDS.forEach(k => D[k] = []); ui.loaded.clear(); afterLoadDone = false; bankPriv = null }
// runs whenever data arrives
function changed() {
  render();
  if (!ready()) return;
  addDueBills();
  if (!afterLoadDone) { afterLoadDone = true; autoSync() }
}

const saveErr = e => toast('That change could not be saved: ' + (e && (e.code || e.message)));
function put(kind, item, quiet) {
  const l = D[kind], i = l.findIndex(x => x.id === item.id); if (i >= 0) l[i] = item; else l.push(item);
  if (!quiet) render();
  setDoc(ref(kind, item.id), item).catch(saveErr);
}
function del(kind, id) { D[kind] = D[kind].filter(x => x.id !== id); deleteDoc(ref(kind, id)).catch(saveErr) }
// delete with an Undo; also tidies the records that point at this one
function remove(kind, id) {
  const item = D[kind].find(x => x.id === id); if (!item) return;
  const undo = [[kind, item]];
  del(kind, id);
  if (kind === 'expense' && item.photo) deleteDoc(ref('receipts', id)).catch(() => { });
  if (kind === 'expense' && item.billId) { const b = D.bills.find(x => x.id === item.billId); if (b) { undo.push(['bills', b]); put('bills', { ...b, skip: [...new Set([...(b.skip || []), B.ymOf(item.date)])] }, true) } }
  for (const t of D.bank.filter(t => t.link === id)) { undo.push(['bank', t]); put('bank', { ...t, status: 'review', link: '' }, true) }
  if (kind === 'income' && item.giftId) { const g = D.gifts.find(x => x.id === item.giftId); if (g) { undo.push(['gifts', g]); put('gifts', { ...g, used: (g.used || []).filter(u => u.incomeId !== id) }, true) } }
  render();
  toast('Deleted.', () => { for (const [k, x] of undo) put(k, x, true); render() });
}
function putSettings(patch) { D.settings = { ...D.settings, ...patch }; render(); setDoc(bookRef(), patch, { merge: true }).catch(saveErr) }

// monthly bills add themselves once their day comes
function addDueBills() {
  const due = B.dueBills(D.bills, D.expense, today());
  for (const x of due) put('expense', x, true);
  if (due.length) { render(); toast(`Added ${plural(due.length, 'monthly bill')}.`) }
}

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
// the tax package: one zip with an Excel file (summary, expenses, income, mileage) and the receipt photos.
// month '' = the whole year, otherwise '01'..'12'. The expenses sheet says which photo goes with which expense.
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let zipping = false;
async function dlPackage(month) {
  if (zipping) return;
  const y = ui.year, mm = month || '', pre = mm ? `${y}-${mm}` : String(y), label = mm ? `${MONTH_NAMES[+mm - 1]} ${y}` : String(y);
  const inP = l => l.filter(x => String(x.date || '').startsWith(pre));
  const DD = { ...D, income: inP(D.income), expense: inP(D.expense), trip: inP(D.trip) };
  const list = DD.expense.filter(x => x.photo).sort(B.byDate);
  zipping = true; toast(list.length ? `Putting it together… ${plural(list.length, 'photo')}, one moment.` : 'Putting it together…');
  try {
    const files = [], names = {}, used = new Set(); let missing = 0;
    for (const x of list) {
      let img = null;
      try { const s = await getDoc(ref('receipts', x.id)); img = s.exists() && s.data().img } catch (e) { throw new Error('offline') }
      const m = typeof img === 'string' && img.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!m) { missing++; continue }
      const bin = atob(m[1]), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const base = `${x.date} ${(x.vendor || 'Receipt').replace(/[^\w -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'Receipt'} ${(+x.amount || 0).toFixed(2)}`;
      let nm = base + '.jpg', n = 2; while (used.has(nm)) nm = `${base} (${n++}).jpg`;
      used.add(nm); names[x.id] = nm; files.push({ name: 'receipts/' + nm, data: bytes });
    }
    const logo = await XL.logoPng();
    const xl = XL.buildXlsx({ biz: D.settings.biz || "Yolanda's Workbook", when: fdateY(today()), logo, sheets: [B.summarySheet(DD, y, label), ...B.entriesSheets(DD, y, names, label)] });
    const base = `${fileBase()} ${label} tax package`.replace(/\s+/g, ' ');
    if (!files.length) { await sendFile(base + '.xlsx', xl, XLSX_TYPE); toast(list.length ? 'The photos could not be found, so I saved just the spreadsheet.' : 'There are no receipt photos for that time, so I saved just the spreadsheet.'); zipping = false; return }
    files.unshift({ name: base + '.xlsx', data: xl });
    await sendFile(base + '.zip', XL.zip(files), 'application/zip');
    toast(`Saved: the spreadsheet and ${plural(files.length - 1, 'receipt photo')}.${missing ? ` ${plural(missing, 'photo')} could not be found.` : ''}`);
  } catch (e) { toast(e.message === 'offline' ? 'I could not get the photos. Check the internet connection.' : 'Something went wrong making the file.') }
  zipping = false;
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// branded Excel file: plum title band with the lotus, coral accent, banded rows
async function sendXlsx(name, sheets) {
  const logo = await XL.logoPng();
  sendFile(name, XL.buildXlsx({ biz: D.settings.biz || "Yolanda's Workbook", when: fdateY(today()), logo, sheets }), XLSX_TYPE);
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

// ---------- bank ----------
let syncing = false;
async function syncBank(manual) {
  if (!bankPriv || !bankPriv.access || syncing) return;
  syncing = true; render();
  try {
    const since = bankPriv.lastSync ? B.addDays(bankPriv.lastSync.slice(0, 10), -7) : (bankPriv.since || B.addDays(today(), -60));
    const j = await K.fetchAccounts(bankPriv.access, since);
    const summ = K.summary(j), old = bankPriv.accounts || [];
    const accounts = summ.map(a => ({ ...a, use: (old.find(o => o.key === a.key) || { use: true }).use !== false }));
    let added = 0;
    const have = new Set(D.bank.map(t => t.id));
    for (const a of j.accounts) {
      const info = accounts.find(x => x.key === K.keyOf(a)); if (!info || !info.use) continue;
      for (const t of K.fromSimplefin(a, info.name)) if (!have.has(t.id) && t.date >= (bankPriv.since || '0')) { put('bank', { ...t, status: 'review', link: '', ts: Date.now() }, true); added++ }
    }
    bankPriv = { ...bankPriv, accounts, lastSync: new Date().toISOString() };
    await setDoc(privRef(), bankPriv);
    if (manual || added) toast(added ? `${plural(added, 'new bank transaction')} to review.` : 'Up to date. No new bank transactions.');
    if (j.errors.length) toast('The bank said: ' + j.errors.join(' · '));
  } catch (e) { if (manual) toast(e.message) }
  finally { syncing = false; render() }
}
function autoSync() { if (bankPriv && bankPriv.access && (!bankPriv.lastSync || Date.now() - Date.parse(bankPriv.lastSync) > 12 * 3600e3)) syncBank(false) }
async function connectBank(token, since) {
  try {
    toast('Connecting to your bank…');
    const access = await K.claim(token);
    bankPriv = { access, accounts: [], lastSync: '', since: since || B.addDays(today(), -60) };
    await setDoc(privRef(), bankPriv);
    await syncBank(true);
  } catch (e) { toast(e.message) }
}
const learn = (t, what) => { const n = K.normDesc(t.desc); if (n) putSettings({ rules: { ...(D.settings.rules || {}), [n]: what } }) };
function bankAct(id, action, cat, quiet) {
  const t = D.bank.find(x => x.id === id); if (!t) return false;
  if (action === 'expense') {
    if (!B.CAT[cat]) { toast('Choose a category first.'); return false }
    const x = K.toExpense(t, cat); put('expense', x, true); put('bank', { ...t, status: 'expense', link: x.id }, true); learn(t, cat);
  } else if (action === 'match') {
    const m = K.findMatch(t, D); if (!m) return false;
    put('expense', { ...m, bankId: t.id }, true); put('bank', { ...t, status: 'match', link: m.id }, true);
  } else if (action === 'income') {
    const x = B.clean('income', { id: 'bk_' + t.id.slice(-60), date: t.date, client: K.niceName(t.desc), service: 'Other income', amount: t.amount, tip: 0, method: 'Bank deposit' });
    put('income', x, true); put('bank', { ...t, status: 'income', link: x.id }, true); learn(t, 'income');
  } else { put('bank', { ...t, status: action, link: '' }, true); learn(t, action) }
  render();
  if (!quiet) toast({ expense: `Added as ${B.catShort(cat)}.`, match: 'Matched to the expense you entered.', income: 'Added as income.', personal: 'Set aside as not business.', counted: 'Marked as already in your sessions.' }[action] || 'Done.', () => bankUndo(id));
  return true;
}
function bankUndo(id) {
  const t = D.bank.find(x => x.id === id); if (!t) return;
  if (t.status === 'expense' || t.status === 'income') del(t.status, t.link);
  if (t.status === 'match') { const m = D.expense.find(x => x.id === t.link); if (m) { const c = { ...m }; delete c.bankId; put('expense', c, true) } }
  put('bank', { ...t, status: 'review', link: '' });
}

// ---------- rendering ----------
const T = () => B.totals(D, ui.year);
function years() {
  const s = new Set([new Date().getFullYear(), ui.year]);
  for (const k of ['income', 'expense', 'trip']) for (const x of D[k]) { const y = B.yearOf(x.date); if (y) s.add(y) }
  return [...s].sort((a, b) => b - a);
}
const reviewCount = () => D.bank.filter(t => t.status === 'review').length;
function render() {
  document.title = D.settings.biz ? `${D.settings.biz} · Workbook` : "Yolanda's Workbook";
  syncText();
  $('#yearSel').innerHTML = years().map(y => `<option${y === ui.year ? ' selected' : ''}>${y}</option>`).join('');
  const rc = reviewCount();
  for (const b of document.querySelectorAll('[data-badge=bank]')) { b.textContent = rc || ''; b.hidden = !rc }
  for (const a of document.querySelectorAll('[data-nav]')) {
    const v = ui.view === 'client' ? 'income' : ui.view === 'receipts' ? 'expense' : ui.view;
    const on = a.dataset.nav === v || (a.dataset.nav === 'more' && ['trip', 'tax', 'settings', 'more', 'bank', 'reports', 'gifts', 'invoices'].includes(v) && a.closest('.bnav'));
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  }
  const v = $('#view');
  if (!ready()) { v.innerHTML = '<p class="empty">Opening your books…</p>'; return }
  const keep = document.activeElement && document.activeElement.id && v.contains(document.activeElement) ? document.activeElement.id : '';
  v.innerHTML = (VIEWS[ui.view] || home)();
  // phone tables: give each cell its column name so rows read as little cards
  for (const tb of v.querySelectorAll('table.stack')) { const hd = [...tb.rows[0].cells].map(c => c.textContent); for (const tr of tb.querySelectorAll('tbody tr, tfoot tr')) { let i = 0; for (const c of tr.cells) { c.dataset.l = c.colSpan > 1 ? '' : (hd[i] || ''); i += c.colSpan } } }
  if (refocus || keep === 'q') { refocus = false; const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length) } }
  batchBar();
}
let refocus = false;

// page title with its main action at the top right
const layBtn = p => `<div class="seg lay" role="group" aria-label="How to show this page"><button type="button" data-a="lay" data-p="${p}" data-m="tile" aria-pressed="${ui.lay[p] === 'tile'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg>Tiles</button><button type="button" data-a="lay" data-p="${p}" data-m="list" aria-pressed="${ui.lay[p] !== 'tile'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>List</button></div>`;
const head = (title, action = '', lay = '') => `<div class="phead"><h2>${title}</h2>${lay ? `<div class="pact">${action}${layBtn(lay)}</div>` : action}</div>`;
const asTiles = p => ui.lay[p] === 'tile' ? ' asTiles' : '', asList = p => ui.lay[p] === 'list' ? ' asList' : '';
const pill = (txt, cls = '') => `<span class="pill ${cls}">${esc(txt)}</span>`;
const seg = (act, cur, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-a="${act}" data-m="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;

// ----- Home -----
function todoItems() {
  const out = [];
  const rq = RQ.counts(); if (rq.done + rq.failed) out.push(['#receipts', `${plural(rq.done + rq.failed, 'receipt')} ready to check`, 'Look them over, then add them to your expenses']);
  const rc = reviewCount(); if (rc) out.push(['#bank', `${plural(rc, 'bank transaction')} to review`, 'Tap to sort them into business or personal']);
  const unpaid = D.income.filter(x => !B.isPaid(x)); if (unpaid.length) out.push(['#income', `${plural(unpaid.length, 'client')} still owe${unpaid.length === 1 ? 's' : ''} you ${money(unpaid.reduce((s, x) => s + (+x.amount || 0), 0))}`, 'Mark them paid when the money comes in']);
  const late = invLate(); if (late.length) out.push(['#invoices', `${plural(late.length, 'invoice')} past due`, 'Tap to see who still owes you']);
  const nt = B.nextTaxDue(D, today()); if (nt) out.push(['#tax', nt.status === 'late' || nt.daysLeft < 0 ? `Estimated tax for ${nt.label} was due ${fdate(nt.due)}` : `Estimated tax due ${fdateL(nt.due)}`, `Suggested payment ${money(nt.left)}`]);
  const nr = B.inYear(D.expense, ui.year).filter(x => !x.receipt).length; if (nr) out.push(['#expense', `${plural(nr, 'expense')} without a receipt`, 'Snap a photo of each receipt', 'noReceipt']);
  return out;
}
function home() {
  const t = T(), y = ui.year, now = new Date(), M = B.months(D, y), mx = Math.max(1, ...M.inc, ...M.out), pct = +D.settings.setAside || 0;
  const cols = B.MONTHS.map((m, i) => `<div class="col${y === now.getFullYear() && i === now.getMonth() ? ' cur' : ''}" role="img" aria-label="${m}: ${money(M.inc[i])} in, ${money(M.out[i])} spent" title="${m}: ${money(M.inc[i])} in, ${money(M.out[i])} spent"><div class="pair"><i style="height:${M.inc[i] / mx * 100}%"></i><i class="o" style="height:${M.out[i] / mx * 100}%"></i></div><span>${m}</span></div>`).join('');
  const all = [
    ...B.inYear(B.paidIncome(D.income), y).map(x => ({ d: x.date, ts: x.ts, w: x.client || 'Client', s: x.service || 'Session', a: B.incAmt(x), k: 1 })),
    ...B.inYear(D.expense, y).map(x => ({ d: x.date, ts: x.ts, w: x.vendor || 'Expense', s: B.catName(x.cat), a: +x.amount || 0, k: -1 })),
    ...B.inYear(D.trip, y).map(x => ({ d: x.date, ts: x.ts, w: x.purpose || 'Business trip', s: plural(+x.miles || 0, 'mile'), a: null, k: 0 }))]
    .sort((a, b) => String(b.d).localeCompare(String(a.d)) || (b.ts || 0) - (a.ts || 0)).slice(0, 7);
  const todo = todoItems();
  const cats = B.spendingByCat(D, `${y}-01-01`, `${y}-12-31`).slice(0, 6), cmax = Math.max(1, ...cats.map(c => c.amt));
  const unpaid = D.income.filter(x => !B.isPaid(x)), owed = unpaid.reduce((s, x) => s + (+x.amount || 0), 0);
  return `${head('Dashboard', '<div class="hero"><button class="btn cta" data-new="income">+ Record a session</button><button class="btn ghost" data-a="startTrip"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V11l2-5h10l2 5v5M3 16h18M7 19v-3M17 19v-3"/><circle cx="8" cy="13" r=".6"/><circle cx="16" cy="13" r=".6"/></svg> Log a business trip (counts the miles)</button><button class="btn ghost" data-a="batchPick"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg> Scan receipts</button><button class="btn ghost" data-new="expense">+ Add an expense</button><button class="btn ghost" data-a="newInvoice">+ Send an invoice</button></div>')}
  <section class="tot">
    <div class="t big"><div class="k">Total profit in ${y}</div><div class="v">${money(t.profit)}</div><div class="s">${t.profit > 0 && pct ? `Set aside about ${money(t.profit * pct / 100)} for taxes (${pct}%)` : 'After expenses and mileage'}</div></div>
    <a class="t owe" href="#income"><div class="k">Outstanding</div><div class="v">${money(owed)}</div><div class="s">${unpaid.length ? `${plural(unpaid.length, 'session')} not paid yet` : 'Everyone has paid'}</div></a>
    <div class="t in"><div class="k">Money in</div><div class="v">${money(t.inc)}</div><div class="s">${plural(t.sessions, 'payment')}</div></div>
    <a class="t out" href="#expense"><div class="k">Spending</div><div class="v">${money(t.spent)}</div><div class="s">Business expenses</div></a>
    <a class="t mil" href="#trip"><div class="k">Mileage</div><div class="v">${money(t.mi)}</div><div class="s">Deduction</div></a>
  </section>
  <section class="todo card"><h3>${todo.length ? 'Needs your attention' : 'You’re all caught up'}</h3>
    ${todo.length ? todo.map(([href, a, b, act]) => `<a class="todoi" href="${href}"${act ? ` data-a="${act}"` : ''}><span><b>${esc(a)}</b><span class="hint">${esc(b)}</span></span><span aria-hidden="true">›</span></a>`).join('') : '<p class="hint">Nothing to review right now. Nice work.</p>'}
  </section>
  <section class="card pl"><div class="chead"><div><h3>Profit and loss</h3><div class="hint">Money in compared with money spent, ${y}</div></div><div class="key"><span><i style="background:var(--lav)"></i>Money in</span><span><i style="background:var(--coral)"></i>Expenses</span></div></div>
    <div class="chart">${cols}</div>
    <a class="more-link" href="#reports" data-a="repMonth">See the numbers month by month ›</a></section>
  <div class="grid2"><section class="card"><h3>Spending</h3>
    ${cats.length ? cats.map(c => `<div class="hb"><span>${esc(B.catShort(c.cat))}</span><span class="hbt"><i style="width:${c.amt / cmax * 100}%"></i></span><b>${money(c.amt)}</b></div>`).join('') : '<p class="empty">No expenses recorded for this year yet.</p>'}</section>
  <section class="card"><h3>Recent activity</h3>
    ${all.length ? all.map(a => `<div class="act"><div><div>${esc(a.w)}</div><div class="w">${fdate(a.d)} · ${esc(a.s)}</div></div><div class="a ${a.k > 0 ? 'pos' : a.k < 0 ? 'neg' : ''}">${a.a == null ? '' : (a.k > 0 ? '+' : '−') + money(a.a)}</div></div>`).join('') : '<p class="empty">Nothing recorded for this year yet. Tap + to add your first session or expense.</p>'}</section></div>`;
}

const ops = (k, id) => `<td class="ops"><button class="rb" data-edit="${k}" data-id="${esc(id)}">Edit</button> <button class="rb del" data-del="${k}" data-id="${esc(id)}">Delete</button></td>`;
const match = (x, fs) => !ui.q || fs.some(f => String(x[f] || '').toLowerCase().includes(ui.q.toLowerCase()));
const search = (ph, extra = '') => `<div class="tools"><input id="q" type="search" placeholder="${ph}" value="${esc(ui.q)}" aria-label="Search">${extra}</div>`;

// ----- Sessions & clients -----
function incomeV() {
  const sg = seg('incMode', ui.incMode, [['list', 'Sessions'], ['clients', 'Clients']]);
  if (ui.incMode === 'clients') {
    const all = B.clients(D), cl = all.filter(c => !ui.q || c.name.toLowerCase().includes(ui.q.toLowerCase()));
    const away = all.filter(c => c.visits >= 2 && c.last && B.daysBetween(c.last, today()) > 60).slice(0, 8);
    return `${head('Clients', '<button class="btn cta" data-a="newClient">+ Add a client</button>', 'clients')}<p class="lead">Everyone you've seen, most recent first. Tap a name for their history and contact details.</p>${sg}
    ${away.length ? `<div class="note" style="margin:0 0 16px"><b>Haven’t been in for a while:</b> ${away.map(c => `<a href="#client:${esc(c.key)}">${esc(c.name)}</a> (${fdate(c.last)})`).join(', ')}</div>` : ''}
    ${search('Search clients')}
    ${cl.length ? `<div class="scroll${asTiles('clients')}"><table class="stack"><thead><tr><th>Client</th><th>Last visit</th><th class="num">Visits</th><th class="num">Total paid</th><th></th></tr></thead><tbody>
    ${cl.map(c => `<tr><td><a href="#client:${esc(c.key)}" class="cl">${esc(c.name)}</a>${c.owed ? ` ${pill('Owes ' + money(c.owed), 'warn')}` : ''}</td><td>${c.last ? fdateY(c.last) : '—'}</td><td class="num">${c.visits}</td><td class="num">${money(c.total)}</td><td class="ops"><button class="rb" data-a="bookAgain" data-c="${esc(c.name)}">Record a session</button></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="empty">${ui.q ? 'No matches.' : 'Clients appear here once you record sessions.'}</p>`}`;
  }
  const unpaid = D.income.filter(x => !B.isPaid(x)).sort(B.byDate);
  const l = B.inYear(B.paidIncome(D.income), ui.year).filter(x => match(x, ['client', 'service', 'method', 'note'])).sort(B.byDate).reverse();
  const tips = l.reduce((a, x) => a + (+x.tip || 0), 0), tot = l.reduce((a, x) => a + B.incAmt(x), 0);
  return `${head('Sessions &amp; income', '<button class="btn cta" data-new="income">+ Record a session</button>', 'income')}<p class="lead">Every payment you received in ${ui.year}. Tips count as income too.</p>${sg}
  ${unpaid.length ? `<section class="card warnbox"><h3>Not paid yet</h3>${unpaid.map(x => `<div class="act"><div><div>${esc(x.client || 'Client')} · ${money(x.amount)}</div><div class="w">${fdate(x.svcDate || x.date)} · ${esc(x.service)} · ${B.daysBetween(x.svcDate || x.date, today())} days ago</div></div><div class="ops"><button class="rb" data-a="markPaid" data-id="${esc(x.id)}">Mark paid</button> <button class="rb" data-edit="income" data-id="${esc(x.id)}">Edit</button></div></div>`).join('')}</section>` : ''}
  ${search('Search clients, services, notes')}
  ${l.length ? `<div class="scroll${asTiles('income')}"><table class="stack"><thead><tr><th>Date</th><th>Client</th><th>Service</th><th>Paid by</th><th class="num">Amount</th><th class="num">Tip</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${x.client ? `<a class="cl" href="#client:${esc(B.clientKey(x.client))}">${esc(x.client)}</a>` : ''}</td><td>${esc(x.service)}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td>${esc(x.method)}</td><td class="num">${money(x.amount)}</td><td class="num">${x.tip ? money(x.tip) : ''}</td>${ops('income', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="4">${plural(l.length, 'payment')} · total ${money(tot)}</td><td></td><td class="num">${money(tips)}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q ? 'No matches.' : 'No paid sessions recorded for this year yet.'}</p>`}`;
}
function clientV() {
  const key = ui.arg, c = B.clients(D).find(x => x.key === key), info = D.clients.find(x => x.id === key) || {};
  if (!c) return `<p><a href="#income" data-a="toClients">‹ All clients</a></p><p class="empty">That client wasn't found.</p>`;
  const visits = D.income.filter(x => B.clientKey(x.client) === key).sort(B.byDate).reverse();
  const paidN = visits.filter(B.isPaid).length;
  const tel = String(info.phone || '').replace(/[^\d+]/g, '');
  return `<p><a href="#income" data-a="toClients">‹ All clients</a></p>
  <div class="chead"><div><h2>${esc(c.name)}</h2><p class="lead">${c.first ? `Client since ${fdateY(c.first)}` : 'No sessions yet'}</p></div><div class="tools"><button class="btn" data-a="bookAgain" data-c="${esc(c.name)}">+ Record a session</button><button class="btn ghost" data-a="editClient" data-k="${esc(key)}">Edit details</button></div></div>
  <div class="stats"><div><span>Visits</span><b>${c.visits}</b></div><div><span>Total paid</span><b>${money(c.total)}</b></div><div><span>Average</span><b>${paidN ? money(c.total / paidN) : '—'}</b></div><div><span>Last visit</span><b>${c.last ? fdate(c.last) : '—'}</b></div>${c.owed ? `<div class="warn"><span>Owes you</span><b>${money(c.owed)}</b></div>` : ''}</div>
  <div class="grid2" style="margin-top:20px"><section><h3>Visits</h3>${visits.length ? `<div class="card">${visits.map(x => `<div class="act"><div><div>${esc(x.service || 'Session')}${B.isPaid(x) ? '' : ' ' + pill('Not paid', 'warn')}</div><div class="w">${fdateY(x.svcDate || x.date)}${x.method ? ' · ' + esc(x.method) : ''}${x.note ? ' · ' + esc(x.note) : ''}</div></div><div class="a">${money(B.incAmt(x))}</div></div>`).join('')}</div>` : '<p class="empty">No sessions yet.</p>'}</section>
  <section><h3>Contact &amp; notes</h3><div class="card">
    <div class="act"><span>Phone</span><span>${tel ? `<a href="tel:${esc(tel)}">${esc(info.phone)}</a>` : '<span class="hint">Not added</span>'}</span></div>
    <div class="act"><span>Email</span><span>${info.email ? `<a href="mailto:${esc(info.email)}">${esc(info.email)}</a>` : '<span class="hint">Not added</span>'}</span></div>
    <div class="act"><span>Birthday</span><span>${info.birthday ? esc(info.birthday) : '<span class="hint">Not added</span>'}</span></div>
    <p style="white-space:pre-wrap;margin:10px 0 0">${info.notes ? esc(info.notes) : '<span class="hint">No notes yet. Add pressure preferences, areas to avoid, or anything to remember.</span>'}</p></div></section></div>`;
}

// ----- Expenses & monthly bills -----
function expenseV() {
  const sg = seg('expMode', ui.expMode, [['list', 'Expenses'], ['bills', 'Monthly bills']]);
  if (ui.expMode === 'bills') {
    const bl = [...D.bills].sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || String(a.vendor).localeCompare(b.vendor));
    const monthly = bl.filter(b => b.active).reduce((s, b) => s + (+b.amount || 0), 0);
    return `${head('Monthly bills', '<button class="btn cta" data-a="newBill">+ Add a monthly bill</button>', 'bills')}<p class="lead">Bills that are the same every month, like rent or insurance. Each one adds itself to your expenses on its day, so you don't have to.</p>${sg}
    ${bl.length ? `<div class="tools"><span class="hint">${money(monthly)} a month in total</span></div>` : ''}
    ${bl.length ? `<div class="scroll${asTiles('bills')}"><table class="stack"><thead><tr><th>Bill</th><th>Category</th><th>Day</th><th>Next</th><th class="num">Amount</th><th></th></tr></thead><tbody>
    ${bl.map(b => { const nx = nextBillDate(b); return `<tr><td>${esc(b.vendor)} ${b.active ? '' : pill('Paused')}</td><td>${esc(B.catShort(b.cat))}</td><td>${b.day}${['st', 'nd', 'rd'][((+b.day + 90) % 100 - 10) % 10 - 1] || 'th'} of the month</td><td>${b.active && nx ? fdate(nx) : '—'}</td><td class="num">${money(b.amount)}</td><td class="ops"><button class="rb" data-a="editBill" data-id="${esc(b.id)}">Edit</button> <button class="rb del" data-del="bills" data-id="${esc(b.id)}">Delete</button></td></tr>` }).join('')}</tbody></table></div>`
      : '<p class="empty">No monthly bills yet. Add your studio rent, insurance or booking app here.</p>'}`;
  }
  const l = B.inYear(D.expense, ui.year).filter(x => match(x, ['vendor', 'note', 'method']) && (!ui.cat || x.cat === ui.cat) && (ui.flt !== 'noreceipt' || !x.receipt)).sort(B.byDate).reverse();
  const by = B.spendingByCat(D, `${ui.year}-01-01`, `${ui.year}-12-31`);
  const sel = `<select id="catF" aria-label="Category"><option value="">All categories</option>${B.CATS.map(c => `<option value="${c[0]}"${ui.cat === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select><label class="ck"><input type="checkbox" id="nrF"${ui.flt === 'noreceipt' ? ' checked' : ''}> Missing receipt only</label>`;
  return `${head('Expenses', `<div class="acts2"><button class="btn cta" data-a="batchPick"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg> Scan receipts</button><button class="btn ghost" data-new="expense">+ Add an expense</button></div>`, 'expense')}<p class="lead">What you spent on the business in ${ui.year}, sorted into the categories your tax return uses.</p>${sg}
  <div class="chips">${by.map(c => `<button class="chip" data-a="catChip" data-c="${c.cat}">${esc(B.catShort(c.cat))}<b>${money(c.amt)}</b></button>`).join('')}</div>
  ${search('Search store, vendor, notes', sel)}
  ${l.length ? `<div class="scroll${asTiles('expense')}"><table class="stack"><thead><tr><th>Date</th><th>Paid to</th><th>Category</th><th>Receipt</th><th class="num">Amount</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.vendor)}${x.billId ? ' ' + pill('Monthly') : ''}${x.bankId ? ' ' + pill('Bank') : ''}${x.note && x.note !== 'Monthly bill' ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td>${esc(B.catName(x.cat))}</td><td>${x.photo ? `<button class="rb" data-a="photo" data-id="${esc(x.id)}">See photo</button>` : x.receipt ? 'Kept' : `<button class="rb warn" data-edit="expense" data-id="${esc(x.id)}">Add photo</button>`}</td><td class="num">${money(x.amount)}</td>${ops('expense', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="4">${plural(l.length, 'expense')}</td><td class="num">${money(l.reduce((a, x) => a + (+x.amount || 0), 0))}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q || ui.cat || ui.flt ? 'No matches.' : 'No expenses recorded for this year yet.'}</p>`}
  ${D.expense.some(x => x.photo && x.date && x.date.startsWith(ui.year)) ? `<div class="tools" style="margin-top:16px"><button class="btn ghost" data-a="dlReceipts">Download all ${ui.year} receipt photos</button></div><p class="hint">One zip file with every photo, plus an Excel list showing which photo goes with which expense. For one month, use the Taxes page.</p>` : ''}`;
}
function nextBillDate(b) {
  const t = today(); let y = B.yearOf(t), m = B.monthOf(t) + 1;
  for (let i = 0; i < 3; i++) { const d = `${y}-${B.pad(m)}-${B.pad(Math.min(+b.day || 1, B.lastDayOf(y, m)))}`; if (d > t && d >= (b.start || '')) return d; if (++m > 12) { m = 1; y++ } }
  return '';
}

// ----- Bank -----
function bankV() {
  const linked = bankPriv && bankPriv.access;
  const counts = { review: 0, done: 0, personal: 0 };
  for (const t of D.bank) counts[t.status === 'review' ? 'review' : ['personal', 'counted'].includes(t.status) ? 'personal' : 'done']++;
  const intro = `<div class="grid2" style="margin-top:0"><section class="card"><h3>Connect your bank</h3>
    <p class="hint" style="margin-top:0">Your bank's transactions come in by themselves every day. This uses <b>SimpleFIN Bridge</b>, a read-only service that costs about $1.50 a month. Nothing can move money.</p>
    <ol class="steps"><li>Go to <a href="https://beta-bridge.simplefin.org" target="_blank" rel="noopener">beta-bridge.simplefin.org</a>, sign up, and connect your bank there.</li><li>Click <b>New connection</b> or <b>Create setup token</b>, then copy the long code it shows.</li><li>Paste the code below and press Connect.</li></ol>
    <form class="set" id="bankF"><label>Setup token<input id="bTok" autocomplete="off" placeholder="Paste the code here"></label><label>Bring in transactions from<input id="bSince" type="date" value="${B.addDays(today(), -60)}"></label><div><button class="btn" type="submit">Connect</button></div></form></section>
    <section class="card"><h3>Or upload a statement</h3><p class="hint" style="margin-top:0">On your bank's website, download your transactions as a <b>CSV</b> file, then choose it here. You can do this any time instead of connecting.</p>
    <label class="btn ghost" style="display:inline-grid;place-items:center">Choose a statement file<input type="file" id="csvIn" accept=".csv,text/csv" hidden></label></section></div>`;
  let head = '';
  if (linked) {
    const accts = bankPriv.accounts || [];
    head = `<section class="card"><div class="chead"><h3>Linked accounts</h3><div class="tools" style="margin:0"><button class="btn" data-a="syncBank"${syncing ? ' disabled' : ''}>${syncing ? 'Checking…' : 'Check for new transactions'}</button></div></div>
      ${accts.map(a => `<div class="act"><label class="ck"><input type="checkbox" data-a="acctUse" data-k="${esc(a.key)}"${a.use !== false ? ' checked' : ''}> <span><b>${esc(a.name)}</b> <span class="hint">${esc(a.org)}</span></span></label><span class="num">${money(a.balance)}</span></div>`).join('') || '<p class="hint">No accounts yet.</p>'}
      <p class="hint">Only checked accounts are brought in. Last checked ${bankPriv.lastSync ? new Date(bankPriv.lastSync).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}. <button class="linkb" data-a="unlinkBank">Disconnect</button> · <label class="linkb">Upload a statement instead<input type="file" id="csvIn" accept=".csv,text/csv" hidden></label></p></section>`;
  }
  const list = D.bank.filter(t => ui.bankTab === 'review' ? t.status === 'review' : ui.bankTab === 'personal' ? ['personal', 'counted'].includes(t.status) : !['review', 'personal', 'counted'].includes(t.status)).sort((a, b) => b.date.localeCompare(a.date));
  const sugg = ui.bankTab === 'review' ? list.map(t => [t, K.suggest(t, D)]) : [];
  const easy = sugg.filter(([, s]) => s.action === 'match' || s.why || (s.action === 'expense' && s.cat));
  const tabs = seg('bankTab', ui.bankTab, [['review', `To review (${counts.review})`], ['done', `Added (${counts.done})`], ['personal', `Not business (${counts.personal})`]]);
  const body = !list.length ? `<p class="empty">${ui.bankTab === 'review' ? (D.bank.length ? 'All caught up. Nothing to review.' : 'No bank transactions yet.') : 'Nothing here yet.'}</p>`
    : ui.bankTab === 'review' ? `${easy.length > 1 ? `<div class="tools"><button class="btn" data-a="acceptAll">Accept all ${easy.length} suggestions</button><span class="hint">Or go through them one at a time below.</span></div>` : ''}${sugg.map(([t, s]) => bankCard(t, s)).join('')}`
      : `<div class="card">${list.map(t => `<div class="act"><div><div>${esc(K.niceName(t.desc))} · <b class="${t.amount < 0 ? 'neg' : 'pos'}">${t.amount < 0 ? '−' : '+'}${money(Math.abs(t.amount))}</b></div><div class="w">${fdate(t.date)} · ${esc(doneLabel(t))}</div></div><button class="rb" data-a="bankUndo" data-id="${esc(t.id)}">Undo</button></div>`).join('')}</div>`;
  return `<h2>Bank</h2><p class="lead">Bank transactions waiting for you to say what they were. Business expenses go into your books; personal ones are set aside.</p>
  ${linked ? head : (D.bank.length ? '' : intro)}${!linked && D.bank.length ? `<details class="card" style="margin-bottom:16px"><summary><b>Connect your bank or upload another statement</b></summary>${intro}</details>` : ''}
  ${D.bank.length ? tabs + body : ''}`;
}
function doneLabel(t) {
  const x = t.status === 'expense' ? D.expense.find(e => e.id === t.link) : null;
  return { expense: `Added as ${x ? B.catShort(x.cat) : 'an expense'}`, match: 'Matched to an expense you entered', income: 'Added as income', personal: 'Not business', counted: 'Already in your sessions' }[t.status] || t.status;
}
function bankCard(t, s) {
  const out = t.amount < 0, amt = `<b class="${out ? 'neg' : 'pos'}">${out ? '−' : '+'}${money(Math.abs(t.amount))}</b>`;
  let actions = '';
  if (s.action === 'match') actions = `<p class="sug">Looks like <b>${esc(s.match.vendor)}</b> ${money(s.match.amount)} on ${fdate(s.match.date)}, which you already entered.</p><div class="bact"><button class="btn" data-a="bank" data-do="match" data-id="${esc(t.id)}">Yes, same one</button><button class="btn ghost" data-a="bankNoMatch" data-id="${esc(t.id)}">No, it's different</button></div>`;
  else if (out) actions = `${s.why ? `<p class="sug">${esc(s.why)}</p>` : ''}<div class="bact"><select data-cat="${esc(t.id)}" aria-label="Category"><option value="">Choose a category…</option>${B.CATS.map(c => `<option value="${c[0]}"${s.cat === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select><button class="btn" data-a="bank" data-do="expense" data-id="${esc(t.id)}">Business expense</button><button class="btn ghost${s.action === 'personal' ? ' sel' : ''}" data-a="bank" data-do="personal" data-id="${esc(t.id)}">Personal</button></div>`;
  else actions = `${s.why ? `<p class="sug">${esc(s.why)}</p>` : ''}<div class="bact"><button class="btn${s.action === 'counted' ? '' : ' ghost'}" data-a="bank" data-do="counted" data-id="${esc(t.id)}">Already in my sessions</button><button class="btn${s.action === 'income' ? '' : ' ghost'}" data-a="bank" data-do="income" data-id="${esc(t.id)}">Add as income</button><button class="btn ghost${s.action === 'personal' ? ' sel' : ''}" data-a="bank" data-do="personal" data-id="${esc(t.id)}">Not business</button></div>`;
  return `<article class="card bcard"><div class="bhead"><div><b>${esc(K.niceName(t.desc))}</b><div class="hint">${fdateL(t.date)} · ${esc(t.acctName || '')}</div><div class="raw">${esc(t.desc)}</div></div><div class="bamt">${amt}</div></div>${actions}</article>`;
}

// ----- Mileage -----
function tripV() {
  const r = B.rate(D.settings, ui.year), l = B.inYear(D.trip, ui.year).filter(x => match(x, ['purpose', 'note'])).sort(B.byDate).reverse(), mi = l.reduce((a, x) => a + (+x.miles || 0), 0);
  const fav = B.frequentTrips(D);
  return `${head('Mileage', `<div class="acts2"><button class="btn cta" data-a="startTrip"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V11l2-5h10l2 5v5M3 16h18M7 19v-3M17 19v-3"/><circle cx="8" cy="13" r=".6"/><circle cx="16" cy="13" r=".6"/></svg> Log a business trip (counts the miles)</button></div>`, 'trip')}${waitingTrips()}<p class="lead">Business driving in ${ui.year}: trips to clients' homes, events, supply runs and classes. Deducted at ${(r * 100).toFixed(1)}¢ a mile, the IRS standard rate (you can change it in Settings).</p>
  ${fav.length ? `<h3>Log a usual trip for today</h3><div class="chips">${fav.map((f, i) => `<button class="chip big" data-a="quickTrip" data-i="${i}">${esc(f.purpose)}<b>${f.miles} mi</b></button>`).join('')}</div>` : ''}
  ${search('Search trips')}
  ${l.length ? `<div class="scroll${asTiles('trip')}"><table class="stack"><thead><tr><th>Date</th><th>Where and why</th><th class="num">Miles</th><th class="num">Deduction</th><th></th></tr></thead><tbody>
  ${l.map(x => `<tr><td>${fdate(x.date)}</td><td>${esc(x.purpose)}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td><td class="num">${(+x.miles || 0).toLocaleString()}</td><td class="num">${money((+x.miles || 0) * r)}</td>${ops('trip', x.id)}</tr>`).join('')}
  </tbody><tfoot><tr><td colspan="2">${plural(l.length, 'trip')}</td><td class="num">${B.r2(mi).toLocaleString()}</td><td class="num">${money(mi * r)}</td><td></td></tr></tfoot></table></div>` : `<p class="empty">${ui.q ? 'No matches.' : 'No trips logged yet. Driving from home to a client counts; a regular commute to the same studio usually does not.'}</p>`}`;
}

// ----- Taxes -----
function taxV() {
  const y = ui.year, s = B.schedule(D, y), qs = B.taxQuarters(D, y, today()), pct = +D.settings.setAside || 0;
  const pays = (D.taxpay || []).filter(x => +x.year === y).sort(B.byDate);
  const st = q => ({ paid: ['Paid', 'ok'], late: ['Past due', 'bad'], open: [q.daysLeft >= 0 ? `Due in ${plural(q.daysLeft, 'day')}` : 'Due', 'warn'], future: ['Not started', ''], none: ['Nothing owed', ''] }[q.status]);
  return `${head('Taxes for ' + y, '', 'tax')}<p class="lead">Self-employed people pay income tax four times a year as they go, called estimated taxes. Here's what to set aside for each payment, and what you've paid.</p>
  <div class="qgrid${asList('tax')}">${qs.map(q => { const [t, c] = st(q); return `<article class="card q ${c}"><div class="qh"><b>Payment ${q.q}</b>${pill(t, c)}</div><div class="hint">Covers ${q.label} · due ${fdateY(q.due)}</div>
    <div class="act"><span>Profit in that time</span><b class="num">${money(q.profit)}</b></div><div class="act"><span>Suggested payment (${pct}%)</span><b class="num">${money(q.suggested)}</b></div><div class="act"><span>You've paid</span><b class="num">${money(q.paid)}</b></div>
    <button class="btn ${q.left > 0 ? '' : 'ghost'}" data-a="taxPay" data-q="${q.q}" data-amt="${q.left}">Record a payment</button></article>` }).join('')}</div>
  <p class="hint">The suggested amount is ${pct}% of profit, the set-aside rate from Settings. The real amount depends on your whole tax return, so check it with your accountant. Pay at <a href="https://www.irs.gov/payments/direct-pay" target="_blank" rel="noopener">irs.gov/payments</a>; your state may also want payments.</p>
  ${pays.length ? `<h3>Payments recorded</h3><div class="card">${pays.map(p => `<div class="act"><div><div>${money(p.amount)} for payment ${p.q}</div><div class="w">${fdateY(p.date)}${p.note ? ' · ' + esc(p.note) : ''}</div></div><button class="rb del" data-del="taxpay" data-id="${esc(p.id)}">Delete</button></div>`).join('')}</div>` : ''}
  <h2 style="margin-top:32px">Year summary for your tax return</h2><p class="lead">Your numbers arranged like Schedule C (Profit or Loss From Business), ready for your accountant or tax software.</p>
  <div class="grid2" style="margin-top:0"><div class="scroll"><table class="sch"><thead><tr><th>Line</th><th>Item</th><th class="num">Amount</th></tr></thead><tbody>
  <tr><td>1</td><td>Gross receipts (sessions and tips)</td><td class="num">${money(s.t.inc)}</td></tr>
  ${s.lines.filter(l => l.amt).map(l => `<tr><td>${l.line}</td><td>${esc(l.name)}${l.line === '9' ? `<div class="hint">${s.t.miles.toLocaleString()} miles × ${(B.rate(D.settings, y) * 100).toFixed(1)}¢</div>` : ''}${l.line === '24b' ? `<div class="hint">50% of ${money(s.mealsFull)} spent</div>` : ''}${l.line === '13' ? '<div class="hint">Ask your accountant whether to deduct equipment all at once or over several years</div>' : ''}</td><td class="num">${money(l.amt)}</td></tr>${l.line === '27a' ? Object.entries(s.other).map(([k, a]) => `<tr class="sub"><td></td><td>${esc(k)}</td><td class="num">${money(a)}</td></tr>`).join('') : ''}`).join('')}
  <tr class="sum"><td>28</td><td>Total expenses</td><td class="num">${money(s.total)}</td></tr>
  <tr class="sum"><td>31</td><td>Net profit</td><td class="num">${money(s.net)}</td></tr>
  </tbody></table></div>
  <div><div class="card"><div class="act"><span>Estimated self-employment tax</span><b class="num">${money(s.se)}</b></div><div class="act"><span>Estimated payments recorded</span><b class="num">${money(pays.reduce((a, p) => a + (+p.amount || 0), 0))}</b></div>
    <p class="hint">Self-employment tax is about 15.3% of 92.35% of profit. Income tax comes on top and depends on your whole return.</p></div>
    <div class="card pkg"><h3 style="margin:0 0 4px">Tax package</h3><p class="hint" style="margin:0 0 12px">One file with your summary, expenses, income, mileage and receipt photos. Send it to your accountant.</p><div class="tools" style="margin:0"><select id="pkgM" aria-label="Which months">${['<option value="">All of ' + y + '</option>', ...MONTH_NAMES.map((n, i) => `<option value="${String(i + 1).padStart(2, '0')}"${ui.pkgM === String(i + 1).padStart(2, '0') ? ' selected' : ''}>${n}</option>`)].join('')}</select><button class="btn" data-a="dlPackage">Download tax package</button></div></div><p class="hint">Plain spreadsheets instead: <button class="linkb" data-a="dlEntriesCsv">Plain CSV of all entries</button> · <button class="linkb" data-a="dlSummaryCsv">Plain CSV of the summary</button></p>
    <p class="hint">Exports are spreadsheet (CSV) files that open in Excel, Numbers or Google Sheets. This is an organizer, not tax advice; have a tax professional review the return.</p></div></div>`;
}

// ----- Reports -----
function periodRange() {
  const t = today(), y = B.yearOf(t), m = B.monthOf(t) + 1, q = Math.floor((m - 1) / 3);
  const P = {
    month: [`${y}-${B.pad(m)}-01`, `${y}-${B.pad(m)}-${B.lastDayOf(y, m)}`, 'This month'],
    lastmonth: (() => { const yy = m === 1 ? y - 1 : y, mm = m === 1 ? 12 : m - 1; return [`${yy}-${B.pad(mm)}-01`, `${yy}-${B.pad(mm)}-${B.lastDayOf(yy, mm)}`, 'Last month'] })(),
    quarter: [`${y}-${B.pad(q * 3 + 1)}-01`, `${y}-${B.pad(q * 3 + 3)}-${B.lastDayOf(y, q * 3 + 3)}`, 'This quarter'],
    year: [`${ui.year}-01-01`, `${ui.year}-12-31`, String(ui.year)],
    lastyear: [`${ui.year - 1}-01-01`, `${ui.year - 1}-12-31`, String(ui.year - 1)],
    custom: [ui.from || `${y}-01-01`, ui.to || t, 'Custom dates'],
  };
  return P[ui.period] || P.year;
}
function reportData() {
  const [a, b, label] = periodRange(), title = `${label} (${fdateY(a)} – ${fdateY(b)})`;
  if (ui.rep === 'pl') {
    const t = B.totalsBetween(D, a, b), cats = B.spendingByCat(D, a, b), meals = cats.find(c => c.cat === 'meals');
    const rows = [['Income', '', ''], ['', 'Sessions and sales', B.r2(t.inc - t.tips)], ['', 'Tips', t.tips], ['', 'Total income', t.inc], ['Expenses', '', '']];
    for (const c of cats) rows.push(['', B.catName(c.cat), c.cat === 'meals' ? B.r2(c.amt / 2) : c.amt]);
    if (t.miles) rows.push(['', 'Mileage deduction (' + t.miles + ' miles)', t.mi]);
    rows.push(['', 'Total expenses', B.r2(t.ded + t.mi)], ['Net profit', '', t.profit]);
    return { title: 'Profit and loss', sub: title, head: ['', 'Item', 'Amount'], rows, money: [2], note: meals ? `Business meals show the 50% you can deduct (of ${money(meals.amt)} spent).` : '' };
  }
  if (ui.rep === 'month') {
    const y = B.yearOf(a), M = B.months(D, y), rows = B.MONTHS.map((m, i) => [m, M.inc[i], M.out[i], M.mi[i], M.profit[i]]);
    rows.push(['Total', ...[0, 1, 2, 3].map(k => B.r2(rows.reduce((s, r) => s + r[k + 1], 0)))]);
    return { title: 'Month by month', sub: String(y), head: ['Month', 'Money in', 'Expenses', 'Mileage', 'Profit'], rows, money: [1, 2, 3, 4] };
  }
  if (ui.rep === 'clients') { const l = B.incomeByClient(D, a, b); return { title: 'Income by client', sub: title, head: ['Client', 'Sessions', 'Total paid'], rows: l.map(c => [c.name, c.count, c.amt]), money: [2] } }
  if (ui.rep === 'stores') { const l = B.spendingByVendor(D, a, b); return { title: 'Spending by store', sub: title, head: ['Paid to', 'Times', 'Total'], rows: l.map(c => [c.name, c.count, c.amt]), money: [2] } }
  if (ui.rep === 'miles') { const l = B.inRange(D.trip, a, b).sort(B.byDate); return { title: 'Mileage log', sub: title, head: ['Date', 'Where and why', 'Miles', 'Deduction'], rows: [...l.map(x => [x.date, x.purpose, +x.miles, B.r2(x.miles * B.rate(D.settings, B.yearOf(x.date)))]), ['Total', '', B.r2(l.reduce((s, x) => s + (+x.miles || 0), 0)), B.r2(l.reduce((s, x) => s + x.miles * B.rate(D.settings, B.yearOf(x.date)), 0))]], money: [3] } }
  const g = D.gifts.slice().sort(B.byDate);
  return { title: 'Gift certificates and packages', sub: 'All time', head: ['Sold', 'Number', 'For', 'Bought by', 'Paid', 'Left'], rows: g.map(x => [x.date, x.code, x.recipient, x.buyer, +x.price || 0, x.kind === 'package' ? `${B.giftLeft(x)} sessions` : money(B.giftLeft(x))]), money: [4] };
}
function reportsV() {
  const r = reportData();
  const periods = [['month', 'This month'], ['lastmonth', 'Last month'], ['quarter', 'This quarter'], ['year', String(ui.year)], ['lastyear', String(ui.year - 1)], ['custom', 'Custom dates']];
  const cell = (v, i) => r.money.includes(i) && typeof v === 'number' ? `<td class="num">${money(v)}</td>` : `<td${typeof v === 'number' ? ' class="num"' : ''}>${esc(/^\d{4}-\d{2}-\d{2}$/.test(v) ? fdateY(v) : v)}</td>`;
  return `<h2>Reports</h2><p class="lead">Ready-made reports, like the ones QuickBooks gives your accountant. Pick one, pick the dates, then print or export it.</p>
  <div class="noprint">${seg('rep', ui.rep, [['pl', 'Profit &amp; loss'], ['month', 'By month'], ['clients', 'By client'], ['stores', 'By store'], ['miles', 'Mileage log'], ['gifts', 'Gift certificates']])}
  ${['month', 'gifts'].includes(ui.rep) ? '' : `<div class="tools"><select id="perSel" aria-label="Dates">${periods.map(([v, l]) => `<option value="${v}"${ui.period === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${ui.period === 'custom' ? `<input type="date" id="pFrom" value="${esc(periodRange()[0])}" aria-label="From"><input type="date" id="pTo" value="${esc(periodRange()[1])}" aria-label="To">` : ''}</div>`}
  <div class="tools"><button class="btn" data-a="printRep">Print or save as PDF</button><button class="btn ghost" data-a="xlsRep">Export to Excel</button><button class="linkb" data-a="csvRep">Plain CSV</button></div></div>
  <section class="report"><div class="printhead"><img src="icon.svg" alt=""><div><b>${esc(D.settings.biz || "Yolanda's Workbook")}</b><span>${esc(r.title)} · ${esc(r.sub)}</span></div></div><h3>${esc(D.settings.biz || "Yolanda's Workbook")} · ${esc(r.title)}</h3><p class="hint">${esc(r.sub)}</p>
  ${r.rows.length ? `<div class="scroll"><table class="rep"><thead><tr>${r.head.map((h, i) => `<th${i && (r.money.includes(i) || typeof r.rows[0][i] === 'number') ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${r.rows.map(row => `<tr class="${row[0] && ui.rep === 'pl' ? 'grp' : ''}${row[0] === 'Total' || row[0] === 'Net profit' || /^Total /.test(row[1]) ? ' sum' : ''}">${row.map(cell).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nothing in this report for these dates.</p>'}
  ${r.note ? `<p class="hint">${esc(r.note)}</p>` : ''}</section>`;
}

// ----- Gift certificates & packages -----
// ----- invoices -----
const invOpen = () => D.invoices.filter(i => IV.statusOf(i, D.income, today()).key !== 'paid');
const invLate = () => D.invoices.filter(i => IV.statusOf(i, D.income, today()).key === 'late');
function invoicesV() {
  const list = D.invoices.slice().sort((x, y) => (y.date || '').localeCompare(x.date || '') || (y.ts || 0) - (x.ts || 0)), st = i => IV.statusOf(i, D.income, today());
  const open = list.filter(i => st(i).key !== 'paid'), owed = B.r2(open.reduce((s, i) => s + (+i.total || 0), 0)), paid = B.r2(list.filter(i => st(i).key === 'paid').reduce((s, i) => s + (+i.total || 0), 0));
  const card = i => { const s = st(i); return `<article class="card gcard"><div class="qh"><b>${esc(i.number)} · ${esc(i.client)}</b>${pill(s.label, s.key === 'paid' ? 'ok' : s.key === 'late' ? 'warn' : '')}</div>
    <div class="hint">${money(i.total)} · ${fdateY(i.date)}${i.sentAt ? ` · emailed to ${esc(i.email)} on ${fdateY(i.sentAt)}` : ''}</div>${i.unconfirmed ? '<div class="hint">Google did not confirm this one. Look in your Gmail Sent folder to be sure it went out.</div>' : ''}
    <div class="hint">${esc((i.items || []).map(x => x.desc).join(', '))}</div>
    <div class="bact">${s.key !== 'paid' ? `<button class="btn" data-a="ivPaid" data-id="${esc(i.id)}">Mark paid</button>` : ''}<button class="btn ghost" data-a="ivEdit" data-id="${esc(i.id)}">${s.key === 'paid' ? 'Send again' : 'Edit or send again'}</button><button class="rb del" data-a="ivRemove" data-id="${esc(i.id)}">Delete</button></div></article>` };
  return `${head('Invoices', '<button class="btn cta" data-a="newInvoice">+ New invoice</button>', 'invoices')}<p class="lead">Email a bill to a client from your own Gmail. It shows up under “Not paid yet” until you mark it paid. Then it counts as income, the day the money came in.</p>
  ${list.length ? `<div class="stats"><div><span>Waiting to be paid</span><b>${money(owed)}</b></div><div><span>Paid</span><b>${money(paid)}</b></div><div><span>Invoices sent</span><b>${list.length}</b></div></div>` : ''}
  ${open.length ? `<h3>Not paid yet</h3><div class="qgrid${asList('invoices')}">${open.map(card).join('')}</div>` : `<p class="empty">${list.length ? 'Everything has been paid.' : 'No invoices yet.<br><button class="btn" data-a="newInvoice" style="margin-top:12px">Send your first invoice</button>'}</p>`}
  ${list.length > open.length ? `<details style="margin-top:16px"><summary><b>Paid (${list.length - open.length})</b></summary><div class="qgrid${asList('invoices')}">${list.filter(i => st(i).key === 'paid').map(card).join('')}</div></details>` : ''}`;
}
const ivRow = (i = {}) => `<div class="ivr"><input class="iD" aria-label="What it was for" placeholder="What it was for" maxlength="120" value="${esc(i.desc)}"><input class="iQ" aria-label="How many" placeholder="Qty" type="number" inputmode="decimal" min="0" step="any" value="${i.qty ?? 1}"><input class="iR" aria-label="Price each" type="number" inputmode="decimal" min="0" step="0.01" placeholder="$" value="${i.rate ?? ''}"><button type="button" class="rb del" data-a="ivDel" aria-label="Remove this line">✕</button></div>`;
const ivItems = () => [...document.querySelectorAll('#ivRows .ivr')].map(r => ({ desc: r.querySelector('.iD').value, qty: r.querySelector('.iQ').value, rate: r.querySelector('.iR').value }));
const ivTotal = () => { const t = $('#ivTot'); if (t) t.textContent = money(IV.total(ivItems())) };
function invoiceForm(id, preset = {}) {
  const inv = id ? D.invoices.find(x => x.id === id) : null; if (id && !inv) return;
  const x = inv || preset, svAll = (D.settings.services || []).filter(s => s.name), date = x.date || today();
  const rows = (x.items && x.items.length ? x.items : [{}]).map(ivRow).join('');
  const f = openSheet(`<h3>${inv ? 'Invoice ' + esc(inv.number) : 'New invoice'}</h3>
    ${field('iClient', 'Client', `<input id="iClient" list="lClient" value="${esc(x.client)}" autocomplete="off" placeholder="Start typing a name"><datalist id="lClient">${opt(uniq(B.clients(D).map(c => c.name)).sort(), '')}</datalist>`)}
    ${field('iTo', 'Their email', `<input id="iTo" type="email" inputmode="email" autocomplete="off" value="${esc(x.email)}" placeholder="name@example.com">`)}
    <div class="two">${field('iDate', 'Invoice date', `<input id="iDate" type="date" value="${esc(date)}">`)}${field('iDue', 'Due date', `<input id="iDue" type="date" value="${esc(inv ? inv.due : IV.addDays(date, 14))}">`)}</div>
    <div class="fr"><label>What it’s for</label>${svAll.some(s => s.price !== '' && s.price != null) ? `<div class="chips" style="margin-bottom:8px">${svAll.map((s, i) => s.price !== '' && s.price != null ? `<button type="button" class="chip big" data-a="ivSvc" data-i="${i}">${esc(s.name)}<b>${money(s.price)}</b></button>` : '').join('')}</div>` : ''}
      <div id="ivRows">${rows}</div><button type="button" class="btn ghost" data-a="ivAdd">+ Add a line</button><div class="ivt"><span>Total</span><b id="ivTot">${money(IV.total(x.items))}</b></div></div>
    ${field('iNote', 'Message', `<textarea id="iNote" rows="3" data-for="${esc(x.client)}">${esc(x.note || IV.noteFor({ client: x.client }))}</textarea>`)}
    ${field('iPay', 'How should they pay you? (shown on the invoice)', `<textarea id="iPay" rows="2" placeholder="e.g. Zelle to 555-123-4567, or cash or check at your next visit">${esc(x.pay ?? D.settings.payNote ?? '')}</textarea>`)}
    <p class="hint">It goes from ${esc(ui.user.email)}. The first time, Google asks you to allow this app to send email. The invoice is added to “Not paid yet” in your income.</p>
    ${sheetBtns(inv ? 'Send again' : 'Send invoice')}`, async () => {
    const client = g('#iClient'); if (!client) return ferr('Please enter the client’s name.');
    const to = g('#iTo'); if (!G.validEmail(to)) return ferr('Please enter their email address.');
    const date = g('#iDate'), due = g('#iDue'); if (!validDate(date)) return ferr('Please choose the invoice date.');
    if (due && !validDate(due)) return ferr('Please choose the due date, or clear it.'); if (due && due < date) return ferr('The due date is before the invoice date.');
    const items = IV.cleanItems(ivItems()); if (!items.length) return ferr('Add at least one line with a description and a price.');
    const pay = g('#iPay').slice(0, 500), text = g('#iNote').slice(0, 1500), number = inv ? inv.number : IV.nextNumber(D.invoices);
    const rec = { id: inv ? inv.id : newId(), number, client: client.slice(0, 80), email: to, date, due, items, total: IV.total(items), pay, note: text, ts: inv ? inv.ts : Date.now() };
    const btn = $('#fSave'); btn.disabled = true; btn.textContent = 'Sending…'; ferr('');
    try {
      const token = await mailToken();
      // Gmail sometimes sends the email but the browser never hears back ("Failed to fetch"). If we are online, trust that it went out.
      let unconfirmed = false;
      try { await G.sendGmail(token, IV.buildMessage({ from: ui.user.email, to, inv: rec, biz: D.settings.biz, text })) }
      catch (e) { if (e && e.name === 'TypeError' && navigator.onLine) unconfirmed = true; else throw e }
      // it sits in her income as "not paid yet" until she marks it paid, so nothing is counted twice
      const incId = (inv && inv.incomeId) || newId(), old = D.income.find(i => i.id === incId);
      if (!old || old.paid === false) put('income', B.clean('income', { id: incId, date: old ? old.date : today(), svcDate: date, paid: false, client: rec.client, service: 'Invoice ' + number, amount: rec.total, tip: 0, method: '', note: old ? old.note : '', ts: old ? old.ts : Date.now() }), true);
      put('invoices', { ...rec, incomeId: incId, sentAt: today(), unconfirmed }, true);
      const key = B.clientKey(client), info = D.clients.find(c => c.id === key); if (!info || !info.email) put('clients', { ...(info || { name: client }), id: key, name: (info && info.name) || client.slice(0, 80), email: to, ts: Date.now() }, true);
      if ((D.settings.payNote || '') !== pay) putSettings({ payNote: pay });
      render(); if (btn.isConnected) closeSheet();
      toast(`Invoice sent to ${to}.`);
    } catch (e) {
      if (e.status === 401) mail = null;
      if (!btn.isConnected) return toast('The invoice was not sent.');
      btn.disabled = false; btn.textContent = inv ? 'Send again' : 'Send invoice';
      ferr(e.code === 'auth/popup-closed-by-user' ? 'Not sent. The Google window was closed.' : e.code === 'auth/popup-blocked' ? 'Allow pop-ups for this page, then tap Send again.' : e.code === 'auth/user-mismatch' ? `Choose ${ui.user.email} in the Google window.` : e.message);
    }
  });
  f.addEventListener('input', e => { if (e.target.closest && e.target.closest('#ivRows')) ivTotal() });
  $('#iClient').onchange = () => { const n = $('#iNote'), was = IV.noteFor({ client: n.dataset.for || '' }); if (n.value === was) { n.value = IV.noteFor({ client: $('#iClient').value }) } n.dataset.for = $('#iClient').value; const c = D.clients.find(k => k.id === B.clientKey($('#iClient').value)); if (c && c.email && !$('#iTo').value) $('#iTo').value = c.email };
  focusFirst(inv ? '#iTo' : '#iClient');
}

function giftsV() {
  const s = B.giftSummary(D), open = s.open.sort(B.byDate).reverse(), done = D.gifts.filter(g => !s.open.includes(g)).sort(B.byDate).reverse();
  const card = g => { const left = B.giftLeft(g), used = g.used || []; return `<article class="card gcard"><div class="qh"><b>${esc(g.code)} · ${g.kind === 'package' ? `${g.sessions}-session package` : `${money(g.value)} gift certificate`}</b>${pill(g.kind === 'package' ? `${plural(left, 'session')} left` : `${money(left)} left`, left ? 'ok' : '')}</div>
    <div class="hint">${g.recipient ? `For ${esc(g.recipient)} · ` : ''}${g.buyer ? `bought by ${esc(g.buyer)} · ` : ''}sold ${fdateY(g.date)} for ${money(g.price)}${g.expires ? ` · good until ${fdateY(g.expires)}` : ''}</div>
    ${used.length ? `<div class="hint">Used: ${used.map(u => `${fdate(u.date)}${g.kind === 'package' ? '' : ' ' + money(u.amount)}`).join(', ')}</div>` : ''}
    ${g.sentAt ? `<div class="hint">Emailed to ${esc(g.email)} on ${fdateY(g.sentAt)}</div>` : ''}
    <div class="bact">${left ? `<button class="btn" data-a="useGift" data-id="${esc(g.id)}">Use it for a session</button><button class="btn ghost" data-a="emailGift" data-id="${esc(g.id)}">${g.sentAt ? 'Send again' : 'Email it'}</button>` : ''}<button class="rb" data-a="editGift" data-id="${esc(g.id)}">Edit</button><button class="rb del" data-del="gifts" data-id="${esc(g.id)}">Delete</button></div></article>` };
  return `${head('Gift certificates &amp; packages', '<button class="btn cta" data-a="sellGift">+ Sell one</button>', 'gifts')}<p class="lead">Sell a gift certificate (a dollar amount) or a package (a set number of sessions), then use it up session by session. The sale counts as income the day it's paid for; using it later adds a $0 session so your client history stays complete.</p>
  ${D.gifts.length ? `<div class="stats"><div><span>Gift certificate money still owed</span><b>${money(s.owedGift)}</b></div><div><span>Package sessions still owed</span><b>${s.owedSessions}</b></div><div><span>Active</span><b>${open.length}</b></div></div>` : ''}
  ${open.length ? `<h3>Active</h3><div class="qgrid${asList('gifts')}">${open.map(card).join('')}</div>` : `<p class="empty">${D.gifts.length ? 'No active gift certificates or packages.' : 'None sold yet.'}</p>`}
  ${done.length ? `<details style="margin-top:16px"><summary><b>Used up (${done.length})</b></summary><div class="qgrid${asList('gifts')}">${done.map(card).join('')}</div></details>` : ''}`;
}

// ----- Settings -----
function settingsV() {
  const y = ui.year, sv = D.settings.services || [];
  return `<h2>Settings</h2><p class="lead">Set these once. Everything else happens on the other screens.</p><div class="grid2" style="margin-top:0"><div>
  <form class="set" id="setF">
  <label>Business name<input id="sBiz" value="${esc(D.settings.biz)}" placeholder="e.g. Healing Hands Massage" maxlength="60"></label>
  <label>Set aside for taxes (% of profit)<input id="sPct" type="number" inputmode="numeric" min="0" max="60" step="1" value="${esc(D.settings.setAside)}"><span class="hint">25–30% is a common rule of thumb for a sole proprietor; your accountant can suggest a better number.</span></label>
  <label>Mileage rate for ${y} (dollars per mile)<input id="sRate" type="number" inputmode="decimal" min="0" max="5" step="0.005" value="${B.rate(D.settings, y)}"><span class="hint">The IRS rate is 72.5¢ for 2026 and 70¢ for 2025. It is announced each December for the coming year.</span></label>
  <div><button class="btn" type="submit">Save settings</button></div></form>
  <section class="card" style="margin-top:24px"><h3>Price list</h3><p class="hint" style="margin-top:0">Your services and prices. When you record a session, tap one and the price fills itself in.</p>
  <form id="svcF"><div id="svcRows">${(sv.length ? sv : [{ name: '60-minute massage', price: '' }, { name: '90-minute massage', price: '' }]).map(svcRow).join('')}</div>
  <div class="tools" style="margin-top:10px"><button type="button" class="btn ghost" data-a="addSvc">+ Add a service</button><button class="btn" type="submit">Save price list</button></div></form></section></div>
  <div><div class="card"><h3>Backup</h3>
    <p class="hint" style="margin-top:0">Your books are saved online and sync between your phone and computer. A backup file is an extra copy to keep somewhere safe (receipt photos and bank details aren't included).</p>
    <div class="tools"><button class="btn" data-a="backup">Download a backup</button><label class="btn ghost" style="display:inline-grid;place-items:center">Restore a backup<input type="file" id="restore" accept=".json,application/json" hidden></label></div>
    <p class="hint">Restoring adds the entries in the file and updates matching ones; it never deletes anything.</p></div>
  <div class="card" style="margin-top:16px"><h3>Bank</h3><p class="hint" style="margin-top:0">${bankPriv && bankPriv.access ? `Linked: ${esc((bankPriv.accounts || []).map(a => a.name).join(', ') || 'checking…')}` : 'Not linked yet.'}</p><a class="btn ghost" href="#bank" style="display:inline-grid;place-items:center;text-decoration:none">Go to Bank</a></div>
  <div class="card" style="margin-top:16px"><h3>Questions</h3><p class="hint" style="margin-top:0">The <b>?</b> Help button lets you email a question to this address when the answers there are not enough.</p><div class="fr" style="margin:0 0 10px"><label for="sHelp">Send questions to</label><input id="sHelp" type="email" inputmode="email" autocomplete="off" value="${esc(D.settings.helpEmail || '')}" placeholder="name@example.com"></div><button class="btn ghost" data-a="saveHelp">Save</button></div>
  <div class="card" style="margin-top:16px"><h3>Account</h3><p class="hint" style="margin-top:0">Signed in as ${esc(ui.user && ui.user.email)}</p><button class="btn ghost" data-a="signout">Sign out</button></div>
  <div class="card" style="margin-top:16px"><h3>Put it on your home screen</h3><p class="hint" style="margin-top:0"><b>iPhone:</b> open this page in Safari, tap the Share button, then <b>Add to Home Screen</b>.<br><b>Computer:</b> in Chrome or Edge, click the install icon at the right end of the address bar.</p></div></div></div>`;
}
const svcRow = s => `<div class="svc"><input class="sN" value="${esc(s.name)}" placeholder="Service" aria-label="Service"><input class="sP" type="number" inputmode="decimal" min="0" step="0.01" value="${s.price ?? ''}" placeholder="Price" aria-label="Price"><button type="button" class="rb del" data-a="rmSvc" aria-label="Remove">✕</button></div>`;

function moreV() {
  const rc = reviewCount(), s = B.giftSummary(D);
  return `<h2>More</h2><p class="lead">Everything else in your books.</p><div class="more">
  <a href="#bank">Bank<span>${rc ? `${plural(rc, 'transaction')} to review` : bankPriv && bankPriv.access ? 'Linked' : 'Link your bank'}</span></a>
  <a href="#trip">Mileage<span>${money(T().mi)} deduction</span></a>
  <a href="#tax">Taxes<span>Quarterly payments &amp; year summary</span></a>
  <a href="#reports">Reports<span>Profit &amp; loss, by client, by store</span></a>
  <a href="#invoices">Invoices<span>${invOpen().length ? `${invOpen().length} not paid yet` : 'Email a bill to a client'}</span></a>
  <a href="#gifts">Gift certificates &amp; packages<span>${s.open.length ? `${s.open.length} active` : 'Sell and track'}</span></a>
  <a href="#settings">Settings &amp; backup<span>Name, prices, backup</span></a></div>`;
}
const VIEWS = { home, income: incomeV, client: clientV, expense: expenseV, bank: bankV, trip: tripV, tax: taxV, reports: reportsV, gifts: giftsV, invoices: invoicesV, settings: settingsV, more: moreV, receipts: receiptsV };

// ---------- forms ----------
const uniq = a => [...new Set(a.filter(Boolean))];
const opt = (list, v) => list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
const field = (id, label, input) => `<div class="fr"><label for="${id}">${label}</label>${input}</div>`;
function openSheet(html, onSubmit) { const f = $('#form'); f.innerHTML = html; f.onsubmit = e => { e.preventDefault(); onSubmit && onSubmit() }; $('#modal').hidden = false; return f }
function closeSheet() { $('#modal').hidden = true; pendingPhoto = null }
const sheetBtns = (label = 'Save') => `<div class="err" id="fErr" role="alert"></div><div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button><button class="btn" type="submit" id="fSave">${label}</button></div>`;
const g = id => ($(id) ? $(id).value.trim() : ''), gn = id => parseFloat(g(id)), ferr = m => { $('#fErr').textContent = m };
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
let pendingPhoto = null;
const focusFirst = sel => { if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => { const el = $(sel); if (el) el.focus() }, 30) };

function openForm(kind, item, preset = {}) {
  const x = item || preset, isNew = !item;
  let body = '';
  if (kind === 'income') {
    const sv = (D.settings.services || []).filter(s => s.name);
    const unpaid = x.paid === false;
    body = field('fDate', unpaid || isNew ? 'Date of the session' : 'Date', `<input id="fDate" type="date" value="${esc(x.svcDate || x.date || today())}" required>`) +
      field('fClient', 'Client name', `<input id="fClient" list="lClient" value="${esc(x.client)}" autocomplete="off" placeholder="Start typing a name"><datalist id="lClient">${opt(uniq(B.clients(D).map(c => c.name)).sort(), '')}</datalist>`) +
      `<div class="fr"><label for="fService">Service</label>${sv.length ? `<div class="chips">${sv.map((s, i) => `<button type="button" class="chip big" data-a="pickSvc" data-i="${i}">${esc(s.name)}${s.price !== '' && s.price != null ? `<b>${money(s.price)}</b>` : ''}</button>`).join('')}</div>` : `<span class="hint">Tip: add your prices in Settings → Price list to fill this in with one tap.</span>`}<input id="fService" list="lServ" value="${esc(x.service)}" autocomplete="off" placeholder="e.g. 60-minute massage"><datalist id="lServ">${opt(uniq([...sv.map(s => s.name), ...D.income.map(i => i.service), ...B.SERVICES]), '')}</datalist></div>` +
      `<div class="two">${field('fAmt', 'Price ($)', `<input id="fAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount ?? ''}">`)}${field('fTip', 'Tip ($)', `<input id="fTip" type="number" inputmode="decimal" min="0" step="0.01" value="${x.tip || ''}" placeholder="0">`)}</div>` +
      `<div class="fr"><label>Payment</label>${seg('payNow', unpaid ? 'later' : 'now', [['now', 'Paid now'], ['later', 'Not paid yet']])}<input type="hidden" id="fPaid" value="${unpaid ? 'later' : 'now'}"></div>` +
      `<div id="methodRow"${unpaid ? ' hidden' : ''}>${field('fMethod', 'Paid by', `<select id="fMethod">${opt(B.PAY_IN, x.method || 'Card')}</select>`)}</div>` +
      field('fNote', 'Note (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  } else if (kind === 'expense') {
    body = field('fDate', 'Date', `<input id="fDate" type="date" value="${esc(x.date || today())}" required>`) +
      field('fVendor', 'Paid to (store or company)', `<input id="fVendor" list="lVen" value="${esc(x.vendor)}" autocomplete="off" placeholder="e.g. Massage Warehouse"><datalist id="lVen">${opt(uniq(D.expense.map(i => i.vendor)).sort(), '')}</datalist>`) +
      field('fCat', 'Category', `<select id="fCat">${B.CATS.map(c => `<option value="${c[0]}"${(x.cat || 'supplies') === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`) +
      `<div class="two">${field('fAmt', 'Amount ($)', `<input id="fAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount ?? ''}">`)}${field('fMethod', 'Paid with', `<select id="fMethod">${opt(uniq([...B.PAY_OUT, x.method]), x.method || 'Debit card')}</select>`)}</div>` +
      `<div class="fr"><label>Receipt</label><div class="photo"><span id="phPrev">${x.photo ? '<span class="hint">Photo saved</span>' : ''}</span><label class="btn ghost">${x.photo ? 'Replace photo' : 'Take or choose a photo'}<input type="file" id="fPhoto" accept="image/*" hidden></label></div>
       <label class="ck"><input type="checkbox" id="fRec"${x.receipt || isNew ? ' checked' : ''}> I have kept the receipt</label></div>` +
      field('fNote', 'What was it for? (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  } else {
    const fav = B.frequentTrips(D);
    body = field('fDate', 'Date', `<input id="fDate" type="date" value="${esc(x.date || today())}" required>`) +
      (fav.length && isNew ? `<div class="fr"><label>Usual trips</label><div class="chips">${fav.map((f, i) => `<button type="button" class="chip big" data-a="pickTrip" data-i="${i}">${esc(f.purpose)}<b>${f.miles} mi</b></button>`).join('')}</div></div>` : '') +
      field('fPurpose', 'Where and why', `<input id="fPurpose" list="lPur" value="${esc(x.purpose)}" autocomplete="off" placeholder="e.g. Home visit – Smith, Oak St"><datalist id="lPur">${opt(uniq(D.trip.map(i => i.purpose)).slice(-30), '')}</datalist>`) +
      field('fMiles', 'Miles (round trip)', `<input id="fMiles" type="number" inputmode="decimal" min="0" step="0.1" value="${x.miles ?? ''}">`) +
      field('fNote', 'Note (optional)', `<input id="fNote" value="${esc(x.note)}">`);
  }
  if (kind === 'expense' && x.scan) body = scanNotice(x.scan) + body;
  const title = { income: isNew ? 'Record a session' : 'Edit session', expense: isNew ? 'Add an expense' : 'Edit expense', trip: isNew ? 'Log a business trip' : 'Edit trip' }[kind];
  openSheet(`<h3>${title}</h3>${body}${sheetBtns()}${kind === 'trip' && !isNew ? `<button type="button" class="btn del wide" data-del="trip" data-id="${esc(item.id)}">Delete this trip</button>` : ''}`, () => {
    const date = g('#fDate'); if (!validDate(date)) return ferr('Please choose a date.');
    let it, bankT = null;
    if (kind === 'income') {
      if (g('#fAmt') === '' || !(gn('#fAmt') >= 0)) return ferr('Please enter the price.');
      const later = g('#fPaid') === 'later';
      it = { client: g('#fClient'), service: g('#fService'), amount: gn('#fAmt'), tip: gn('#fTip') || 0, method: later ? '' : g('#fMethod'), note: g('#fNote') };
      if (later) { it.paid = false; it.svcDate = date } else if (x.svcDate && x.paid !== false) it.svcDate = x.svcDate;
      if (x.giftId) it.giftId = x.giftId;
    }
    else if (kind === 'expense') { if (!(gn('#fAmt') > 0)) return ferr('Please enter the amount.'); bankT = scanBank(x, gn('#fAmt')); it = { vendor: g('#fVendor'), cat: g('#fCat'), amount: gn('#fAmt'), method: g('#fMethod'), receipt: $('#fRec').checked, photo: !!(x.photo || pendingPhoto), note: g('#fNote'), billId: x.billId, bankId: x.bankId || (bankT && bankT.id) } }
    else { if (!(gn('#fMiles') > 0)) return ferr('Please enter the miles driven.'); it = { purpose: g('#fPurpose'), miles: gn('#fMiles'), note: g('#fNote') } }
    const full = B.clean(kind, { ...it, date, id: (item && item.id) || newId(), ts: (item && item.ts) || Date.now() });
    const newPhoto = kind === 'expense' && !!pendingPhoto, bank0 = bankT ? D.bank.find(b => b.id === bankT.id) : null;
    if (newPhoto) setDoc(ref('receipts', full.id), { img: pendingPhoto, ts: Date.now() }).catch(saveErr);
    closeSheet(); if (B.yearOf(date) !== ui.year && B.isPaid(full)) ui.year = B.yearOf(date);
    put(kind, full);
    // Undo puts things back the way they were (an edit that swapped the receipt photo can't be undone)
    toast(bankT ? 'Saved and matched to your bank charge.' : isNew ? 'Saved.' : 'Changes saved.', !isNew && newPhoto ? null : () => {
      if (item) put(kind, item, true); else { del(kind, full.id); if (newPhoto) deleteDoc(ref('receipts', full.id)).catch(() => { }) }
      if (bank0) put('bank', bank0, true);
      render();
    });
    // the bank charge it matches is now taken care of, so it leaves the bank review list
    if (bankT) { const t = D.bank.find(b => b.id === bankT.id); if (t && t.status === 'review') { put('bank', { ...t, status: 'match', link: full.id }, true); learn(t, full.cat); render() } }
  });
  focusFirst(kind === 'income' ? '#fClient' : kind === 'expense' ? '#fVendor' : '#fPurpose');
  if (kind === 'income') $('#fService').onchange = () => { if (!$('#fAmt').value) { const sv = (D.settings.services || []).find(s => s.name === $('#fService').value); const last = sv || [...D.income].sort(B.byDate).reverse().find(i => i.service === $('#fService').value); if (last && (last.price ?? last.amount) !== '') $('#fAmt').value = last.price ?? last.amount } };
  if (kind === 'expense' && x.scan) $('#fAmt').addEventListener('input', syncBankBox);
  if (kind === 'expense') {
    $('#fVendor').onchange = () => { const last = [...D.expense].sort(B.byDate).reverse().find(i => i.vendor === $('#fVendor').value); if (last && isNew) $('#fCat').value = last.cat };
    $('#fPhoto').onchange = async e => {
      const f = e.target.files[0]; if (!f) return; $('#phPrev').innerHTML = '<span class="hint">Preparing photo…</span>'; $('#fSave').disabled = true;
      try { pendingPhoto = await shrink(f); $('#phPrev').innerHTML = '<img alt="Receipt photo">'; $('#phPrev img').src = pendingPhoto; $('#fRec').checked = true }
      catch (err) { pendingPhoto = null; $('#phPrev').innerHTML = `<span class="neg hint">${esc(err.message)}</span>` }
      finally { if ($('#fSave')) $('#fSave').disabled = false }
    };
  }
}

// ----- scan a receipt -----
let dup = null, scanRun = 0;
const scanBank = (x, amt) => { const t = x.scan && x.scan.bank, cb = $('#fBank'); return t && cb && cb.checked && B.r2(-t.amount) === B.r2(amt) ? t : null };
// the bank box only applies while the amount is the one the bank charged
function syncBankBox() {
  const cb = $('#fBank'), t = scanCtx && scanCtx.bank; if (!cb || !t) return;
  const same = B.r2(-t.amount) === B.r2(parseFloat($('#fAmt').value)); cb.disabled = !same; if (!same) cb.checked = false; else if (!cb.dataset.off) cb.checked = true;
  cb.onchange = () => { cb.dataset.off = cb.checked ? '' : '1' };
}
let scanCtx = null;
function scanNotice(sc) {
  scanCtx = sc;
  if (sc.failed) return '<div class="note scan">I couldn’t read this receipt, so please fill it in yourself. The photo is attached.</div>';
  return `<div class="note scan"><b>Here’s what I read from your receipt.</b> Please check it, then save.${sc.noDate ? ' I couldn’t find the date, so check that too.' : ''}${sc.low ? ' I wasn’t sure about the total.' : ''}${sc.why ? '<br>' + esc(sc.why) : ''}</div>` +
    (sc.bank ? `<label class="ck match"><input type="checkbox" id="fBank" checked><span>This is the same as the bank charge <b>${esc(K.niceName(sc.bank.desc))} −${money(-sc.bank.amount)}</b> on ${fdate(sc.bank.date)}. I’ll connect them so it isn’t counted twice.</span></label>` : '') +
    (sc.alt && sc.alt.length ? `<div class="fr"><label>Other amounts on the receipt</label><div class="chips">${sc.alt.map(a => `<button type="button" class="chip big" data-a="pickAmt" data-v="${a}">${money(a)}</button>`).join('')}</div></div>` : '');
}
function scanReceipt() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => { if (inp.files[0]) scanFile(inp.files[0]) };
  inp.click();
}
async function scanFile(file) {
  const run = ++scanRun, live = () => run === scanRun && !$('#modal').hidden && $('#scanSt');
  openSheet(`<h3>Reading your receipt</h3><div class="receipt" id="scanImg"></div><p class="hint" id="scanSt">Getting the photo ready…</p><div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button></div>`);
  pendingPhoto = null;
  const say = t => { const e = live(); if (e) e.textContent = t };
  let photo; try { photo = await shrink(file) } catch (e) { return say(e.message) }
  if (!live()) return;
  $('#scanImg').innerHTML = '<img alt="Receipt photo" style="margin-bottom:12px">'; $('#scanImg img').src = photo;
  say('Reading your receipt. The first time can take a minute or two while the reader downloads; after that it is quick.');
  let items = null;
  try { items = await RC.readPhoto(await (await fetch(photo)).blob()) } catch (e) { }
  if (!live()) return;
  if (!items || !items.length) return scanForm({ failed: true }, photo, null);
  const r = RC.parseReceipt(items), hit = RC.crossCheck(r, D);
  if (hit && hit.expense) return dupSheet(hit.expense, photo, r);
  scanForm(r, photo, hit);
}
function dupSheet(ex, photo, r) {
  dup = { ex, photo, r };
  openSheet(`<h3>You already have this one</h3>
    <div class="card"><b>${esc(ex.vendor)}</b> · ${money(ex.amount)}<div class="hint">${fdateY(ex.date)} · ${esc(B.catName(ex.cat))}${ex.bankId ? ' · from your bank' : ''}${ex.photo ? ' · already has a photo' : ''}</div></div>
    <p>This receipt matches an expense that’s already in your books, so I won’t add it twice.</p>
    <div class="pick"><button type="button" class="bigb" data-a="dupAttach">${ex.photo ? 'Replace its photo with this one' : 'Add this photo to it'}</button><button type="button" class="bigb alt" data-a="dupNew">It’s a different purchase</button></div>
    <div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button></div>`);
}
function scanForm(r, photo, hit) {
  pendingPhoto = photo;
  if (r.failed) openForm('expense', null, { photo: true, scan: r });
  else {
    const bank = hit && hit.bank, amount = hit ? hit.amount : r.total, vendor = r.vendor || (bank ? K.niceName(bank.desc) : '');
    const s = vendor ? K.suggest({ desc: vendor, amount: -amount, date: r.date || today(), noMatch: true }, D) : {};
    openForm('expense', null, { photo: true, vendor, date: r.date || (bank && bank.date) || today(), amount: amount || '', cat: s.cat || 'other', method: r.method || '',
      scan: { bank, alt: (r.alt || []).filter(a => a !== amount), low: r.low && !hit, noDate: !r.date, why: s.action === 'personal' ? s.why : '' } });
  }
  const p = $('#phPrev'); if (p) { p.innerHTML = '<img alt="Receipt photo">'; p.querySelector('img').src = photo }
}

// ----- drives: tap Start, drive, tap End, say whether it was business -----
const LS_ACTIVE = 'wb_drive_active', LS_WAIT = 'wb_drive_wait';
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch (e) { return d } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } };
let drive = null, watchId = null, wakeLock = null, curTrip = null;
const pendingTrips = () => lsGet(LS_WAIT, []);
function waitingTrips() {
  const w = pendingTrips(); if (!w.length) return '';
  return `<div class="note scan"><b>${w.length === 1 ? 'A drive is' : plural(w.length, 'drive') + ' are'} waiting for you.</b> Was it for work?${w.map(t => `<div class="wait"><span>${fdate(t.date)} · <b>${t.miles} miles</b></span><span><button class="btn ghost" data-a="tripReview" data-id="${esc(t.id)}">Decide</button> <button class="rb del" data-a="tripDrop" data-id="${esc(t.id)}">Delete</button></span></div>`).join('')}</div>`;
}
function driveBar() {
  let b = $('#tripbar');
  if (!drive) { if (b) b.remove(); return }
  if (!b) { b = document.createElement('div'); b.id = 'tripbar'; b.className = 'tripbar'; b.setAttribute('role', 'status'); document.body.appendChild(b) }
  const live = watchId != null;
  b.innerHTML = `<span class="dot${live ? '' : ' off'}"></span><div><b>${DR.driveMiles(drive).toFixed(1)} miles</b><div class="hint">${live ? 'Driving. Keep this screen on.' : 'Paused. Tap to start counting again.'}</div></div>${live ? '' : '<button class="btn ghost" data-a="resumeTrip">Resume</button>'}<button class="btn cta" data-a="endTrip">End drive</button>`;
}
function driveSaveState() { lsSet(LS_ACTIVE, drive) }
async function holdScreen() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null }) } } catch (e) { } }
function driveWatch() {
  if (watchId != null || !drive) return;
  watchId = navigator.geolocation.watchPosition(pos => {
    if (!drive) return;
    DR.addFix(drive, { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, t: pos.timestamp || Date.now() });
    driveSaveState(); driveBar();
  }, err => {
    if (err && err.code === 1) { driveUnwatch(); driveBar(); toast('I need your location to count miles. In your phone’s Settings, allow location for this app.') }
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  holdScreen();
}
function driveUnwatch() { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null } if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null } }
function driveHalt() { driveUnwatch(); drive = null; const b = $('#tripbar'); if (b) b.remove() }
function driveInit() {
  const d = lsGet(LS_ACTIVE, null);
  if (d && d.t0 && typeof d.m === 'number' && !drive) { drive = d; d.gaps = (d.gaps || 0) + 1; if (navigator.geolocation) driveWatch(); driveBar() }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !drive) return;
  driveUnwatch(); driveWatch(); driveBar();   // phones stop the GPS when the screen turns off: start it again
});
function driveStart() {
  if (!navigator.geolocation) return toast('This phone’s browser can’t share its location.');
  if (drive) { toast('A drive is already being counted.'); return driveBar() }
  closeSheet();
  navigator.geolocation.getCurrentPosition(pos => {
    drive = DR.newDrive(); drive.date = today();
    DR.addFix(drive, { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, t: pos.timestamp || Date.now() });
    if (!drive.last) drive.last = { lat: pos.coords.latitude, lon: pos.coords.longitude, t: pos.timestamp || Date.now() };
    driveSaveState(); driveWatch(); driveBar(); toast('Counting miles. Keep this screen on while you drive.');
  }, err => toast(err && err.code === 1 ? 'I need your location to count miles. When your phone asks, tap Allow. (You can also turn it on in Settings.)' : 'I couldn’t find your location. Try again outside or near a window.'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
}
function driveResume() { if (drive) { driveWatch(); driveBar() } }
function driveEnd() {
  if (!drive) return;
  const t = { id: newId(), date: drive.date || today(), miles: DR.driveMiles(drive), gaps: drive.gaps || 0 };
  driveHalt(); lsSet(LS_ACTIVE, null);
  driveSheet(t, true);
}
function driveSheet(t, fresh) {
  curTrip = { ...t, fresh: !!fresh };
  openSheet(`<h3>${fresh ? 'Drive finished' : 'Was this drive for work?'}</h3>
    <div class="hint">${fdate(t.date)}</div>
    ${t.miles < 0.1 ? '<div class="note scan">That was under a tenth of a mile. You can type the miles if that’s not right.</div>' : ''}
    ${t.gaps ? '<div class="note scan">The screen was off for part of this drive, so the miles may be too low. Please check the number.</div>' : ''}
    <div class="two">${field('tMiles', 'Miles driven', `<input id="tMiles" type="number" inputmode="decimal" min="0" step="0.1" value="${t.miles}">`)}</div>
    ${field('tWhy', 'Where did you go, and why? (for work drives)', `<input id="tWhy" list="lPur2" autocomplete="off" placeholder="e.g. Home visit – Smith, Oak St"><datalist id="lPur2">${opt(uniq(D.trip.map(i => i.purpose)).slice(-30), '')}</datalist>`)}
    <div class="pick"><button type="button" class="bigb" data-a="tripBiz">Yes, it was for work</button><button type="button" class="bigb alt" data-a="tripPers">No, it was personal</button>${fresh ? '<button type="button" class="bigb alt" data-a="tripLater">I’ll decide later</button>' : ''}</div>
    <div class="err" id="fErr" role="alert"></div>
    <div class="fbtn"><button type="button" class="btn ghost" data-a="close">${fresh ? 'Cancel' : 'Close'}</button></div>`);
}
function driveSave(how) {
  const t = curTrip; if (!t) return;
  const miles = Math.round(parseFloat($('#tMiles').value) * 10) / 10, why = ($('#tWhy').value || '').trim();
  const wait = pendingTrips().filter(p => p.id !== t.id);
  if (how === 'biz') {
    if (!(miles > 0)) return ferr('Please enter the miles.');
    if (!why) return ferr('Please say where you went and why. The IRS wants it written down.');
    const x = B.clean('trip', { id: newId(), date: t.date, purpose: why, miles, note: 'Counted by the phone’s GPS' });
    lsSet(LS_WAIT, wait); curTrip = null; closeSheet(); put('trip', x); toast(`Saved ${miles} business miles.`, () => remove('trip', x.id));
  } else if (how === 'personal') {
    lsSet(LS_WAIT, wait); curTrip = null; closeSheet(); render(); toast('Okay, that one won’t be counted.');
  } else {
    lsSet(LS_WAIT, [...wait, { id: t.id, date: t.date, miles: Number.isFinite(miles) ? miles : t.miles, gaps: t.gaps }]); curTrip = null; closeSheet(); render(); toast('Saved. It’s waiting on the Mileage page.');
  }
}

function markPaidForm(id) {
  const x = D.income.find(i => i.id === id); if (!x) return;
  openSheet(`<h3>Mark as paid</h3><p class="hint" style="margin-top:0">${esc(x.client || 'Client')} · ${esc(x.service)} on ${fdateY(x.svcDate || x.date)}</p>
    ${field('fDate', 'Date the money came in', `<input id="fDate" type="date" value="${today()}">`)}
    <div class="two">${field('fAmt', 'Amount paid ($)', `<input id="fAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount}">`)}${field('fTip', 'Tip ($)', `<input id="fTip" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0">`)}</div>
    ${field('fMethod', 'Paid by', `<select id="fMethod">${opt(B.PAY_IN, 'Card')}</select>`)}${sheetBtns('Mark paid')}`, () => {
    const date = g('#fDate'); if (!validDate(date)) return ferr('Please choose a date.');
    const full = B.clean('income', { ...x, paid: true, svcDate: x.svcDate || x.date, date, amount: gn('#fAmt') || 0, tip: gn('#fTip') || 0, method: g('#fMethod') });
    closeSheet(); put('income', full); toast('Marked as paid.', () => { put('income', x) });
  });
}
function clientForm(key, name) {
  const info = D.clients.find(x => x.id === key) || { name };
  openSheet(`<h3>${key ? 'Client details' : 'Add a client'}</h3>
    ${field('cName', 'Name', `<input id="cName" value="${esc(info.name || name || '')}"${key ? ' readonly' : ''}>`)}
    ${field('cPhone', 'Phone', `<input id="cPhone" type="tel" inputmode="tel" value="${esc(info.phone)}">`)}
    ${field('cEmail', 'Email', `<input id="cEmail" type="email" inputmode="email" value="${esc(info.email)}">`)}
    ${field('cBday', 'Birthday (optional)', `<input id="cBday" value="${esc(info.birthday)}" placeholder="e.g. March 14">`)}
    <div class="fr"><label for="cNotes">Notes</label><textarea id="cNotes" rows="4" placeholder="Pressure preferences, areas to avoid, health notes…">${esc(info.notes)}</textarea></div>${sheetBtns()}`, () => {
    const nm = g('#cName'); if (!nm) return ferr('Please enter a name.');
    const id = key || B.clientKey(nm);
    closeSheet(); put('clients', { id, name: nm.slice(0, 80), phone: g('#cPhone').slice(0, 40), email: g('#cEmail').slice(0, 120), birthday: g('#cBday').slice(0, 40), notes: g('#cNotes').slice(0, 2000), ts: Date.now() });
    toast('Saved.'); if (!key) go('client:' + id);
  });
  focusFirst(key ? '#cPhone' : '#cName');
}
function billForm(b) {
  const x = b || { day: 1, start: today().slice(0, 8) + '01', active: true, cat: 'rent', method: 'Bank transfer' };
  openSheet(`<h3>${b ? 'Edit monthly bill' : 'Add a monthly bill'}</h3>
    ${field('bVendor', 'Paid to', `<input id="bVendor" value="${esc(x.vendor)}" placeholder="e.g. Studio rent – Main St">`)}
    ${field('bCat', 'Category', `<select id="bCat">${B.CATS.map(c => `<option value="${c[0]}"${x.cat === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`)}
    <div class="two">${field('bAmt', 'Amount each month ($)', `<input id="bAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${x.amount ?? ''}">`)}${field('bDay', 'Day of the month', `<input id="bDay" type="number" inputmode="numeric" min="1" max="31" value="${x.day}">`)}</div>
    <div class="two">${field('bStart', 'Starting', `<input id="bStart" type="date" value="${esc(x.start)}">`)}${field('bMethod', 'Paid with', `<select id="bMethod">${opt(B.PAY_OUT, x.method)}</select>`)}</div>
    <label class="ck"><input type="checkbox" id="bActive"${x.active ? ' checked' : ''}> Active (uncheck to pause it)</label>
    <p class="hint">Months already past the start date are added right away, so you can catch up on earlier ones.</p>${sheetBtns()}`, () => {
    if (!g('#bVendor')) return ferr('Please say who the bill is paid to.');
    if (!(gn('#bAmt') > 0)) return ferr('Please enter the amount.');
    const day = Math.round(gn('#bDay')); if (!(day >= 1 && day <= 31)) return ferr('The day should be between 1 and 31.');
    if (!validDate(g('#bStart'))) return ferr('Please choose a starting date.');
    closeSheet(); put('bills', { id: (b && b.id) || newId(), vendor: g('#bVendor').slice(0, 100), cat: g('#bCat'), amount: B.r2(gn('#bAmt')), day, start: g('#bStart'), method: g('#bMethod'), active: $('#bActive').checked, skip: (b && b.skip) || [], ts: Date.now() });
    toast('Monthly bill saved.'); addDueBills();
  });
  focusFirst('#bVendor');
}
function taxPayForm(q, amt) {
  openSheet(`<h3>Record an estimated tax payment</h3><p class="hint" style="margin-top:0">For payment ${q} of ${ui.year}. Record it after you've paid the IRS.</p>
    <div class="two">${field('tAmt', 'Amount paid ($)', `<input id="tAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${+amt || ''}">`)}${field('tDate', 'Date paid', `<input id="tDate" type="date" value="${today()}">`)}</div>
    ${field('tNote', 'Note (optional)', `<input id="tNote" placeholder="e.g. IRS Direct Pay confirmation #">`)}${sheetBtns()}`, () => {
    if (!(gn('#tAmt') > 0)) return ferr('Please enter the amount.'); if (!validDate(g('#tDate'))) return ferr('Please choose a date.');
    const pid = newId(); closeSheet(); put('taxpay', { id: pid, year: ui.year, q: +q, amount: B.r2(gn('#tAmt')), date: g('#tDate'), note: g('#tNote').slice(0, 200), ts: Date.now() }); toast('Payment recorded.', () => { del('taxpay', pid); render() });
  });
}
function giftForm(gift) {
  const n = D.gifts.length + 1, x = gift || { kind: 'gift', code: `GC-${String(n).padStart(4, '0')}`, date: today(), method: 'Card' };
  const sv = (D.settings.services || []).filter(s => s.name && s.price !== '');
  openSheet(`<h3>${gift ? 'Edit' : 'Sell a gift certificate or package'}</h3>
    <div class="fr">${seg('giftKind', x.kind, [['gift', 'Gift certificate ($)'], ['package', 'Package of sessions']])}<input type="hidden" id="gKind" value="${x.kind}"></div>
    <div class="two">${field('gFor', 'For (who will use it)', `<input id="gFor" value="${esc(x.recipient)}">`)}${field('gBy', 'Bought by', `<input id="gBy" list="lClient2" value="${esc(x.buyer)}"><datalist id="lClient2">${opt(uniq(B.clients(D).map(c => c.name)), '')}</datalist>`)}</div>
    <div id="gGift"${x.kind === 'package' ? ' hidden' : ''}>${field('gVal', 'Gift amount ($)', `<input id="gVal" type="number" inputmode="decimal" min="0" step="0.01" value="${x.value ?? ''}">`)}</div>
    <div id="gPack"${x.kind === 'package' ? '' : ' hidden'}><div class="two">${field('gSess', 'Number of sessions', `<input id="gSess" type="number" inputmode="numeric" min="1" step="1" value="${x.sessions ?? 5}">`)}${field('gSvc', 'Service', `<input id="gSvc" list="lServ2" value="${esc(x.service || (sv[0] && sv[0].name) || '')}"><datalist id="lServ2">${opt(sv.map(s => s.name), '')}</datalist>`)}</div></div>
    <div class="two">${field('gPrice', 'Price paid ($)', `<input id="gPrice" type="number" inputmode="decimal" min="0" step="0.01" value="${x.price ?? ''}">`)}${field('gMethod', 'Paid by', `<select id="gMethod">${opt(B.PAY_IN.filter(m => m !== 'Gift certificate'), x.method)}</select>`)}</div>
    <div class="two">${field('gDate', 'Date sold', `<input id="gDate" type="date" value="${esc(x.date)}">`)}${field('gCode', 'Certificate number', `<input id="gCode" value="${esc(x.code)}">`)}</div>
    ${field('gExp', 'Good until (optional)', `<input id="gExp" type="date" value="${esc(x.expires)}">`)}
    ${field('gEmail', 'Email it to (optional)', `<input id="gEmail" type="email" inputmode="email" autocomplete="off" value="${esc(x.email)}" placeholder="name@example.com">`)}${sheetBtns(gift ? 'Save' : 'Sell')}`, () => {
    const kind = g('#gKind'), price = gn('#gPrice'), date = g('#gDate');
    if (!validDate(date)) return ferr('Please choose the date sold.');
    if (kind === 'gift' && !(gn('#gVal') > 0)) return ferr('Please enter the gift amount.');
    if (kind === 'package' && !(Math.round(gn('#gSess')) > 0)) return ferr('Please enter the number of sessions.');
    if (!(price >= 0) || g('#gPrice') === '') return ferr('Please enter the price paid.');
    const email = g('#gEmail').slice(0, 120); if (email && !G.validEmail(email)) return ferr('That email address does not look right.');
    const id = (gift && gift.id) || newId();
    const doc_ = { id, kind, code: g('#gCode').slice(0, 30) || id, recipient: g('#gFor').slice(0, 80), buyer: g('#gBy').slice(0, 80), value: kind === 'gift' ? B.r2(gn('#gVal')) : 0, sessions: kind === 'package' ? Math.round(gn('#gSess')) : 0, service: g('#gSvc').slice(0, 80), price: B.r2(price), method: g('#gMethod'), date, expires: validDate(g('#gExp')) ? g('#gExp') : '', used: (gift && gift.used) || [], ts: (gift && gift.ts) || Date.now(), email, sentAt: (gift && gift.sentAt && gift.email === email) ? gift.sentAt : '' };
    closeSheet(); put('gifts', doc_);
    // the sale is income the day it's paid for
    put('income', B.clean('income', { id: 'gift-' + id, date, client: doc_.buyer || doc_.recipient, service: kind === 'package' ? `Package of ${doc_.sessions} sessions (${doc_.code})` : `Gift certificate ${doc_.code}${doc_.recipient ? ' for ' + doc_.recipient : ''}`, amount: doc_.price, tip: 0, method: doc_.method, note: '' }));
    toast(gift ? 'Saved.' : 'Sold. The payment is in your income.', gift ? null : () => { del('gifts', id); del('income', 'gift-' + id); render() });
    // a new sale, or a new address: show the card so she can check it and send it
    if (email && !doc_.sentAt) emailGiftForm(id);
  });
}
// permission to send is only asked for when she first sends a card; it lasts about an hour
let mail = null;
async function mailToken() {
  if (mail && mail.until > Date.now()) return mail.token;
  const p = new GoogleAuthProvider(); p.addScope('https://www.googleapis.com/auth/gmail.send'); p.setCustomParameters({ login_hint: ui.user.email });
  const res = await reauthenticateWithPopup(auth.currentUser, p);
  const token = GoogleAuthProvider.credentialFromResult(res)?.accessToken;
  if (!token) throw new Error('Google did not give permission to send. Try again.');
  mail = { token, until: Date.now() + 50 * 60e3 };
  return token;
}
function emailGiftForm(id) {
  const gf = D.gifts.find(x => x.id === id); if (!gf) return;
  let card = null;
  openSheet(`<h3>Email this gift card</h3>
    <div class="receipt" id="gcPrev"><p class="empty">Making the card…</p></div>
    ${field('mTo', 'Send to', `<input id="mTo" type="email" inputmode="email" autocomplete="off" value="${esc(gf.email)}" placeholder="name@example.com">`)}
    ${field('mNote', 'Message', `<textarea id="mNote" rows="5">${esc(G.noteFor(gf))}</textarea>`)}
    <p class="hint">It goes from ${esc(ui.user.email)}. The first time, Google asks you to allow this app to send email.</p>
    <div class="fbtn" style="justify-content:flex-start"><button type="button" class="linkb" id="gcSave">Save or share the picture instead</button></div>
    ${sheetBtns('Send')}`, async () => {
    const to = g('#mTo'); if (!G.validEmail(to)) return ferr('Please enter their email address.');
    if (!card) return ferr('The card is still being made. Try again in a moment.');
    const text = g('#mNote').slice(0, 2000), btn = $('#fSave');
    btn.disabled = true; btn.textContent = 'Sending…'; ferr('');
    try {
      const token = await mailToken();
      await G.sendGmail(token, G.buildMessage({ from: ui.user.email, to, subject: G.subjectFor(gf), text, png: card.toDataURL('image/png') }));
      const now = D.gifts.find(x => x.id === id);
      if (now) put('gifts', { ...now, email: to, sentAt: today() });
      if (btn.isConnected) closeSheet();
      toast(`Sent to ${to}.`);
    } catch (e) {
      if (e.status === 401) mail = null;
      if (!btn.isConnected) return toast('The gift card was not sent.');
      btn.disabled = false; btn.textContent = 'Send';
      ferr(e.code === 'auth/popup-closed-by-user' ? 'Not sent. The Google window was closed.' : e.code === 'auth/popup-blocked' ? 'Allow pop-ups for this page, then tap Send again.' : e.code === 'auth/user-mismatch' ? `Choose ${ui.user.email} in the Google window.` : e.message);
    }
  });
  const box = $('#gcPrev');
  G.drawCard(gf, D.settings.biz).then(cv => {
    card = cv; if (!box.isConnected) return;
    box.innerHTML = '<img alt="Gift card preview" style="margin-bottom:14px">'; box.querySelector('img').src = cv.toDataURL('image/png');
  }).catch(() => { box.innerHTML = '<p class="empty">The card could not be drawn.</p>' });
  $('#gcSave').onclick = () => card && card.toBlob(b => sendFile(`Gift card ${String(gf.code).replace(/[^\w -]/g, '')}.png`, b, 'image/png'), 'image/png');
}
function useGiftForm(id) {
  const gf = D.gifts.find(x => x.id === id); if (!gf) return;
  const left = B.giftLeft(gf), sv = (D.settings.services || []).filter(s => s.name);
  openSheet(`<h3>Use ${esc(gf.code)}</h3><p class="hint" style="margin-top:0">${gf.kind === 'package' ? `${plural(left, 'session')} left` : `${money(left)} left`}${gf.recipient ? ' · for ' + esc(gf.recipient) : ''}</p>
    ${field('uDate', 'Date of the session', `<input id="uDate" type="date" value="${today()}">`)}
    ${field('uClient', 'Client', `<input id="uClient" value="${esc(gf.recipient || gf.buyer)}">`)}
    ${field('uSvc', 'Service', `<input id="uSvc" list="lServ3" value="${esc(gf.service || (sv[0] && sv[0].name) || '')}"><datalist id="lServ3">${opt(sv.map(s => s.name), '')}</datalist>`)}
    <div class="two">${gf.kind === 'package' ? '' : field('uAmt', 'Amount used ($)', `<input id="uAmt" type="number" inputmode="decimal" min="0" step="0.01" value="${Math.min(left, +((sv.find(s => s.name === gf.service) || sv[0] || {}).price) || left)}">`)}${field('uTip', 'Tip ($)', `<input id="uTip" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0">`)}</div>${sheetBtns('Use it')}`, () => {
    const date = g('#uDate'); if (!validDate(date)) return ferr('Please choose a date.');
    const amt = gf.kind === 'package' ? 0 : B.r2(gn('#uAmt')); if (gf.kind !== 'package' && !(amt > 0 && amt <= left + 0.001)) return ferr(`The amount should be between $0.01 and ${money(left)}.`);
    const incomeId = newId();
    // no new money changes hands (it was counted when sold), so the session is $0 plus any tip
    put('income', B.clean('income', { id: incomeId, date, client: g('#uClient'), service: `${g('#uSvc') || 'Session'} (paid with ${gf.code})`, amount: 0, tip: gn('#uTip') || 0, method: 'Gift certificate', giftId: gf.id, note: gf.kind === 'package' ? '' : `${money(amt)} used` }), true);
    put('gifts', { ...gf, used: [...(gf.used || []), { date, amount: amt, incomeId }] });
    closeSheet(); toast(`Used. ${gf.kind === 'package' ? plural(left - 1, 'session') : money(left - amt)} left.`, () => { del('income', incomeId); put('gifts', gf) });
  });
}


// ---------- help ----------
// the FAQ sheet: search or browse, jump to the screen, or email Colin a question
const helpGo = go => { closeSheet(); if (go.startsWith('#')) location.hash = go; else if (go.startsWith('new:')) openForm(go.slice(4)); else if (A[go]) A[go]() };
function helpList(q) {
  const box = $('#hlist'); if (!box) return;
  const item = f => `<details class="faq"><summary>${f.q}</summary><div class="ans">${f.a}${f.go ? `<br><button type="button" class="btn ghost" data-a="helpGo" data-go="${esc(f.go)}">${f.goLabel || 'Show me'}</button>` : ''}</div></details>`;
  if (!q.trim()) box.innerHTML = H.TOPICS.map(([k, name]) => `<h4>${name}</h4>${H.FAQ.filter(f => f.t === k).map(item).join('')}`).join('');
  else { const r = H.search(q); box.innerHTML = r.length ? r.map(item).join('') : `<p class="hnone">Nothing matches &ldquo;${esc(q.trim())}&rdquo;. Try fewer or different words, or ask Colin below.</p>` }
  const open = box.querySelector('details'); if (q.trim() && open) open.open = true;
}
function helpSheet() {
  const to = D.settings.helpEmail, canAsk = H.validEmail(to);
  const f = openSheet(`<div class="helps"><h3>How can I help?</h3><p class="lead">Type what you are wondering about, or tap a question.</p>
    <input class="hsearch" id="hq" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search, e.g. receipt, tip, miles" aria-label="Search the help">
    <div class="hlist" id="hlist"></div>
    <div class="hask"><h4>Didn&rsquo;t find your answer?</h4>${canAsk ? `<p class="hint" style="margin:0">Ask Colin. It goes to him as an email from you, and he will reply to you.</p>
      <textarea id="hMsg" rows="4" placeholder="Type your question here" aria-label="Your question"></textarea><div class="err" id="fErr" role="alert"></div>
      <div class="row"><button type="button" class="btn" id="hSend">Send my question</button><a class="linkb" id="hMail" href="#">Use my email app instead</a></div>`
      : `<p class="hint" style="margin:0">Ask Colin for help. (He can switch on a &ldquo;send a question&rdquo; box here in Settings.)</p>`}</div>
    <div class="fbtn"><button type="button" class="btn ghost" data-a="close">Close</button></div></div>`);
  helpList('');
  $('#hq').oninput = e => helpList(e.target.value);
  if (!canAsk) return;
  const text = () => $('#hMsg').value.trim().slice(0, 3000);
  $('#hMail').onclick = e => { const t = text(); if (!t) { e.preventDefault(); return ferr('Type your question first.') } e.currentTarget.href = `mailto:${to}?subject=${encodeURIComponent("A question from Yolanda's Workbook")}&body=${encodeURIComponent(t)}` };
  $('#hSend').onclick = async () => {
    const t = text(); if (!t) return ferr('Type your question first.');
    const btn = $('#hSend'); btn.disabled = true; btn.textContent = 'Sending…'; ferr('');
    try {
      const token = await mailToken();
      await G.sendGmail(token, H.buildQuestion({ from: ui.user.email, to, name: G.OWNER, question: t, where: ui.view }));
      if (btn.isConnected) closeSheet();
      toast('Sent to Colin. He will reply to your email.');
    } catch (e) {
      if (e.status === 401) mail = null;
      if (!btn.isConnected) return toast('Your question was not sent.');
      btn.disabled = false; btn.textContent = 'Send my question';
      ferr(e.code === 'auth/popup-closed-by-user' ? 'Not sent. The Google window was closed.' : e.code === 'auth/popup-blocked' ? 'Allow pop-ups for this page, then tap Send again.' : e.code === 'auth/user-mismatch' ? `Choose ${ui.user.email} in the Google window.` : e.message);
    }
  };
}


// ---------- many receipts at once ----------
// Photos wait in a queue and are read one after another in the background. She checks them on one screen, grouped by store,
// picks a category for each store, and the app adds them all as expenses and remembers each store for next time.
const rv = {};   // what she has typed on the check screen, by receipt id (so it survives the screen redrawing)
const urlCache = new Map();
const photoUrl = r => {
  let u = urlCache.get(r.id);
  if (!u) { const bin = atob(r.photo.split(',')[1]), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); u = URL.createObjectURL(new Blob([a], { type: 'image/jpeg' })); urlCache.set(r.id, u) }
  return u;
};
const dropUrl = id => { const u = urlCache.get(id); if (u) { URL.revokeObjectURL(u); urlCache.delete(id) } };
let rvLate = false;
const RQ = BA.createQueue({ shrink, onChange: () => {
  batchBar();
  const a = document.activeElement;
  if (a && $('#view') && $('#view').contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) rvLate = true;   // don't pull the screen out from under her while she types
  else if (ready()) render();
} });
document.addEventListener('focusout', () => { if (rvLate) setTimeout(() => { const a = document.activeElement; if (rvLate && !(a && $('#view').contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) { rvLate = false; render() } }, 250) });

const rvRows = () => BA.rowsFor(RQ.items, D).map(r => ({ ...r, ...(rv[r.id] || {}) }));
const rvNum = v => { const n = parseFloat(String(v).replace(/[$,\s]/g, '')); return n > 0 ? B.r2(n) : 0 };
const rvPicked = rows => rows.filter(r => r.inc);
function batchPick() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = async () => {
    const files = [...inp.files]; if (!files.length) return;
    closeSheet(); toast(`Getting ${plural(files.length, 'photo')} ready…`);
    const { added, bad } = await RQ.add(files);
    if (added) go('receipts');
    toast(added ? `${plural(added, 'receipt')} added. I'll read ${added === 1 ? 'it' : 'them'} in the background.${bad ? ` ${plural(bad, 'photo')} could not be used.` : ''}` : 'I could not use those photos.');
  };
  inp.click();
}
function batchBar() {
  let b = $('#rcbar'); const c = RQ.counts(), gate = $('#gate');
  if (!c.total || ui.view === 'receipts' || (gate && !gate.hidden)) { if (b) b.remove(); return }
  if (!b) { b = document.createElement('div'); b.id = 'rcbar'; b.className = 'tripbar rcbar'; b.setAttribute('role', 'status'); document.body.appendChild(b) }
  const busy = c.waiting + c.reading, fin = c.done + c.failed;
  b.innerHTML = RQ.error ? `<span class="dot off"></span><div><b>Can’t read receipts right now</b><div class="hint">${esc(RQ.error)}</div></div><button class="btn ghost" data-a="batchRetry">Try again</button>`
    : busy ? `<span class="dot"></span><div><b>Reading receipts… ${fin} of ${c.total}</b><div class="hint">You can keep using the app.</div></div><button class="btn ghost" data-a="goReceipts">Open</button>`
      : `<span class="dot"></span><div><b>${plural(c.total, 'receipt')} ready</b><div class="hint">Check them, then add them to your expenses.</div></div><button class="btn" data-a="goReceipts">Check</button>`;
}
const catSel = (val, attrs) => `<select ${attrs} aria-label="Category"><option value="">Choose a category…</option>${B.CATS.map(c => `<option value="${c[0]}"${val === c[0] ? ' selected' : ''}>${esc(c[1])}</option>`).join('')}</select>`;
function receiptsV() {
  const c = RQ.counts(), rows = rvRows(), { groups, help } = BA.groupRows(rows), busy = c.waiting + c.reading, fin = c.done + c.failed;
  const note = r => [
    r.dup ? `<div class="rn warn">Already in your books: ${esc(r.dup.vendor)} ${money(r.dup.amount)} on ${fdate(r.dup.date)}.${r.dup.photo ? '' : ` <button type="button" class="linkb" data-a="rcAttach" data-id="${esc(r.id)}">Add this photo to it</button>`}</div>` : '',
    r.copy ? '<div class="rn warn">This looks like the same receipt as another one here.</div>' : '',
    r.bank && r.inc !== false ? `<div class="rn ok">Matches a charge from your bank on ${fdate(r.bank.date)}. They will be connected.</div>` : '',
    r.personal ? `<div class="rn">${esc(r.why)} Check “Add” if you want it anyway.</div>` : '',
    r.help ? '<div class="rn warn">I couldn’t read all of this one. Please fill in what’s missing.</div>' : ''].join('');
  const amt = v => typeof v === 'number' ? v.toFixed(2) : esc(v);
  const row = (r, own) => `<div class="rrow${r.inc ? '' : ' off'}" data-row="${esc(r.id)}"><button type="button" class="thumb" data-a="rcPhoto" data-id="${esc(r.id)}" aria-label="Show the photo"><img alt="" src="${photoUrl(r)}"></button>
    <div class="rf">${own ? `<label>Store<input data-rv data-id="${esc(r.id)}" data-f="vendor" value="${esc(r.vendor)}" maxlength="60"></label>${catSel(r.cat, `data-rv data-id="${esc(r.id)}" data-f="cat"`)}` : ''}
    <div class="two"><label>Date<input type="date" data-rv data-id="${esc(r.id)}" data-f="date" value="${esc(r.date)}"></label><label>Amount<input inputmode="decimal" data-rv data-id="${esc(r.id)}" data-f="amount" value="${amt(r.amount)}" placeholder="0.00"></label></div>${note(r)}
    <div class="rside"><label class="ck"><input type="checkbox" data-rv data-id="${esc(r.id)}" data-f="inc"${r.inc ? ' checked' : ''}> Add this one</label><button type="button" class="rb del" data-a="rcDrop" data-id="${esc(r.id)}" aria-label="Throw this receipt away">Throw away</button></div></div></div>`;
  const grp = g => { const f = g.rows[0], inc = g.rows.filter(r => r.inc), tot = inc.reduce((s, r) => s + rvNum(r.amount), 0), label = inc.length === g.rows.length ? plural(g.rows.length, 'receipt') : `${inc.length} of ${g.rows.length} checked`;
    return `<section class="card rg"><div class="rgh"><input class="rgn" data-rvg data-key="${esc(g.key)}" data-f="vendor" value="${esc(f.vendor)}" maxlength="60" aria-label="Store name"><span class="pill">${label} · ${money(tot)}</span></div>
      ${catSel(f.cat, `data-rvg data-key="${esc(g.key)}" data-f="cat"`)}${f.why && !f.personal ? `<div class="hint">${esc(f.why)}</div>` : ''}${g.rows.map(r => row(r, false)).join('')}</section>` };
  return `${head('Receipts to check', `<div class="acts2"><button class="btn ghost" data-a="batchPick">Add more receipts</button></div>`)}
  <p class="lead">Pick a category for each store once. I’ll remember it, so next time these stores fill in by themselves.</p>
  ${busy ? `<section class="card rprog"><b>Reading your receipts… ${fin} of ${c.total}</b><div class="meter"><i style="width:${Math.round(100 * fin / c.total)}%"></i></div><p class="hint" style="margin:6px 0 0">You can leave this screen. The rest will show up here as they are read.${RC.engineMode ? '' : ' The first time takes a minute or two while the reader downloads.'}</p></section>` : ''}
  ${RQ.error ? `<section class="card warnbox"><b>${esc(RQ.error)}</b><div class="bact"><button class="btn" data-a="batchRetry">Try again</button></div></section>` : ''}
  ${!rows.length && !busy ? `<p class="empty">No receipts waiting.<br><button class="btn" data-a="batchPick" style="margin-top:12px">Scan receipts</button></p>` : ''}
  ${groups.map(grp).join('')}
  ${help.length ? `<h3>Need a little help</h3>${help.map(r => `<section class="card rg">${row(r, true)}</section>`).join('')}` : ''}
  ${rows.length ? `<div class="rcsave"><button class="btn big" data-a="rcSave" id="rcSaveBtn">${rvCountText(rows)}</button></div>` : ''}`;
}
const rvCountText = rows => { const n = rvPicked(rows).length; return n ? `Add ${plural(n, 'receipt')} to my expenses` : 'Nothing checked yet' };
// she typed or picked something on the check screen
function rvEdit(t, final) {
  const f = t.dataset.f, val = t.type === 'checkbox' ? t.checked : t.value, all = rvRows();
  const targets = t.dataset.key !== undefined ? all.filter(r => !r.help && r.key === t.dataset.key) : all.filter(r => r.id === t.dataset.id);
  for (const r of targets) {
    rv[r.id] = { ...(rv[r.id] || {}), [f]: val };
    // filling in a row I couldn't read means she wants it added
    if (r.help && f !== 'inc' && String(val).trim() && !(rv[r.id].inc === false)) { rv[r.id].inc = true; const cb = document.querySelector(`input[data-f=inc][data-id="${r.id}"]`); if (cb) cb.checked = true; const el = document.querySelector(`[data-row="${r.id}"]`); if (el) el.classList.remove('off') }
  }
  if (f === 'inc') { const el = document.querySelector(`[data-row="${t.dataset.id}"]`); if (el) el.classList.toggle('off', !val) }
  if (final && f === 'cat' && t.dataset.key === undefined) { /* one receipt's category, nothing else to update */ }
  const btn = $('#rcSaveBtn'); if (btn) btn.textContent = rvCountText(rvRows());
}
document.addEventListener('input', e => { if (e.target.dataset && (e.target.dataset.rv !== undefined || e.target.dataset.rvg !== undefined)) rvEdit(e.target, false) });
document.addEventListener('change', e => { if (e.target.dataset && (e.target.dataset.rv !== undefined || e.target.dataset.rvg !== undefined)) rvEdit(e.target, true) });
function batchPhoto(id) {
  const r = RQ.items.find(i => i.id === id); if (!r) return;
  openSheet(`<h3>Receipt</h3><div class="receipt"><img alt="Receipt photo" src="${photoUrl(r)}"></div><div class="fbtn"><button type="button" class="btn" data-a="close">Close</button></div>`);
}
async function batchDrop(id) {
  const gone = await RQ.remove([id]); delete rv[id];
  toast('Receipt thrown away.', () => RQ.restore(gone));
}
// the receipt is already in her books: keep the photo with that expense and clear this one
function batchAttach(id) {
  const r = rvRows().find(x => x.id === id), it = RQ.items.find(x => x.id === id); if (!r || !r.dup || !it) return;
  const ex = r.dup; setDoc(ref('receipts', ex.id), { img: it.photo, ts: Date.now() }).catch(saveErr); put('expense', { ...ex, photo: true, receipt: true }, true);
  RQ.remove([id]); toast(`Photo added to ${ex.vendor || 'that expense'}.`);
}
function batchSave() {
  const rows = rvRows(), pick = rvPicked(rows);
  if (!pick.length) return toast('Nothing is checked.');
  const flag = (r, why) => { const el = document.querySelector(`[data-row="${r.id}"]`); if (el) { el.classList.add('need'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }) } toast(why) };
  document.querySelectorAll('.rrow.need').forEach(e => e.classList.remove('need'));
  for (const r of pick) {
    if (!String(r.vendor || '').trim()) return flag(r, 'Please type the store name.');
    if (!validDate(r.date)) return flag(r, `Please choose the date for ${r.vendor}.`);
    if (!rvNum(r.amount)) return flag(r, `Please enter the amount for ${r.vendor}.`);
    if (!r.cat) return flag(r, `Choose a category for ${r.vendor}.`);
  }
  const rules0 = D.settings.rules || {}, rules = { ...rules0 }, made = [], banks0 = [], usedBank = new Set(), now = Date.now();
  for (const r of pick) {
    const id = newId(), bk = r.bank && !usedBank.has(r.bank.id) ? D.bank.find(t => t.id === r.bank.id && t.status === 'review') : null;
    if (bk) usedBank.add(bk.id);
    const e = B.clean('expense', { id, date: r.date, vendor: r.vendor.trim(), cat: r.cat, amount: rvNum(r.amount), method: r.method, receipt: true, photo: true, bankId: bk && bk.id, ts: now + made.length });
    setDoc(ref('receipts', id), { img: RQ.items.find(i => i.id === r.id).photo, ts: now }).catch(saveErr);
    put('expense', e, true); made.push(e);
    if (bk) { banks0.push(bk); put('bank', { ...bk, status: 'match', link: id }, true); const kb = K.normDesc(bk.desc); if (kb) rules[kb] = r.cat }
    const k = K.normDesc(r.vendor); if (k) rules[k] = r.cat;
  }
  const firstDate = made.map(e => e.date).sort()[0]; if (firstDate && B.yearOf(firstDate) !== ui.year && !pick.some(r => B.yearOf(r.date) === ui.year)) ui.year = B.yearOf(firstDate);
  const gone = RQ.items.filter(i => pick.some(r => r.id === i.id));
  RQ.remove(gone.map(i => i.id)); for (const i of gone) { delete rv[i.id] }
  putSettings({ rules });
  toast(`Added ${plural(made.length, 'receipt')} to your expenses.`, () => {
    for (const e of made) { del('expense', e.id); deleteDoc(ref('receipts', e.id)).catch(() => { }) }
    for (const t of banks0) put('bank', t, true);
    putSettings({ rules: rules0 }); RQ.restore(gone);
  });
  go('expense');
}
RQ.load();

// ---------- actions ----------
const A = {
  close: closeSheet,
  help: helpSheet, helpGo: b => helpGo(b.dataset.go),
  saveHelp: () => { const v = ($('#sHelp').value || '').trim(); if (v && !H.validEmail(v)) return toast('That email address does not look right.'); putSettings({ helpEmail: v }); toast(v ? 'Saved. The Help box can now send questions.' : 'Saved.') },
  addMenu: () => openSheet(`<h3>What would you like to add?</h3><div class="pick"><button type="button" class="bigb" data-new="income">Record a session</button><button type="button" class="bigb alt" data-a="startTrip">Log a business trip (counts the miles)</button><button type="button" class="bigb alt" data-a="batchPick">Scan receipts</button><button type="button" class="bigb alt" data-a="newInvoice">Send an invoice</button><button type="button" class="bigb alt" data-new="expense">Add an expense</button><button type="button" class="bigb alt" data-a="sellGift">Sell a gift certificate or package</button></div><div class="fbtn"><button type="button" class="btn ghost" data-a="close">Cancel</button></div>`),
  scan: scanReceipt,
  batchPick, batchRetry: () => RQ.retry(), goReceipts: () => go('receipts'), rcSave: batchSave, rcDrop: b => batchDrop(b.dataset.id), rcPhoto: b => batchPhoto(b.dataset.id), rcAttach: b => batchAttach(b.dataset.id),
  startTrip: driveStart, endTrip: driveEnd, resumeTrip: driveResume,
  tripBiz: () => driveSave('biz'), tripPers: () => driveSave('personal'), tripLater: () => driveSave('later'),
  tripDrop: b => { const all = pendingTrips(), t = all.find(p => p.id === b.dataset.id); if (!t) return; lsSet(LS_WAIT, all.filter(p => p !== t)); render(); toast('Drive deleted.', () => { lsSet(LS_WAIT, [...pendingTrips(), t]); render() }) },
  tripReview: b => { const t = pendingTrips().find(p => p.id === b.dataset.id); if (t) driveSheet(t) },
  pickAmt: b => { $('#fAmt').value = b.dataset.v; syncBankBox() },
  dupAttach: () => { if (!dup) return; const { ex, photo } = dup; setDoc(ref('receipts', ex.id), { img: photo, ts: Date.now() }).catch(saveErr); closeSheet(); put('expense', { ...ex, photo: true, receipt: true }); toast(`Photo added to ${ex.vendor || 'that expense'}.`) },
  dupNew: () => { if (dup) scanForm(dup.r, dup.photo, RC.crossCheck(dup.r, { expense: [], bank: D.bank })) },
  lay: b => { ui.lay[b.dataset.p] = b.dataset.m; try { localStorage.setItem('wb_layout', JSON.stringify(ui.lay)) } catch (e) { } render() },
  incMode: b => { ui.incMode = b.dataset.m; ui.q = ''; render() },
  expMode: b => { ui.expMode = b.dataset.m; ui.q = ''; render() },
  bankTab: b => { ui.bankTab = b.dataset.m; render() },
  rep: b => { ui.rep = b.dataset.m; render() },
  repMonth: () => { ui.rep = 'month' },
  payNow: b => { $('#fPaid').value = b.dataset.m; $('#methodRow').hidden = b.dataset.m === 'later'; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b) },
  giftKind: b => { $('#gKind').value = b.dataset.m; $('#gGift').hidden = b.dataset.m !== 'gift'; $('#gPack').hidden = b.dataset.m !== 'package'; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b) },
  pickSvc: b => { const s = (D.settings.services || []).filter(s => s.name)[+b.dataset.i]; if (!s) return; $('#fService').value = s.name; if (s.price !== '' && s.price != null) $('#fAmt').value = s.price; for (const x of b.parentNode.children) x.classList.toggle('on', x === b) },
  pickTrip: b => { const f = B.frequentTrips(D)[+b.dataset.i]; if (f) { $('#fPurpose').value = f.purpose; $('#fMiles').value = f.miles } },
  quickTrip: b => { const f = B.frequentTrips(D)[+b.dataset.i]; if (!f) return; const x = B.clean('trip', { id: newId(), date: today(), purpose: f.purpose, miles: f.miles }); put('trip', x); toast(`Logged ${f.miles} miles for today.`, () => remove('trip', x.id)) },
  bookAgain: b => { const last = [...D.income].sort(B.byDate).reverse().find(i => i.client === b.dataset.c) || {}; openForm('income', null, { client: b.dataset.c, service: last.service, amount: last.amount, method: last.method }) },
  newClient: () => clientForm('', ''),
  editClient: b => { const c = B.clients(D).find(x => x.key === b.dataset.k); clientForm(b.dataset.k, c && c.name) },
  toClients: (b, e) => { e.preventDefault(); ui.incMode = 'clients'; go('income') },
  markPaid: b => markPaidForm(b.dataset.id),
  noReceipt: (b, e) => { e.preventDefault(); ui.flt = 'noreceipt'; ui.cat = ''; ui.q = ''; ui.expMode = 'list'; go('expense') },
  catChip: b => { ui.cat = ui.cat === b.dataset.c ? '' : b.dataset.c; render() },
  photo: b => showReceipt(b.dataset.id),
  newBill: () => billForm(null),
  editBill: b => billForm(D.bills.find(x => x.id === b.dataset.id)),
  taxPay: b => taxPayForm(b.dataset.q, b.dataset.amt),
  sellGift: () => giftForm(null),
  newInvoice: () => invoiceForm(), ivAdd: () => { $('#ivRows').insertAdjacentHTML('beforeend', ivRow()); $('#ivRows').lastElementChild.querySelector('.iD').focus() },
  ivDel: b => { const rows = $('#ivRows'); if (rows.children.length > 1) b.closest('.ivr').remove(); else for (const i of b.closest('.ivr').querySelectorAll('input')) i.value = i.classList.contains('iQ') ? 1 : ''; ivTotal() },
  ivSvc: b => { const s = (D.settings.services || []).filter(s => s.name)[+b.dataset.i]; if (!s) return; const rows = [...document.querySelectorAll('#ivRows .ivr')], blank = rows.find(r => !r.querySelector('.iD').value && !r.querySelector('.iR').value);
    if (blank) { blank.querySelector('.iD').value = s.name; blank.querySelector('.iR').value = s.price === '' || s.price == null ? '' : s.price } else $('#ivRows').insertAdjacentHTML('beforeend', ivRow({ desc: s.name, rate: s.price })); ivTotal() },
  ivEdit: b => invoiceForm(b.dataset.id),
  ivPaid: b => { const i = D.invoices.find(x => x.id === b.dataset.id); if (!i) return; if (!D.income.some(x => x.id === i.incomeId)) return toast('That payment was deleted from your income. Tap Send again to bring it back.'); markPaidForm(i.incomeId) },
  ivRemove: b => {
    const i = D.invoices.find(x => x.id === b.dataset.id); if (!i) return;
    const inc = D.income.find(x => x.id === i.incomeId), undo = [['invoices', i]];
    del('invoices', i.id); if (inc && inc.paid === false) { undo.push(['income', inc]); del('income', inc.id) }
    render(); toast('Invoice deleted.', () => { for (const [k, x] of undo) put(k, x, true); render() });
  },
  editGift: b => giftForm(D.gifts.find(x => x.id === b.dataset.id)),
  useGift: b => useGiftForm(b.dataset.id),
  emailGift: b => emailGiftForm(b.dataset.id),
  addSvc: () => $('#svcRows').insertAdjacentHTML('beforeend', svcRow({ name: '', price: '' })),
  rmSvc: b => b.closest('.svc').remove(),
  syncBank: () => syncBank(true),
  unlinkBank: async () => { await setDoc(privRef(), { access: '', accounts: [], lastSync: '', since: '' }); toast('Bank disconnected. Transactions already brought in stay here.') },
  bank: b => bankAct(b.dataset.id, b.dataset.do, (document.querySelector(`select[data-cat="${CSS.escape(b.dataset.id)}"]`) || {}).value),
  bankNoMatch: b => { const t = D.bank.find(x => x.id === b.dataset.id); if (t) put('bank', { ...t, noMatch: true }) },
  bankUndo: b => bankUndo(b.dataset.id),
  acceptAll: () => {
    const ids = [];
    for (const t of D.bank.filter(t => t.status === 'review')) { const s = K.suggest(t, D); if (s.action === 'match' || s.why || (s.action === 'expense' && s.cat)) { if (bankAct(t.id, s.action, s.cat, true)) ids.push(t.id) } }
    toast(`Done: ${plural(ids.length, 'transaction')} sorted.`, ids.length ? () => { for (const id of ids) bankUndo(id) } : null);
  },
  printRep: () => window.print(),
  xlsRep: () => { const r = reportData(); sendXlsx(`${fileBase()} ${r.title} ${r.sub.replace(/[^\w -]/g, '')}.xlsx`.replace(/\s+/g, ' ').slice(0, 120), [XL.reportSheet(r)]) },
  csvRep: () => { const r = reportData(); sendFile(`${fileBase()} ${r.title} ${r.sub.replace(/[^\w -]/g, '')}.csv`.slice(0, 120), B.toCsv([r.head, ...r.rows]), 'text/csv') },
  dlReceipts: () => dlPackage(''),
  dlPackage: () => dlPackage(ui.pkgM),
  dlEntries: () => sendXlsx(`${fileBase()} ${ui.year} entries.xlsx`, B.entriesSheets(D, ui.year)),
  dlSummary: () => sendXlsx(`${fileBase()} ${ui.year} tax summary.xlsx`, [B.summarySheet(D, ui.year)]),
  dlEntriesCsv: () => sendFile(`${fileBase()} ${ui.year} entries.csv`, B.entriesCsv(D, ui.year), 'text/csv'),
  dlSummaryCsv: () => sendFile(`${fileBase()} ${ui.year} tax summary.csv`, B.summaryCsv(D, ui.year), 'text/csv'),
  backup: () => sendFile(`${fileBase()} backup ${today()}.json`, JSON.stringify({ app: 'yolandas-workbook', version: 2, saved: today(), income: D.income, expense: D.expense, trip: D.trip, clients: D.clients, bills: D.bills, taxpay: D.taxpay, gifts: D.gifts, invoices: D.invoices, settings: { biz: D.settings.biz, setAside: D.settings.setAside, rates: D.settings.rates, services: D.settings.services } }, null, 1), 'application/json'),
  signout: () => { stop(); signOut(auth) },
};
async function restore(file) {
  let j; try { j = JSON.parse(await file.text()) } catch (e) { return toast('That file is not a backup from this app.') }
  const ops = [];
  for (const k of ['income', 'expense', 'trip']) for (const x of (Array.isArray(j[k]) ? j[k] : [])) if (x && typeof x === 'object' && x.id && x.date) ops.push([k, B.clean(k, x)]);
  for (const k of ['clients', 'bills', 'taxpay', 'gifts', 'invoices']) for (const x of (Array.isArray(j[k]) ? j[k] : [])) if (x && typeof x === 'object' && x.id) ops.push([k, JSON.parse(JSON.stringify({ ...x, id: B.cleanId(x.id) }))]);
  if (!ops.length && !j.settings) return toast('That file is not a backup from this app.');
  for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(fdb); for (const [k, x] of ops.slice(i, i + 400)) b.set(ref(k, x.id), x); await b.commit().catch(saveErr) }
  if (j.settings && typeof j.settings === 'object') { const s = j.settings; putSettings({ biz: String(s.biz || D.settings.biz || '').slice(0, 60), setAside: +s.setAside || D.settings.setAside, rates: { ...(D.settings.rates || {}), ...(s.rates || {}) }, ...(Array.isArray(s.services) ? { services: s.services.slice(0, 40).map(v => ({ name: String(v.name || '').slice(0, 80), price: v.price === '' ? '' : B.r2(v.price) })) } : {}) }) }
  toast(`Restored ${ops.length === 1 ? '1 entry' : ops.length + ' entries'}.`);
}
async function importCsv(file) {
  const r = K.fromCsv(await file.text(), 'Bank statement');
  if (r.error) return toast(r.error);
  const have = new Set(D.bank.map(t => t.id)); let n = 0;
  for (const t of r.rows) if (!have.has(t.id)) { put('bank', { ...t, status: 'review', link: '', ts: Date.now() }, true); n++ }
  ui.bankTab = 'review'; render();
  toast(n ? `${plural(n, 'transaction')} to review.` : 'Those transactions were already here.');
}

// ---------- routing & events ----------
function go(view) { if (location.hash !== '#' + view) location.hash = view; else route() }
function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'home', [v, arg = ''] = h.split(':');
  if (v !== ui.view) { if (!(v === 'expense' && ui.flt)) { ui.q = ''; ui.cat = ''; ui.flt = '' } }
  ui.view = VIEWS[v] ? v : 'home'; ui.arg = arg; closeSheet(); render(); window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

document.addEventListener('click', e => {
  const b = e.target.closest('button,a'); if (!b) return;
  if (b.dataset.new) { e.preventDefault(); return openForm(b.dataset.new) }
  if (b.dataset.edit) { const it = D[b.dataset.edit].find(x => x.id === b.dataset.id); if (it) openForm(b.dataset.edit, it); return }
  if (b.dataset.del) { if (!$('#modal').hidden) closeSheet(); return remove(b.dataset.del, b.dataset.id) }
  if (b.dataset.a && A[b.dataset.a]) A[b.dataset.a](b, e);
});
document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; refocus = true; render() } });
document.addEventListener('change', e => {
  const t = e.target, id = t.id;
  if (id === 'catF') { ui.cat = t.value; render() }
  else if (id === 'pkgM') ui.pkgM = t.value
  else if (id === 'nrF') { ui.flt = t.checked ? 'noreceipt' : ''; render() }
  else if (id === 'yearSel') { ui.year = parseInt(t.value, 10); render() }
  else if (id === 'perSel') { ui.period = t.value; render() }
  else if (id === 'pFrom') { ui.from = t.value; render() }
  else if (id === 'pTo') { ui.to = t.value; render() }
  else if (id === 'restore' && t.files[0]) restore(t.files[0]);
  else if (id === 'csvIn' && t.files[0]) { importCsv(t.files[0]); t.value = '' }
  else if (t.dataset.a === 'acctUse') { const accounts = (bankPriv.accounts || []).map(a => a.key === t.dataset.k ? { ...a, use: t.checked } : a); bankPriv = { ...bankPriv, accounts }; setDoc(privRef(), bankPriv).catch(saveErr) }
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'setF') {
    e.preventDefault(); const r = parseFloat($('#sRate').value);
    putSettings({ biz: $('#sBiz').value.trim().slice(0, 60), setAside: Math.max(0, Math.min(60, parseFloat($('#sPct').value) || 0)), rates: { ...(D.settings.rates || {}), ...(r >= 0 ? { [ui.year]: r } : {}) } });
    toast('Settings saved.');
  } else if (f.id === 'svcF') {
    e.preventDefault();
    const services = [...document.querySelectorAll('#svcRows .svc')].map(r => ({ name: r.querySelector('.sN').value.trim().slice(0, 80), price: r.querySelector('.sP').value === '' ? '' : B.r2(r.querySelector('.sP').value) })).filter(s => s.name).slice(0, 40);
    putSettings({ services }); toast('Price list saved.');
  } else if (f.id === 'bankF') {
    e.preventDefault(); const tok = $('#bTok').value.trim(); if (!tok) return toast('Paste the setup token from SimpleFIN first.');
    connectBank(tok, validDate($('#bSince').value) ? $('#bSince').value : '');
  }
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

// Yolanda's Workbook: adding many receipts at once.
// Photos wait in a queue (kept in the browser's own storage so they survive closing the app), a background reader goes
// through them one by one, and rowsFor() lines the results up for her to check, grouped by store.
import { r2, todayStr } from './books.js';
import { normDesc, suggest } from './bank.js';
import * as RC from './receipt.js';

// ---------- the waiting photos, saved in IndexedDB (best effort: the queue still works in memory if that is blocked) ----------
const DB = 'wb_receipts', ST = 'items';
const open = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) });
const run = (mode, fn) => open().then(db => new Promise((ok, no) => {
  const t = db.transaction(ST, mode), rq = fn(t.objectStore(ST));
  t.oncomplete = () => { db.close(); ok(rq && rq.result) }; t.onerror = t.onabort = () => { db.close(); no(t.error) };
}));
const dbAll = () => run('readonly', s => s.getAll()), dbPut = it => run('readwrite', s => s.put(it)), dbDel = id => run('readwrite', s => s.delete(id));
const quiet = p => p.catch(() => { });

export const MAX_AT_ONCE = 60;
const newId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- the queue ----------
// shrink(file) -> JPEG data URL; read(blob) -> OCR items; load() gets the reader ready. All three can be swapped for tests.
export function createQueue({ shrink, read = RC.readPhoto, load = RC.loadEngine, onChange = () => { } } = {}) {
  const q = {
    items: [], error: '', running: false,
    counts() {
      const c = { total: this.items.length, waiting: 0, reading: 0, done: 0, failed: 0 };
      for (const i of this.items) c[i.status === 'queued' ? 'waiting' : i.status]++;
      return c;
    },
    async load() {
      try { this.items = (await dbAll()).sort((a, b) => a.ts - b.ts) } catch (e) { this.items = this.items || [] }
      for (const i of this.items) if (i.status === 'reading') i.status = 'queued';
      onChange(); this.start();
    },
    // files: the photos she picked. Returns how many were added and how many could not be used.
    async add(files) {
      const list = [...files].slice(0, MAX_AT_ONCE), over = Math.max(0, files.length - list.length);
      let added = 0, bad = over, t = Date.now();
      for (const f of list) {
        try { const photo = await shrink(f); const it = { id: newId(), ts: t++, photo, status: 'queued' }; this.items.push(it); quiet(dbPut(it)); added++; onChange() }
        catch (e) { bad++ }
      }
      this.start(); return { added, bad };
    },
    async remove(ids) {
      const gone = this.items.filter(i => ids.includes(i.id));
      this.items = this.items.filter(i => !ids.includes(i.id));
      for (const i of gone) quiet(dbDel(i.id));
      onChange(); return gone;
    },
    async restore(list) { for (const i of list) { this.items.push(i); quiet(dbPut(i)) } this.items.sort((a, b) => a.ts - b.ts); onChange(); this.start() },
    retry() { this.error = ''; onChange(); this.start() },
    // reads the waiting photos one at a time; if the reader itself can't start (no internet), they stay waiting
    async start() {
      if (this.running) return; this.running = true;
      try {
        for (; ;) {
          const next = this.items.find(i => i.status === 'queued'); if (!next) break;
          try { await load() } catch (e) { this.error = 'The receipt reader could not start. Check your internet connection.'; onChange(); break }
          this.error = ''; next.status = 'reading'; onChange();
          try {
            const items = await read(await (await fetch(next.photo)).blob());
            if (items && items.length) { next.result = RC.parseReceipt(items); next.status = 'done' } else next.status = 'failed';
          } catch (e) { next.status = 'failed' }
          quiet(dbPut(next)); onChange();
          await new Promise(r => setTimeout(r, 20));   // let the screen breathe between photos
        }
      } finally { this.running = false; onChange() }
    }
  };
  return q;
}

// ---------- lining the results up for her to check ----------
// One row per finished photo. A row is "help" when the reader wasn't sure of the store, date or total, so she types it herself.
// For a row she hasn't touched, these are the starting values: edits live in the screen's own state (see app.js).
export function rowsFor(items, D, today = todayStr()) {
  const rows = [], seen = new Map();
  for (const it of items) {
    if (it.status !== 'done' && it.status !== 'failed') continue;
    const r = it.result || {}, hit = r.total > 0 ? RC.crossCheck(r, D, today) : null;
    const amount = hit ? hit.amount : (r.total > 0 ? r.total : ''), vendor = r.vendor || (hit && hit.bank ? hit.bank.desc && normDesc(hit.bank.desc).toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : '') || '';
    const key = normDesc(vendor);
    const row = { id: it.id, photo: it.photo, vendor, key, date: r.date || '', amount, method: r.method || '', dup: hit && hit.expense || null, bank: hit && hit.bank || null, copy: false, cat: '', why: '' };
    row.help = it.status === 'failed' || !vendor || !r.date || !(amount > 0) || !!(r.low && !hit);
    // the same receipt photographed twice in this batch
    const sig = `${key}|${row.date}|${r2(+amount || 0)}`;
    if (!row.help && seen.has(sig)) row.copy = true; else if (!row.help) seen.set(sig, it.id);
    // what the app already knows about this store (a rule she taught it, her past expenses, or a good guess)
    if (vendor) {
      const s = suggest({ desc: vendor, amount: -(+amount || 0), date: row.date || today, noMatch: true }, D);
      if (s.action === 'expense') { row.cat = s.cat || ''; row.why = s.why || '' }
      else if (s.action === 'personal') { row.personal = true; row.why = s.why || 'You marked this store as personal.' }
    }
    row.inc = !row.help && !row.dup && !row.copy && !row.personal;
    rows.push(row);
  }
  return rows;
}

// the stores, biggest first; rows she has to fill in herself come after, one by one
export function groupRows(rows) {
  const by = new Map();
  for (const r of rows) if (!r.help) { const g = by.get(r.key) || { key: r.key, rows: [] }; g.rows.push(r); by.set(r.key, g) }
  return { groups: [...by.values()].sort((a, b) => b.rows.length - a.rows.length), help: rows.filter(r => r.help) };
}

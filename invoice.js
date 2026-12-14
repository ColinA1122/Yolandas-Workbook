// Yolanda's Workbook: invoices. Pure helpers (numbering, totals, the email) so they can be tested without the screen.
// The email goes out through the signed-in person's own Gmail, the same way gift cards do (see giftcard.js).
import { OWNER, validEmail } from './giftcard.js';

const r2 = n => Math.round((+n || 0) * 100) / 100;
export const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(r2(n));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const b64 = s => { let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin) };
const wrap = s => s.replace(/.{76}/g, '$&\r\n');
const day = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1) };
export const longDate = s => s ? day(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
export const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };

// a line is { desc, qty, rate }; blank lines are ignored
export const cleanItems = items => (items || []).map(i => ({ desc: String(i.desc || '').trim().slice(0, 120), qty: +i.qty > 0 ? Math.round(+i.qty * 100) / 100 : 1, rate: r2(i.rate) })).filter(i => i.desc && i.rate > 0);
export const lineTotal = i => r2(i.qty * i.rate);
export const total = items => r2(cleanItems(items).reduce((s, i) => s + lineTotal(i), 0));

// INV-0001, INV-0002 ... one past the biggest number used so far
export function nextNumber(list) {
  let n = 0; for (const i of list || []) { const m = /(\d+)\s*$/.exec(String(i.number || '')); if (m) n = Math.max(n, +m[1]) }
  return 'INV-' + String(n + 1).padStart(4, '0');
}

export const subjectFor = inv => oneLine(`Invoice ${inv.number} from ${OWNER}`);
export const noteFor = inv => `Hi${inv.client ? ' ' + String(inv.client).split(/\s+/)[0] : ''},\n\nThank you! Your invoice is below.`;

// ---------- the email ----------
export function bodyText(inv, biz, text) {
  const items = cleanItems(inv.items);
  return [
    text.trim(), '',
    `INVOICE ${inv.number}`, [biz, OWNER].filter(Boolean).join(' · '),
    `Date: ${longDate(inv.date)}`, inv.due ? `Due: ${longDate(inv.due)}` : '', `For: ${inv.client}`, '',
    ...items.map(i => `${i.desc}${i.qty !== 1 ? ' (' + i.qty + ' x ' + money(i.rate) + ')' : ''}  ${money(lineTotal(i))}`),
    '', `TOTAL DUE: ${money(total(items))}`,
    ...(inv.pay ? ['', 'How to pay:', inv.pay.trim()] : []), '',
    `Thank you,`, OWNER].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
export function bodyHtml(inv, biz, text) {
  const items = cleanItems(inv.items), td = 'padding:8px 6px;border-bottom:1px solid #e6dcef;font-size:15px';
  const rows = items.map(i => `<tr><td style="${td}">${esc(i.desc)}${i.qty !== 1 ? `<div style="color:#6b5a78;font-size:13px">${i.qty} × ${money(i.rate)}</div>` : ''}</td><td style="${td};text-align:right;white-space:nowrap">${money(lineTotal(i))}</td></tr>`).join('');
  return `<div style="font-family:Arial,sans-serif;color:#241a2b;max-width:600px;margin:0 auto">
<p style="white-space:pre-wrap;font-size:16px;line-height:1.5">${esc(text)}</p>
<div style="border:1px solid #d9c9e8;border-radius:10px;overflow:hidden">
<div style="background:#3b2649;color:#f6effa;padding:16px 18px"><div style="font-size:13px;letter-spacing:1px;color:#cdb8ea">INVOICE</div><div style="font-size:22px">${esc(inv.number)}</div><div style="font-size:14px;color:#cdb8ea;margin-top:4px">${esc([biz, OWNER].filter(Boolean).join(' · '))}</div></div>
<div style="padding:14px 18px;font-size:14px;line-height:1.6"><b>For:</b> ${esc(inv.client)}<br><b>Date:</b> ${esc(longDate(inv.date))}${inv.due ? `<br><b>Due:</b> ${esc(longDate(inv.due))}` : ''}</div>
<table style="width:100%;border-collapse:collapse;margin:0 12px;width:calc(100% - 24px)">${rows}
<tr><td style="padding:12px 6px;font-size:17px"><b>Total due</b></td><td style="padding:12px 6px;font-size:20px;text-align:right;color:#b8472a"><b>${money(total(items))}</b></td></tr></table>
${inv.pay ? `<div style="background:#f4eefa;padding:14px 18px;font-size:15px;line-height:1.5"><b>How to pay</b><br><span style="white-space:pre-wrap">${esc(inv.pay)}</span></div>` : ''}
</div><p style="font-size:15px;margin-top:16px">Thank you,<br>${esc(OWNER)}</p></div>`;
}

// the whole message the way the Gmail API wants it
export function buildMessage({ from, to, inv, biz, text }) {
  if (!validEmail(to)) throw new Error('That email address does not look right.');
  if (!total(inv.items)) throw new Error('The invoice has no amount on it.');
  const A = 'wb-inv', plain = bodyText(inv, biz, text), html = bodyHtml(inv, biz, text);
  const part = (type, content) => [`Content-Type: ${type}`, 'Content-Transfer-Encoding: base64', '', wrap(b64(content))];
  return [
    ...(validEmail(from) ? [`From: =?UTF-8?B?${b64(OWNER)}?= <${from}>`] : []),
    `To: ${oneLine(to)}`, `Subject: =?UTF-8?B?${b64(subjectFor(inv))}?=`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${A}"`, '',
    `--${A}`, ...part('text/plain; charset="UTF-8"', plain),
    `--${A}`, ...part('text/html; charset="UTF-8"', html),
    `--${A}--`, ''].join('\r\n');
}

// paid / due soon / late, worked out from the income entry the invoice made
export function statusOf(inv, income, today) {
  const x = (income || []).find(i => i.id === inv.incomeId);
  if (x && x.paid !== false) return { key: 'paid', label: 'Paid' };
  if (inv.due && inv.due < today) return { key: 'late', label: 'Past due' };
  return { key: 'open', label: inv.due ? 'Due ' + day(inv.due).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Not paid yet' };
}

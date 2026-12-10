// Yolanda's Workbook: the branded gift card picture and the email that carries it.
// The email goes out through the signed-in person's own Gmail (send-only permission).

// whose name the gift card and its email come from
export const OWNER = 'Yolanda Santiago Kozak';

export const validEmail = s => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(s || '').trim());

const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(+n || 0);
const day = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) };
// what the card is worth, in words
export const worth = g => g.kind === 'package' ? `${g.sessions} ${g.sessions === 1 ? 'session' : 'sessions'}` : money(g.value);

// ---------- barcode (Code 128, set B) ----------
const BARS = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
// widths of alternating bars and spaces, starting with a bar
export function barcode(text) {
  const v = [...String(text)].map(ch => ch.charCodeAt(0) - 32).filter(n => n >= 0 && n <= 94);
  const check = v.reduce((s, n, i) => s + n * (i + 1), 104) % 103;
  return [104, ...v, check, 106].map(n => BARS[n]).join('').split('').map(Number);
}
// black on a white patch, with the blank margin scanners need
function drawBarcode(c, code, cx, y) {
  const w = barcode(code), n = w.reduce((a, b) => a + b, 0), m = Math.max(1, Math.min(4, Math.floor(1080 / (n + 20)))), width = (n + 20) * m;
  c.fillStyle = '#fff'; c.fillRect(cx - width / 2, y, width, 165);
  c.fillStyle = '#000';
  let x = cx - width / 2 + 10 * m;
  w.forEach((k, i) => { if (i % 2 === 0) c.fillRect(x, y + 15, k * m, 100); x += k * m });
  fit(c, code, cx, y + 150, 28, width - 20, s => `600 ${s}px ui-monospace, Menlo, monospace`);
}

// ---------- the picture ----------
const loadImg = src => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src });
// shrink the type until the line fits the card
function fit(c, text, x, y, size, max, font) {
  do { c.font = font(size); size -= 2 } while (c.measureText(text).width > max && size > 18);
  c.fillText(text, x, y);
}
export async function drawCard(g, biz) {
  const W = 1200, H = 750, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  try { await Promise.race([Promise.all([document.fonts.load('500 60px Lexend'), document.fonts.load('600 30px "Nunito Sans"')]), new Promise(r => setTimeout(r, 2500))]) } catch (e) { }
  const head = s => `500 ${s}px Lexend, system-ui, sans-serif`, body = s => `600 ${s}px "Nunito Sans", system-ui, sans-serif`;
  c.fillStyle = '#3b2649'; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#f08a6c'; c.lineWidth = 6; c.strokeRect(30, 30, W - 60, H - 60);
  const logo = await loadImg('icon.svg'); if (logo) c.drawImage(logo, W / 2 - 75, 40, 150, 150);
  c.textAlign = 'center';
  c.fillStyle = '#f6effa'; fit(c, `From ${OWNER}`, W / 2, 232, 52, 1040, head);
  const type = g.kind === 'package' ? 'Massage package' : 'Gift certificate';
  c.fillStyle = '#cdb8ea'; fit(c, [biz, type].filter(Boolean).join('  ·  ').toUpperCase(), W / 2, 283, 28, 1040, body);
  c.fillStyle = '#f08a6c'; fit(c, worth(g), W / 2, 395, 110, 1040, head);
  c.fillStyle = '#f6effa';
  const who = [g.recipient && `For ${g.recipient}`, g.buyer && g.buyer !== g.recipient && `Given by ${g.buyer}`, g.kind === 'package' && g.service].filter(Boolean).join('   ·   ');
  if (who) fit(c, who, W / 2, 455, 34, 1040, body);
  drawBarcode(c, String(g.code), W / 2, 488);
  c.fillStyle = '#cdb8ea';
  if (g.expires) fit(c, `Good until ${day(g.expires)}`, W / 2, 693, 26, 1040, body);
  return cv;
}

// ---------- the email ----------
const oneLine = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const b64 = s => { let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin) };
const wrap = s => s.replace(/.{76}/g, '$&\r\n');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const subjectFor = g => oneLine(`${g.buyer && g.buyer !== g.recipient ? g.buyer + ' sent you a' : 'Your'} gift from ${OWNER}`);
export const noteFor = g => `Hi${g.recipient ? ' ' + g.recipient : ''},\n\nHere is your ${g.kind === 'package' ? 'massage package' : 'gift certificate'} from ${OWNER}, good for ${worth(g)}. Show this email or give the number ${g.code} when you come in.`;

// png is a data: URL. Returns the whole message the way the Gmail API wants it.
export function buildMessage({ from, to, subject, text, png }) {
  if (!validEmail(to)) throw new Error('That email address does not look right.');
  const R = 'wb-related', A = 'wb-alt';
  const html = `<div style="font-family:Arial,sans-serif;color:#241a2b;max-width:600px"><p style="white-space:pre-wrap;font-size:16px;line-height:1.5">${esc(text)}</p><img src="cid:giftcard" alt="Gift card" width="600" style="width:100%;max-width:600px;border-radius:14px"></div>`;
  const part = (type, content, extra = []) => [`Content-Type: ${type}`, 'Content-Transfer-Encoding: base64', ...extra, '', wrap(content)];
  const mime = [
    ...(validEmail(from) ? [`From: =?UTF-8?B?${b64(OWNER)}?= <${from}>`] : []),
    `To: ${oneLine(to)}`, `Subject: =?UTF-8?B?${b64(oneLine(subject))}?=`, 'MIME-Version: 1.0', `Content-Type: multipart/related; boundary="${R}"`, '',
    `--${R}`, `Content-Type: multipart/alternative; boundary="${A}"`, '',
    `--${A}`, ...part('text/plain; charset="UTF-8"', b64(text)),
    `--${A}`, ...part('text/html; charset="UTF-8"', b64(html)),
    `--${A}--`,
    `--${R}`, ...part('image/png; name="gift-card.png"', png.split(',')[1], ['Content-ID: <giftcard>', 'Content-Disposition: inline; filename="gift-card.png"']),
    `--${R}--`, ''];
  return mime.join('\r\n');
}
export async function sendGmail(token, message, fetchFn = fetch) {
  const res = await fetchFn('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'message/rfc822' }, body: message });
  if (res.ok) return;
  const why = await res.text().catch(() => '');
  const e = new Error(/accessNotConfigured|SERVICE_DISABLED|has not been used/i.test(why) ? "Emailing isn't switched on for this app yet."
    : res.status === 401 || res.status === 403 ? 'Google did not allow the email. Tap Send again and allow “Send email on your behalf”.'
      : `Gmail said ${res.status}. Try again in a minute.`);
  e.status = res.status; throw e;
}

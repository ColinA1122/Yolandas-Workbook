// Yolanda's Workbook: the branded gift card picture and the email that carries it.
// The email goes out through the signed-in person's own Gmail (send-only permission).

export const validEmail = s => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(s || '').trim());

const money = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(+n || 0);
const day = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) };
// what the card is worth, in words
export const worth = g => g.kind === 'package' ? `${g.sessions} ${g.sessions === 1 ? 'session' : 'sessions'}` : money(g.value);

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
  const logo = await loadImg('icon.svg'); if (logo) c.drawImage(logo, W / 2 - 85, 45, 170, 170);
  c.textAlign = 'center';
  c.fillStyle = '#f6effa'; fit(c, biz, W / 2, 268, 54, 1040, head);
  c.fillStyle = '#cdb8ea'; c.font = body(28); c.fillText(g.kind === 'package' ? 'M A S S A G E   P A C K A G E' : 'G I F T   C E R T I F I C A T E', W / 2, 322);
  c.fillStyle = '#f08a6c'; fit(c, worth(g), W / 2, 465, 130, 1040, head);
  c.fillStyle = '#f6effa';
  const who = [g.recipient && `For ${g.recipient}`, g.buyer && g.buyer !== g.recipient && `From ${g.buyer}`].filter(Boolean).join('   ·   ');
  if (who) fit(c, who, W / 2, 545, 38, 1040, body);
  if (g.kind === 'package' && g.service) fit(c, g.service, W / 2, 595, 30, 1040, body);
  c.fillStyle = '#cdb8ea';
  fit(c, [`No. ${g.code}`, g.expires && `Good until ${day(g.expires)}`].filter(Boolean).join('   ·   '), W / 2, 670, 28, 1040, body);
  return cv;
}

// ---------- the email ----------
const oneLine = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const b64 = s => { let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin) };
const wrap = s => s.replace(/.{76}/g, '$&\r\n');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const subjectFor = (g, biz) => oneLine(`${g.buyer && g.buyer !== g.recipient ? g.buyer + ' sent you a' : 'Your'} gift from ${biz}`);
export const noteFor = (g, biz) => `Hi${g.recipient ? ' ' + g.recipient : ''},\n\nHere is your ${g.kind === 'package' ? 'massage package' : 'gift certificate'} from ${biz}, good for ${worth(g)}. Show this email or give the number ${g.code} when you come in.`;

// png is a data: URL. Returns the whole message the way the Gmail API wants it.
export function buildMessage({ to, subject, text, png }) {
  if (!validEmail(to)) throw new Error('That email address does not look right.');
  const R = 'wb-related', A = 'wb-alt';
  const html = `<div style="font-family:Arial,sans-serif;color:#241a2b;max-width:600px"><p style="white-space:pre-wrap;font-size:16px;line-height:1.5">${esc(text)}</p><img src="cid:giftcard" alt="Gift card" width="600" style="width:100%;max-width:600px;border-radius:14px"></div>`;
  const part = (type, content, extra = []) => [`Content-Type: ${type}`, 'Content-Transfer-Encoding: base64', ...extra, '', wrap(content)];
  const mime = [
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

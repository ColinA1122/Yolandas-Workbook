// Yolanda's Workbook: the Help sheet's questions and answers, and the plain email a question goes out in.
// Answers are plain HTML written by us (never typed by a user), so they can hold <b> and line breaks.
// go: a screen to jump to ("#expense"), or an action name from app.js.

export const TOPICS = [
  ['start', 'Getting started'],
  ['money', 'Sessions & money in'],
  ['exp', 'Expenses & receipts'],
  ['miles', 'Mileage'],
  ['bank', 'Bank'],
  ['gift', 'Gift certificates'],
  ['tax', 'Taxes & your accountant'],
  ['fix', 'Fixing mistakes'],
  ['phone', 'Phone & sign-in']
];

export const FAQ = [
  // ---- getting started
  { t: 'start', q: 'Where do I start?', k: 'begin first new setup',
    a: 'Three small steps are enough:<br>1. Open <b>Settings</b> and type your business name and your prices.<br>2. Tap the big <b>+</b> button and choose <b>Record a session</b> after each massage.<br>3. Save receipts as you get them (tap <b>Scan receipts</b>).<br>That is all the app needs from you. It adds everything up for tax time.', go: '#settings', goLabel: 'Open Settings' },
  { t: 'start', q: 'What do the screens do?', k: 'menu sections tabs navigation more where find',
    a: '<b>Dashboard</b> (Home): how you are doing this year.<br><b>Sessions &amp; clients</b>: money coming in.<br><b>Expenses</b>: money you spent on the business.<br><b>Bank</b>: charges from your bank to sort.<br><b>Mileage</b>: miles you drove for work.<br><b>Taxes</b>: what to set aside and the year summary.<br><b>Reports</b>: printable reports.<br><b>Gift certificates</b>: sell and track them.<br>On a phone, tap <b>More</b> at the bottom right to see the ones that do not fit.' },
  { t: 'start', q: 'What is the big + button?', k: 'plus add create new',
    a: 'It is the quickest way to add anything: a session, an expense, a receipt photo, a drive, a trip, or a gift certificate. On a computer it is the <b>Create New</b> button in the purple column.' },
  { t: 'start', q: 'What does the year box at the top do?', k: 'year change 2025 2026 last year',
    a: 'It chooses which year you are looking at. Pick last year to see last year&rsquo;s numbers. Nothing is lost when you switch.' },
  { t: 'start', q: 'Is my information safe? Who can see it?', k: 'safe private secure security who sees',
    a: 'Your books are saved online under your Google sign-in. Only the account that was set up for them can open them. Your bank, if you link it, is read-only: nothing can move money.' },

  // ---- sessions
  { t: 'money', q: 'How do I email an invoice to a client?', k: 'invoice bill email send client charge pay owe',
    a: 'Tap the big <b>+</b> and choose <b>Send an invoice</b> (or open <b>More &gt; Invoices</b>). Pick the client, tap the services (or type a line and a price), and tap <b>Send invoice</b>. It goes from your own Gmail with your name on it, and has a table of what the bill is for, the total, the due date, and how to pay you.<br>The first time, Google asks you to allow the app to send email.', go: 'newInvoice', goLabel: 'Send an invoice' },
  { t: 'money', q: 'The client paid my invoice. What now?', k: 'invoice paid mark received money owe unpaid',
    a: 'Open <b>Invoices</b> and tap <b>Mark paid</b> on it (or tap <b>Mark paid</b> under <b>Not paid yet</b> on the Dashboard). Choose the day the money came in and how they paid. Only then does it count as income. Until then it is listed as money you are still waiting for.', go: '#invoices', goLabel: 'Open Invoices' },
  { t: 'money', q: 'I made a mistake on an invoice I already sent', k: 'invoice wrong fix edit change resend again correct delete',
    a: 'Open <b>Invoices</b>, tap <b>Edit or send again</b>, fix the lines, and tap <b>Send again</b>. The client gets a new email with the corrected invoice and it keeps the same number. (Tell them to ignore the first one.) <b>Delete</b> removes it from your list but does not unsend the email.', go: '#invoices', goLabel: 'Open Invoices' },
  { t: 'money', q: 'How do I record a massage I gave?', k: 'session income client record add payment paid',
    a: 'Tap the big <b>+</b> and choose <b>Record a session</b>. Pick or type the client, choose the service (the price fills in), add a tip if there was one, choose how they paid, and tap Save.', go: 'new:income', goLabel: 'Record a session' },
  { t: 'money', q: 'A client tipped me. Where does the tip go?', k: 'tip gratuity',
    a: 'Type it in the <b>Tip</b> box when you record the session. Tips count as income, so they are included in your totals and your tax summary.' },
  { t: 'money', q: 'A client has not paid yet', k: 'unpaid owe later invoice pending paid mark',
    a: 'When you record the session, choose <b>Not paid yet</b>. It stays on your list marked <b>Not paid</b>. When they pay, open it and tap <b>Mark paid</b>.' },
  { t: 'money', q: 'How do I see what one client has paid me?', k: 'client history total visits',
    a: 'Open <b>Sessions &amp; clients</b> and tap the client&rsquo;s name. You will see every visit and what they have paid.', go: '#income', goLabel: 'Open Sessions' },
  { t: 'money', q: 'What are the prices in the list for?', k: 'price list services prices',
    a: 'They save typing. When you record a session you tap a service and its price fills itself in. Change them any time in <b>Settings &rarr; Price list</b>.', go: '#settings', goLabel: 'Open Settings' },

  // ---- expenses
  { t: 'exp', q: 'How do I add an expense?', k: 'expense spent bought purchase add',
    a: 'Tap the big <b>+</b> and choose <b>Add an expense</b>. Type the store, the amount and pick what it was for. If you are not sure which, choose the closest one or <b>Other business expense</b>.', go: 'new:expense', goLabel: 'Add an expense' },
  { t: 'exp', q: 'How do I scan a receipt?', k: 'scan receipt photo camera picture ocr',
    a: 'Tap <b>Scan receipts</b> (on Expenses, the Dashboard or the big +) and pick or take a photo. Lay the receipt flat, in good light, filling the screen. The app reads the store, date and total. When it is done, tap <b>Check</b> in the bar at the bottom, look over what it read, and tap <b>Save</b>.<br>The very first time can take a minute or two while the reader downloads, and it needs internet. After that it is quicker.', go: 'batchPick', goLabel: 'Scan receipts' },
  { t: 'exp', q: 'Can I add a pile of receipts at once?', k: 'many multiple batch bulk upload several pile stack photos background',
    a: 'Yes. On <b>Expenses</b> tap <b>Scan receipts</b> (or use the big <b>+</b>). Pick as many photos as you like. The app reads them one by one in the background, so you can keep using it.<br>When they are read, tap <b>Check</b> in the bar at the bottom (or the <b>Receipts to check</b> item on the Dashboard). The receipts are grouped by store. Pick a category for each store, look over the dates and amounts, and tap <b>Add</b>. The app remembers each store, so next time the category fills in by itself.<br>If you close the app before it finishes, it picks up where it left off the next time you open it.', go: 'batchPick', goLabel: 'Scan receipts' },
  { t: 'exp', q: 'What do the notes on the receipts mean?', k: 'already in your books matches bank charge same receipt help couldnt read personal batch check',
    a: '<b>Already in your books</b>: you entered this purchase already, so it is left unchecked. You can add the photo to the existing one.<br><b>Matches a charge from your bank</b>: it will be connected to that charge so it is not counted twice.<br><b>Looks like the same receipt</b>: you took two photos of one receipt.<br><b>I couldn&rsquo;t read all of this one</b>: type in what is missing, then it is added. Uncheck <b>Add</b> on any you want to skip, or tap the <b>&#10005;</b> to throw it away.' },
  { t: 'exp', q: 'The scan got something wrong', k: 'scan wrong incorrect total date store fix edit',
    a: 'That can happen with crumpled or faded receipts. Just fix the store, date or amount in the form before you save. If the total is wrong, look under the amount for the other numbers it saw and tap the right one. If it could not read the receipt at all, the form still opens with your photo attached, so you can type it in.' },
  { t: 'exp', q: '&ldquo;You already have this one&rdquo; popped up', k: 'duplicate already same twice',
    a: 'The app noticed an expense with the same amount around the same date, so you may have entered it already. Choose <b>Add this photo to it</b> if it is the same purchase, or <b>It&rsquo;s a different purchase</b> to keep going.' },
  { t: 'exp', q: 'What counts as a business expense?', k: 'deduct deductible business what counts allowed write off oils linens table',
    a: 'Things you buy to do your work, for example: oils, lotions and linens, laundry, your massage table and equipment, continuing education classes, license and membership fees, liability insurance, studio or room rent, booking software, card fees, advertising, and the business share of your phone.<br>Personal things (groceries, your own clothes) do not count. If you are not sure, keep the receipt and ask your accountant.' },
  { t: 'exp', q: 'Should I keep the paper receipt?', k: 'paper keep throw away photo',
    a: 'A clear photo saved with the expense is usually fine, but ask your accountant. Keep the photo attached to the expense so you can find it at tax time.' },
  { t: 'exp', q: 'How do I add a photo to an expense I already entered?', k: 'attach photo receipt existing edit',
    a: 'Open <b>Expenses</b> and tap <b>Add photo</b> on the expense (the Receipt column).', go: '#expense', goLabel: 'Open Expenses' },

  // ---- mileage
  { t: 'miles', q: 'How do I count my miles with my phone?', k: 'mileage drive gps start end trip track',
    a: 'Tap <b>Log a business trip (counts the miles)</b> before you leave. Keep the app open and the screen on while you drive (put the phone in a holder, plugged in). When you arrive tap <b>End drive</b>. Then say where you went and why, and tap <b>Yes, it was for work</b>.<br>An iPhone only tracks while the app is on the screen. If the screen goes dark, the app still counts, but it may guess a straight line and will tell you.', go: 'startTrip', goLabel: 'Log a business trip' },
  { t: 'miles', q: 'I forgot to start the drive', k: 'forgot manual add trip log miles missed',
    a: 'No problem. Tap <b>Log a business trip</b> and then <b>End drive</b> right away. On the next screen you can type the real miles yourself (a map app can tell you the distance) and where you went. You can also fix a saved trip any time on <b>Mileage</b>.', go: 'startTrip', goLabel: 'Log a business trip' },
  { t: 'miles', q: 'Which drives count for work?', k: 'count business miles commute personal deduct which',
    a: 'Usually these count: driving to buy supplies, to the bank for the business, to a client&rsquo;s home or another work location, or to a class. Your regular drive between home and your normal workplace usually does not. Your accountant can tell you for your situation.' },
  { t: 'miles', q: 'What does &ldquo;I&rsquo;ll decide later&rdquo; do?', k: 'later decide waiting drive',
    a: 'It keeps the drive on this phone, listed on the <b>Mileage</b> page, until you choose <b>Decide</b> (work or personal) or <b>Delete</b>.', go: '#trip', goLabel: 'Open Mileage' },
  { t: 'miles', q: 'How is the mileage deduction worked out?', k: 'rate cents per mile irs deduction',
    a: 'Miles times the IRS rate for that year. The rate is in <b>Settings</b>. The IRS announces it each December for the coming year.', go: '#settings', goLabel: 'Open Settings' },

  // ---- bank
  { t: 'bank', q: 'What is the Bank screen for?', k: 'bank transactions review sort categorize link connect',
    a: 'It is optional. Your bank&rsquo;s charges and deposits can show up here so you can sort them in one tap each: <b>Business expense</b>, <b>Personal</b>, <b>Already in my sessions</b>, or <b>Add as income</b>. Nothing can move money.', go: '#bank', goLabel: 'Open Bank' },
  { t: 'bank', q: 'How do I get my bank&rsquo;s charges in?', k: 'simplefin csv statement upload connect link',
    a: 'Two ways. Either connect through <b>SimpleFIN Bridge</b> (a small monthly fee, read-only), or download a <b>CSV</b> statement from your bank&rsquo;s website and choose it on the Bank screen. Colin can help with the first setup.', go: '#bank', goLabel: 'Open Bank' },
  { t: 'bank', q: 'What does &ldquo;Yes, same one&rdquo; mean?', k: 'match same already entered duplicate bank',
    a: 'The app found an expense you already entered with the same amount and date. Tapping <b>Yes, same one</b> links them so the charge is not counted twice.' },

  // ---- gift certificates
  { t: 'gift', q: 'How do I sell a gift certificate?', k: 'gift certificate sell package sessions',
    a: 'Tap the big <b>+</b>, then <b>Sell a gift certificate or package</b>. Choose a dollar amount or a number of sessions, type who it is for, and the price paid. The sale counts as income that day.', go: 'sellGift', goLabel: 'Sell a gift certificate' },
  { t: 'gift', q: 'How do I email a gift card?', k: 'email send gift card barcode',
    a: 'After you save the gift certificate, type the person&rsquo;s email and tap <b>Send</b>. It goes out from your own Gmail with a picture of the card and a barcode.<br>The <b>first time</b>, Google asks you to allow sending email and may say <b>&ldquo;Google hasn&rsquo;t verified this app.&rdquo;</b> That is expected: tap <b>Advanced</b>, then <b>continue</b>, then allow.' },
  { t: 'gift', q: 'A client brings in a gift certificate. What do I do?', k: 'redeem use gift card client brought balance left',
    a: 'Open <b>Gift certificates</b>, find it, and tap <b>Use it for a session</b>. The app records the session and subtracts it. It shows how much (or how many sessions) is left.', go: '#gifts', goLabel: 'Open Gift certificates' },
  { t: 'gift', q: 'I made a gift card by mistake', k: 'delete wrong mistake remove gift',
    a: 'Open <b>Gift certificates</b> and tap <b>Delete</b> on it. Also delete the matching income entry on <b>Sessions &amp; clients</b> (it says &ldquo;Gift certificate&rdquo; in the service), or your income will be too high.', go: '#gifts', goLabel: 'Open Gift certificates' },

  // ---- taxes
  { t: 'tax', q: 'How much should I set aside for taxes?', k: 'set aside percent save quarterly estimated how much',
    a: 'The <b>Taxes</b> screen shows a suggested amount for each of the four yearly payments, based on the percentage in <b>Settings</b> (25&ndash;30% of profit is a common starting point). It is a guide, not your exact bill, so check with your accountant.', go: '#tax', goLabel: 'Open Taxes' },
  { t: 'tax', q: 'How do I record a tax payment I made?', k: 'estimated payment paid irs quarterly record',
    a: 'On <b>Taxes</b>, tap <b>Record a payment</b> under the quarter you paid. Pay the IRS itself at irs.gov/payments (your state may want a payment too).', go: '#tax', goLabel: 'Open Taxes' },
  { t: 'tax', q: 'What do I give my accountant at tax time?', k: 'accountant schedule c export excel pdf summary tax time year end give',
    a: 'Go to <b>Taxes</b> and scroll to <b>Year summary for your tax return</b>. Tap <b>Download tax package</b> in the <b>Tax package</b> box and send the file to your accountant. It has the summary, your expenses and the receipt photos.', go: '#tax', goLabel: 'Open Taxes' },
  { t: 'tax', q: 'How do I download all my receipt photos and expenses?', k: 'receipt photos download export zip save all pictures images accountant backup tax package month',
    a: 'Open <b>Taxes</b> and find the <b>Tax package</b> box. Pick <b>All of the year</b> or a single month, then tap <b>Download tax package</b>. You get one zip file with an Excel file (your summary, expenses, income and mileage) and a folder of your receipt photos. In the Expenses sheet, the <b>Photo file</b> column says which photo belongs to which expense. On an iPhone, choose <b>Save to Files</b>.', go: '#tax', goLabel: 'Open Taxes' },
  { t: 'tax', q: 'How do I print or save a report?', k: 'report print pdf excel export profit loss',
    a: 'Open <b>Reports</b>, pick the report and the dates, then tap <b>Export to Excel</b> or <b>Print or save as PDF</b>. On an iPhone the Excel file opens in Files, Numbers or the Excel app.', go: '#reports', goLabel: 'Open Reports' },

  // ---- fixing mistakes
  { t: 'fix', q: 'I made a mistake. Can I undo it?', k: 'undo mistake oops accidentally',
    a: 'Right after you save, change or delete something, a purple bar appears at the bottom with <b>Undo</b>. Tap it quickly. If it is gone, open the entry and fix it (below).' },
  { t: 'fix', q: 'How do I change or delete an entry?', k: 'edit change delete remove fix wrong amount entry',
    a: 'Find it on its screen (Sessions, Expenses, Mileage…). Tap <b>Edit</b> to change it, or <b>Delete</b> to remove it.' },
  { t: 'fix', q: 'Can I get a copy of everything, just in case?', k: 'backup download copy restore safe',
    a: 'Yes. Open <b>Settings</b> and tap <b>Download a backup</b>. Keep the file somewhere safe. <b>Restore a backup</b> puts entries back and never deletes anything.', go: '#settings', goLabel: 'Open Settings' },

  // ---- phone & sign-in
  { t: 'phone', q: 'How do I put the app on my phone&rsquo;s home screen?', k: 'home screen install icon iphone app add',
    a: '<b>iPhone:</b> open the page in Safari, tap the Share button, then <b>Add to Home Screen</b>.<br><b>Computer:</b> in Chrome or Edge, click the install icon at the right end of the address bar.' },
  { t: 'phone', q: 'It says &ldquo;Connecting&hellip;&rdquo; or won&rsquo;t sync', k: 'connecting sync offline internet wifi not saving loading slow',
    a: 'Check that you have Wi-Fi or cell service. The app keeps working without internet and saves your changes, then syncs when you are back online. Close the app and open it again if it still says Connecting.' },
  { t: 'phone', q: 'It won&rsquo;t let me sign in', k: 'sign in login google password cannot open not allowed',
    a: 'Use the Google account that was set up for your books. If it says that account is not allowed, you may be signed in with a different Google account: tap <b>Use a different account</b>. If that does not fix it, use <b>Ask Colin</b> below.' },
  { t: 'phone', q: 'How do I sign out?', k: 'sign out logout switch account',
    a: 'Open <b>Settings</b> and tap <b>Sign out</b> under Account.', go: '#settings', goLabel: 'Open Settings' }
];

const norm = s => String(s || '').toLowerCase().replace(/&[a-z]+;/g, ' ').replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9 ]+/g, ' ');
const STOP = new Set('a an and are as at be by do does for from how i if in is it me my of on or so the to what when where which who why with you your can'.split(' '));
// all the words of the search must show up somewhere in a question, its keywords or its answer
export function search(query, list = FAQ) {
  const words = norm(query).split(/\s+/).filter(w => w && !STOP.has(w));
  if (!words.length) return list;
  return list.map(f => {
    const q = norm(f.q), k = norm(f.k), a = norm(f.a);
    let score = 0;
    for (const w of words) {
      const stem = w.length > 3 ? w.replace(/(ing|ed|es|s)$/, '') : w;
      const s = (q.includes(stem) ? 3 : 0) + (k.includes(stem) ? 2 : 0) + (a.includes(stem) ? 1 : 0);
      if (!s) return [f, 0];
      score += s;
    }
    return [f, score];
  }).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]).map(x => x[0]);
}

// ---------- the question email ----------
const oneLine = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const b64 = s => { let bin = ''; for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b); return btoa(bin) };
const wrap = s => s.replace(/.{76}/g, '$&\r\n');
export const validEmail = s => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(s || '').trim());
// a plain-text message the way the Gmail API wants it
export function buildQuestion({ from, to, name, question, where }) {
  if (!validEmail(to)) throw new Error('There is no helper email address set up yet.');
  const text = `${question.trim()}\n\n--\nSent from Yolanda's Workbook${where ? ' (screen: ' + where + ')' : ''}${from ? '\nReply to: ' + from : ''}`;
  return [
    ...(validEmail(from) ? [`From: =?UTF-8?B?${b64(name || from)}?= <${from}>`, `Reply-To: ${from}`] : []),
    `To: ${oneLine(to)}`, `Subject: =?UTF-8?B?${b64("A question from Yolanda's Workbook")}?=`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap(b64(text)), ''].join('\r\n');
}

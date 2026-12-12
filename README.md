# Yolanda's Workbook

Bookkeeping for a one-person massage therapy practice: sessions and clients, expenses (sorted into Schedule C lines, with receipt photos), business mileage, and a tax-time summary with CSV export.

Live: https://colina1122.github.io/Yolandas-Workbook/

Installs on an iPhone (Safari → Share → Add to Home Screen) and on a computer (Chrome/Edge install icon).

- `index.html` page shell
- `app.js` screens, Google sign-in and Firebase sync
- `giftcard.js` the gift card picture and emailing it through Gmail
- `drive.js` counts miles from the phone GPS between Start and End
- `receipt.js` reads a receipt photo (PaddleOCR in the browser) and checks it against bank charges and expenses
- `books.js` bookkeeping math (totals, Schedule C lines, quarters, CSV)
- `config.js` Firebase web settings and the book name
- `firestore.rules` who may open the books (paste into Firebase → Firestore → Rules)
- `styles.css` look and feel
- `sw.js` offline support

Data lives in Firestore at `books/yolanda` (settings) and `books/yolanda/{income|expense|trip|receipts}/{id}`.

// Yolanda's Workbook service worker: lets the app open offline and install on a phone or computer.
const V = 'workbook-v20';
const SHELL = ['./', './index.html', './styles.css', './app.js', './books.js', './bank.js', './giftcard.js', './receipt.js', './drive.js', './xlsx.js', './help.js', './batch.js', './invoice.js', './config.js', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  // one file at a time, so a missing file (like an icon not uploaded yet) doesn't stop the rest
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => { })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  const put = (req, res) => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put(req, c)) } return res };
  if (u.origin === location.origin) {
    // app files: newest from the network, saved copy when offline
    e.respondWith(fetch(e.request).then(r => put(e.request, r))
      .catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
  } else if (u.hostname === 'www.gstatic.com' || u.hostname === 'fonts.gstatic.com' || u.hostname === 'fonts.googleapis.com') {
    // Firebase code and fonts never change at a given address, so the saved copy comes first
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => put(e.request, res))));
  }
});

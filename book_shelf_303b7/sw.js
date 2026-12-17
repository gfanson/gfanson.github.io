// Books offline support: keeps a copy of the app's files so it opens without internet.
// Your books, reads, loans and covers are not stored here; they live in the app's on-device database.
// Bump VERSION whenever any app file changes.
const VERSION = 'books-v27';
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.json',
  'js/core.js', 'js/lookup.js', 'js/io.js', 'js/stats.js', 'js/ui.js',
  'js/views-library.js', 'js/views-book.js', 'js/views-add.js', 'js/views-more.js', 'js/views-shelves.js', 'js/tidy.js', 'js/app.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));

// App files: the newest version when online, the saved copy when offline or slow.
// Everything else (book lookups, cover downloads) goes straight to the network.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  const key = req.mode === 'navigate' ? './' : req;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(key, {ignoreSearch: true});
    // Revalidate with the server so an update shows up on the next open, not after the HTTP cache expires.
    const net = fetch(req.url, {cache: 'no-cache', credentials: 'same-origin'}).then(res => { if (res.ok && res.type === 'basic') cache.put(key, res.clone()); return res; });
    if (!cached) return net;
    const slow = new Promise(r => setTimeout(() => r(cached), 2500));
    return Promise.race([net.catch(() => cached), slow]);
  })());
});

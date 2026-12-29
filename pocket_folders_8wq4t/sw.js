// Budget offline support: keeps a copy of the app's own files so it opens without internet.
// Your data is never stored here; it lives in the app's on-device database.
// Bump VERSION with every published change. The app then shows "Update available".
const PREFIX = 'pocket-folders-';
const VERSION = PREFIX + 'v15';
const SHELL = ['./', 'app.css', 'manifest.json', 'js/core.js', 'js/parsers.js', 'js/budget.js', 'js/sort.js', 'js/db.js', 'js/ui.js', 'js/views.js', 'js/app.js', 'js/views-budget.js', 'js/views-folder.js', 'js/views-add.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const SHELL_URLS = new Set(SHELL.map(u => new URL(u, self.registration.scope).href));

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'}))))));
// Only this app's old copies are removed: other apps on the same site keep theirs.
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== VERSION) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });

// All files come from one saved version, so an update never mixes old and new files.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url); url.search = ''; url.hash = '';
  if (e.request.method !== 'GET') return;
  const scope = self.registration.scope;
  const key = e.request.mode === 'navigate' && (url.href === scope || url.href === scope + 'index.html') ? scope : url.href;
  if (!SHELL_URLS.has(key)) return;
  e.respondWith((async () => {
    const hit = await (await caches.open(VERSION)).match(key);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); }
    return res;
  })());
});

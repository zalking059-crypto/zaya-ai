/* ZAYA AI service worker: offline shell + fast repeat loads.
   API calls are never cached - chat must always hit the network.

   Cache rules, learned the hard way:
   - The app shell shortcut applies to "/" and "/index.html" ONLY. Every other
     page (notably /admin) is network-first, because serving the shell for an
     admin URL hides the admin panel behind a cached copy of the chat app.
   - Admin pages are never cached at all: they are gated, personalised and
     carry Cache-Control: no-store from the server.
*/
const VERSION = 'zaya-v5';
const SHELL = [
  '/',
  '/index.html',
  '/css/app.css',
  '/css/hljs.css',
  '/css/design-v2.css',
  '/js/app.js',
  '/js/api.js',
  '/js/i18n.js',
  '/js/markdown.js',
  '/vendor/vendor.js',
  '/assets/logo-mark.svg',
  '/manifest.webmanifest',
];

const SHELL_PATHS = new Set(['/', '/index.html']);
const NEVER_CACHE = /^\/(admin|admin\.html|admin\/)/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (NEVER_CACHE.test(url.pathname)) return; // straight to the network

  if (request.mode === 'navigate') {
    if (SHELL_PATHS.has(url.pathname)) {
      // Cache-first shell: on a cold start the server can take 30-60s to answer,
      // and a blank tab for that long looks broken. The cached shell paints at
      // once, the app shows its waking state, and the fresh HTML is fetched in
      // the background for the next visit.
      event.respondWith(
        caches.match('/index.html').then((cached) => {
          const network = fetch(request)
            .then((res) => {
              if (res.ok) {
                const copy = res.clone();
                caches.open(VERSION).then((c) => c.put('/index.html', copy)).catch(() => {});
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || network;
        })
      );
      return;
    }

    // Any other page: network first, cached copy only as an offline fallback.
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request).then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  // Code and styles: network first, so a deploy is never masked by a stale
  // cache. Other assets (images, vendor bundle) stay cache-first.
  const isCode = /\.(js|css|webmanifest)$/.test(url.pathname);
  if (isCode) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request).then((r) => r || Response.error()))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || Response.error());
    })
  );
});

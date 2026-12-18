/* ZAYA AI service worker: offline shell + fast repeat loads.
   API calls are never cached - chat must always hit the network. */
const VERSION = 'zaya-v4';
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

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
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

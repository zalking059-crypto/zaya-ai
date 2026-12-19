/* ZAYA AI service worker: offline shell + fast repeat loads.
   API calls are never cached - chat must always hit the network.

   Cache rules, learned the hard way:
   - The app shell shortcut applies to "/" and "/index.html" ONLY. Every other
     page (notably /admin) is network-first, because serving the shell for an
     admin URL hides the admin panel behind a cached copy of the chat app.
   - Admin pages are never cached at all: they are gated, personalised and
     carry Cache-Control: no-store from the server.
*/
const VERSION = 'zaya-v6';
// HTML is deliberately NOT cached: a cached shell is how a deploy goes missing
// for a user who already had the app open. Everything here is code or an image.
const SHELL = [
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
    // Every page comes from the network, always. The browser paints its waking
    // screen from inline HTML while Render spins up, so there is nothing to gain
    // from a cached shell - and a cached shell hides new buttons after a deploy.
    event.respondWith(
      fetch(new Request(request.url, { cache: 'no-store', credentials: 'same-origin' })).catch(() =>
        caches.match('/offline.html').then((r) => r || Response.error())
      )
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

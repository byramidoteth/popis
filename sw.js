// Keeps the page usable when the store's internet drops.
// Only this page's own files are cached. Requests to the Google script are
// never touched: a record is either really sent or it stays in the queue.
const VERSION = '__VERSION__';
const CACHE = 'popis-' + VERSION;
const SHELL = [
  './',
  'index.html',
  'styles.css?v=' + VERSION,
  'app.js?v=' + VERSION,
  'config.js',
  'manifest.webmanifest',
  'icon-192.png',
  'fonts/geologica-latin-wght-normal.woff2',
  'fonts/geologica-latin-ext-wght-normal.woff2',
  'fonts/geologica-cyrillic-wght-normal.woff2',
  'vendor/zxing_reader.wasm',
];
const FRESH_FIRST = ['/', '/index.html', '/config.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('popis-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function freshFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    return (await cache.match(request, { ignoreSearch: true })) || (await cache.match('index.html')) || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  const local = '/' + url.pathname.slice(scope.length);
  if (local.startsWith('/api')) return;
  event.respondWith(request.mode === 'navigate' || FRESH_FIRST.includes(local) ? freshFirst(request) : cacheFirst(request));
});

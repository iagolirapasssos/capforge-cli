// Makes the site installable and lets it open without a connection: new files first, the saved copy only when the network fails.
const CACHE = 'capforge-cli-pwa-1';
const SHELL = ["./editor.html", "./"];
// All the author's sites share one github.io address, so only the caches of this one are removed.
const old = (key) => key.startsWith('capforge-cli-pwa-') && key !== CACHE;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter(old).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;
  // Pages are kept without what comes after "?" or "#", which can hold a code.
  const key = request.mode === 'navigate' ? url.origin + url.pathname : request;
  event.respondWith(fetch(request).then((response) => {
    if (response.status === 200 && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)));
    }
    return response;
  }).catch(async (error) => {
    const cache = await caches.open(CACHE);
    const saved = (await cache.match(key, { ignoreSearch: true })) || (request.mode === 'navigate' && (await cache.match(SHELL[0])));
    if (saved) return saved;
    throw error;
  }));
});

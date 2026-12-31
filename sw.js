const CACHE_VERSION = 'vista-alta-v1.15.0';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/reset.css',
  './css/layout.css',
  './css/components.css',
  './js/main.js',
  './js/state.js',
  './js/storage.js',
  './js/domain.js',
  './js/icons.js',
  './js/export.js',
  './js/ui.js',
  './js/stays.js',
  './js/average.js',
  './js/report.js',
  './js/pdf.js',
  './js/fundview.js',
  './js/merge.js',
  './js/cloud.js',
  './js/polish.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('vista-alta-') && k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'REFRESH_CACHE') {
    // addAll es todo o nada: si falla una descarga, se conserva la copia anterior
    const fresh = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
    event.waitUntil(
      caches.open(CACHE_VERSION)
        .then((cache) => cache.addAll(fresh))
        .then(() => event.ports[0].postMessage(true), () => event.ports[0].postMessage(false))
    );
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(event.request, clone));
        }
        return res;
      }).catch(() => (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});

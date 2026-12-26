// ── CARTASCORE SERVICE WORKER ──
// Cambiar CACHE_VERSION con cada deploy para forzar actualización
const CACHE_VERSION = 'cartascore-v10';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './vue.global.prod.min.js',
  './fonts/dm-sans-latin.woff2',
  './fonts/playfair-display-700-latin.woff2',
];

// ── INSTALL: precachear archivos locales ──
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(ASSETS))
    // NO llamamos skipWaiting aquí: en primera instalación el SW activa solo;
    // en actualizaciones esperamos que el usuario confirme desde la app.
  );
});

// ── ACTIVATE: borrar caches viejos ──
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim()) // toma control de todas las pestañas
  );
});

// ── FETCH: estrategia por tipo de recurso ──
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);

  // Solo GET
  if (req.method !== 'GET') return;

  // CDN externos (Vue, Google Fonts): NO interceptar — el browser los maneja
  // (evita conflictos con connect-src CSP y simplifica la estrategia)
  if (url.origin !== location.origin) return;

  // index.html: network-first para detectar actualizaciones
  if (url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then(c => c.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req, {ignoreSearch: true})) // offline: sirve desde caché (también con ?mesa=)
    );
    return;
  }

  // Resto (iconos, manifest): cache-first
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(req, clone));
        }
        return res;
      });
    })
  );
});

// ── MENSAJE desde la app: skipWaiting manual ──
self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

// ── CARTASCORE SERVICE WORKER ──
// Cambiar el número con cada publicación, igual que APP_VERSION en index.html (ver PUBLICAR.md)
const CACHE_PREFIX = 'cartascore-';
const CACHE_VERSION = CACHE_PREFIX + 'v15';
// Con mala señal, tiempo máximo de espera antes de abrir la copia guardada
const NETWORK_WAIT_MS = 2500;
// Los archivos que no son páginas se guardan para siempre dentro de su versión: si cambia el contenido
// de alguno (por ejemplo, Vue), tiene que cambiar también su nombre.
const ASSETS = [
  './',
  './privacy.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './vue-3.4.21.runtime.global.prod.min.js',
  './fonts/dm-sans-latin.woff2',
  './fonts/playfair-display-700-latin.woff2',
];

// ── INSTALL: precachear archivos locales ──
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      // 'reload' evita guardar una copia antigua que el navegador tuviera en su propia caché
      .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
    // NO llamamos skipWaiting aquí: en primera instalación el SW activa solo;
    // en actualizaciones esperamos que el usuario confirme desde la app.
  );
});

// ── ACTIVATE: borrar versiones anteriores de CartaScore (otras webs del mismo dominio no se tocan) ──
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim()) // toma control de todas las pestañas
  );
});

const save = (key, res) => {
  if (!res.ok) return Promise.resolve();
  const copy = res.clone();
  return caches.open(CACHE_VERSION).then(c => c.put(key, copy)).catch(() => {});
};

// Páginas: primero la red, para detectar actualizaciones; sin red, o si tarda demasiado, la copia guardada.
// Se guarda una sola copia por página, sin parámetros (?mesa=…, ?lang=…).
async function page(event, key) {
  const network = fetch(event.request).then(res => { event.waitUntil(save(key, res)); return res; });
  network.catch(() => {});
  const cached = await caches.match(key);
  if (!cached) return network;
  const wait = new Promise(resolve => setTimeout(resolve, NETWORK_WAIT_MS, cached));
  return Promise.race([network.then(res => res.ok ? res : cached, () => cached), wait]);
}

// Resto (iconos, fuentes, Vue): primero la copia guardada
async function asset(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const res = await fetch(event.request);
  event.waitUntil(save(event.request, res));
  return res;
}

// ── FETCH: estrategia por tipo de recurso ──
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  // Solo GET del propio sitio: el resto (Firebase, Analytics) lo maneja el navegador
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const scope = new URL('./', location.href).pathname;
  if (!url.pathname.startsWith(scope)) return;

  if (url.pathname === scope || url.pathname === scope + 'index.html') event.respondWith(page(event, scope));
  else if (url.pathname.endsWith('.html')) event.respondWith(page(event, url.pathname));
  else event.respondWith(asset(event));
});

// ── MENSAJE desde la app: skipWaiting manual ──
self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

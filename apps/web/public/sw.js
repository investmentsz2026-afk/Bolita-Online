/**
 * Service Worker de Bolita Online (Fase 1)
 *
 * Regla de seguridad estricta:
 * - NUNCA almacena en caché respuestas privadas (/api/*), sesiones, saldos ni tickets.
 * - Solo conserva el shell estático público (manifiesto e iconos) para permitir
 *   la instalación PWA limpia y rápida sin exponer datos de cuentas.
 */

const CACHE_NAME = 'bolita-online-shell-v1';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Jamás interceptar ni almacenar en caché llamadas a la API, sesiones, saldos o rutas privadas
  if (
    url.pathname.startsWith('/api') ||
    url.pathname.includes('auth') ||
    url.pathname.includes('admin') ||
    request.headers.get('accept')?.includes('application/json')
  ) {
    event.respondWith(fetch(request));
    return;
  }

  // Para navegaciones SPA (documentos HTML), si la red falla o está offline, retornar /index.html desde caché
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached =
          (await caches.match('/index.html')) || (await caches.match('/'));
        if (cached) return cached;
        throw new Error('Sin conexión de red');
      }),
    );
    return;
  }

  // Estrategia Network-First para documentos y recursos estáticos públicos
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(request);
      if (cached) {
        return cached;
      }
      throw new Error('Sin conexión de red');
    }),
  );
});

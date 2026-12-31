// ============================================================
// AcopioCacao — Service Worker (Fase 3B.4 Final)
// ============================================================

const SW_VERSION = 'acopiocacao-v4-multisede-81';
const STATIC_CACHE = `${SW_VERSION}-static`;
const CDN_CACHE    = `${SW_VERSION}-cdn`;


// Archivos locales que deben funcionar sin internet
const STATIC_ASSETS = [
  './',
  './dashboard.html',
  './index.html',
  './manifest.json',
  './offline.js',
  './modulos.js',
  './planes.js', './whatsapp.js', './evidencia.js', './cuenta-agricultor.js', './precio-sugerido.js', './proyeccion.js',
  './soporte.js',
  './fincas.js',
  './eudr.js',
  './chocolate.js',
  './trazabilidad.js',
  './anticipos.js',
  './contratos.js',
  './cuentas.js',
  './caja.js',
  './ventas.js',
  './traslados.js',
  './sri.js',
  './utilidad.js',
  './campo.js',
  './foto.js',
  './agricultor.html',
  './agricultor-manifest.json',
  './recepcion.js',
  './sms.js',
  './control.js',
  './apoyos.js',
  './fechas.js',
  './excel.js',
  './buscador.js',
  './facturas-csv.js',
  './firma.js',
  './shell.css',
  './logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png'
];

// CDNs externos (se cachean la primera vez que se usan)
const CDN_ASSETS = [
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/chart.js',
  'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'
];

// Hosts que NUNCA deben cachearse (datos en vivo de Supabase)
const NO_CACHE_HOSTS = [
  'supabase.co',
  'supabase.in'
];

// ---------- INSTALL ----------
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const staticCache = await caches.open(STATIC_CACHE);
    await Promise.all(
      STATIC_ASSETS.map(async (url) => {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res && res.ok) {
            await staticCache.put(url, res);
          }
        } catch (e) {
          console.warn('[SW] no se pudo precachear (opcional):', url);
        }
      })
    );

    const cdnCache = await caches.open(CDN_CACHE);
    await Promise.all(
      CDN_ASSETS.map(async (url) => {
        try {
          const res = await fetch(url, { mode: 'no-cors' });
if (res) {
  await cdnCache.put(url, res);
}
        } catch (e) {
          console.warn('[SW] no se pudo precachear CDN:', url);
        }
      })
    );

    await self.skipWaiting();
  })());
});

// ---------- ACTIVATE ----------
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => !k.startsWith(SW_VERSION))
        .map(k => {
          console.log('[SW] eliminando cache viejo:', k);
          return caches.delete(k);
        })
    );
    await self.clients.claim();
  })());
});

// ---------- FETCH ----------
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Solo GET (POST/PUT/DELETE van directo a red)
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 1) Supabase / APIs en vivo: network-first, SIN cache
  if (NO_CACHE_HOSTS.some(h => url.hostname.includes(h))) {
    event.respondWith(
      fetch(req).catch(() => {
        return new Response(JSON.stringify({ error: 'offline' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 2) Navegación (documentos HTML): network-first con fallback a cache
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(STATIC_CACHE);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (e) {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(req)) ||
               (await cache.match('./dashboard.html')) ||
               (await cache.match('./index.html')) ||
               new Response('<h1>Sin conexión</h1><p>Abre la app de nuevo cuando tengas internet.</p>', {
                 status: 503,
                 headers: { 'Content-Type': 'text/html; charset=utf-8' }
               });
      }
    })());
    return;
  }

  // 3) CDNs externos: stale-while-revalidate
  const isCdn = CDN_ASSETS.some(a => req.url.startsWith(a.split('?')[0]))
    || url.hostname.includes('jsdelivr')
    || url.hostname.includes('tailwindcss');

  if (isCdn) {
    event.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const cached = await cache.match(req);
      const fetchPromise = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || fetchPromise;
    })());
    return;
  }

  // 4) Estáticos locales (mismo origen): red primero con fallback a cache
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      // primero la red, para que las mejoras lleguen al recargar; sin Internet, la copia guardada
      const cache = await caches.open(STATIC_CACHE);
      try {
        const fresh = await fetch(req, { cache: 'no-cache' });
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (e) {
        return (await cache.match(req)) || new Response('', { status: 504, statusText: 'Offline' });
      }
    })());
    return;
  }

  // 5) Todo lo demás: red directa
  event.respondWith(fetch(req).catch(() => new Response('', { status: 504 })));
});

// ---------- MENSAJES DESDE LA APP ----------
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    })());
  }
});

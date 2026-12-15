const CACHE_NAME = 'adivina-cancion-v1.4.1';
const PRECACHE_URLS = [
  './',
  'index.html',
  'manifest.json',
  'css/style.css',
  'js/main.js',
  'js/songs-loader.js',
  'img/adivina.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      // 'reload': que no se cuele una copia antigua de la caché HTTP (los estáticos llevan max-age de 1 día)
      cache.addAll(PRECACHE_URLS.map(url => new Request(url, { cache: 'reload' })))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.map(key => (key === CACHE_NAME ? null : caches.delete(key)))
      )
    )
  );
  self.clients.claim();
});

// Al tocar un aviso se vuelve al juego
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(abiertas =>
      abiertas.length ? abiertas[0].focus() : self.clients.openWindow('./')
    )
  );
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);

    // 1️⃣ NUNCA cachear llamadas API
    if (requestUrl.pathname.startsWith('/api/')) {
        return;
    }

    // 2️⃣ Audio: siempre red
    if (
        requestUrl.pathname.startsWith('/audio/') ||
        event.request.headers.get('range') ||
        event.request.destination === 'audio'
    ) {
        event.respondWith(fetch(event.request));
        return;
    }

    // 3️⃣ NAVEGACIÓN (HTML) → NETWORK FIRST (CRÍTICO PARA STRIPE)
    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request)
                .then(response => {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then(cache => {
                        cache.put(event.request, clone);
                    });
                    return response;
                })
                .catch(() => caches.match('index.html'))
        );
        return;
    }

    // 4️⃣ ASSETS (JS, CSS, IMG) → CACHE FIRST
    event.respondWith(
        caches.match(event.request).then(cachedResponse => {
            if (cachedResponse) return cachedResponse;

            const mismoOrigen = requestUrl.origin === self.location.origin;
            return fetch(event.request, mismoOrigen ? { cache: 'reload' } : {}).then(response => {
                if (!response || response.status !== 200) return response;
                const clone = response.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(event.request, clone);
                });
                return response;
            });
        })
    );
});


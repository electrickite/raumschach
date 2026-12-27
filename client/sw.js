/**
 * Service worker: keeps the app's files available offline and shows push messages.
 *
 * Files are fetched from the network first and cached as they arrive, so updates
 * appear at once and no version list has to be maintained. The API is never cached.
 */
const CACHE = 'raumschach';
const NETWORK_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['./', 'css/app.css', 'manifest.webmanifest'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  const cached = await cache.match(request);
  if (!cached) return network;
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT, cached));
  return Promise.race([network.catch(() => cached), timeout]);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  const isFile = url.origin === scope.origin && url.pathname.startsWith(scope.pathname) &&
    !url.pathname.slice(scope.pathname.length).startsWith('api/');
  if (request.method === 'GET' && isFile) event.respondWith(networkFirst(request));
});

self.addEventListener('push', (event) => {
  const { title, body, game } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag: game, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { game },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { game } = event.notification.data;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(`./#/game/${game}`);
    open.postMessage({ type: 'open-game', game });
    return open.focus();
  })());
});

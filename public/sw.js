const SHELL_CACHE = 'fbm-pwa-shell-v1';
const ASSET_CACHE = 'fbm-pwa-assets-v1';
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE];
const SHELL_FILES = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
      .catch((error) => {
        console.error('Unable to precache the public app shell.', error);
        throw error;
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter(
              (cacheName) =>
                cacheName.startsWith('fbm-pwa-') &&
                !CURRENT_CACHES.includes(cacheName)
            )
            .map((cacheName) => caches.delete(cacheName))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok && response.type === 'basic') {
            try {
              const cache = await caches.open(SHELL_CACHE);
              await cache.put('/', response.clone());
            } catch (error) {
              console.error('Unable to cache the public app shell.', error);
            }
          }
          return response;
        })
        .catch(async () => {
          const cachedShell = await caches.match('/');
          return cachedShell || Response.error();
        })
    );
    return;
  }

  if (['script', 'style', 'image', 'font'].includes(request.destination)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cachedAsset = await cache.match(request);
        if (cachedAsset) return cachedAsset;

        const response = await fetch(request);
        if (response.ok && response.type === 'basic') {
          try {
            await cache.put(request, response.clone());
          } catch (error) {
            console.error('Unable to cache a static app asset.', error);
          }
        }
        return response;
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    console.error('Could not parse a web push notification.', error);
  }

  const title =
    typeof payload.title === 'string' ? payload.title.slice(0, 100) : 'fbm forex update';
  const body =
    typeof payload.detail === 'string' ? payload.detail.slice(0, 180) : '';
  const url = typeof payload.href === 'string' ? payload.href : '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestedUrl =
    typeof event.notification.data?.url === 'string'
      ? event.notification.data.url
      : '/';
  let destination = self.location.origin + '/';
  try {
    const parsedUrl = new URL(requestedUrl, self.location.origin);
    if (parsedUrl.origin === self.location.origin) destination = parsedUrl.href;
  } catch (error) {
    console.error('Could not resolve a notification destination.', error);
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(
      async (clients) => {
        for (const client of clients) {
          if ('focus' in client && 'navigate' in client) {
            await client.navigate(destination);
            return client.focus();
          }
        }
        return self.clients.openWindow(destination);
      }
    )
  );
});

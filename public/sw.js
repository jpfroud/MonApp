const cachePrefix = 'canevif-static-';
const cacheName = `${cachePrefix}v2`;
const offlinePage = '/offline.html'; // Gardée à l’installation : la changer demande de changer aussi ce fichier. Révision 3.
const maxAssets = 96;
const assetPath = /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(js|css)$/u;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(offlinePage, { cache: 'reload', credentials: 'omit', redirect: 'error' });
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/html')) {
      throw new Error('Page hors ligne indisponible');
    }
    const cache = await caches.open(cacheName);
    await cache.put(offlinePage, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(cachePrefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function serveHome(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(cacheName);
    return (await cache.match(offlinePage)) ?? Response.error();
  }
}

async function serveAsset(request) {
  const cache = await caches.open(cacheName).catch(() => null);
  const cached = await cache?.match(request).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(request);
  const directives = response.headers.get('Cache-Control')?.toLowerCase().split(',').map(part => part.trim());
  const media = response.headers.get('Content-Type')?.split(';')[0];
  const expectedMedia = request.destination === 'style' ? 'text/css' : 'text/javascript';
  if (cache && response.status === 200 && !response.redirected && media === expectedMedia &&
      directives?.includes('public') && directives.includes('immutable') && !directives.includes('no-store')) {
    try {
      await cache.put(request, response.clone());
      const entries = (await cache.keys()).filter(entry => new URL(entry.url).pathname !== offlinePage);
      for (const entry of entries.slice(0, Math.max(0, entries.length - maxAssets))) await cache.delete(entry);
    } catch {
      // Cache eviction or lack of storage must not interrupt normal loading.
    }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(serveHome(request));
    return;
  }
  const extension = assetPath.exec(url.pathname)?.[1];
  if ((extension === 'js' && request.destination === 'script') ||
      (extension === 'css' && request.destination === 'style')) {
    event.respondWith(serveAsset(request));
  }
});

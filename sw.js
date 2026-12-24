// Clockthing service worker. Keep this revision in sync when changing the worker.
const REVISION = '2026.12.24';
const base = new URL(self.registration.scope);
const prefix = `clockthing-pwa:${base.pathname}:`;
const cacheName = prefix + REVISION;
const home = new URL('./', base).href;
const index = new URL('index.html', base).href;
const assets = new Map([
  [index, 'text/html'],
  [new URL('manifest.webmanifest', base).href, 'json'],
  [new URL('clockthing-icon-192.png', base).href, 'image/png'],
  [new URL('clockthing-icon-512.png', base).href, 'image/png']
]);
function valid(response, type) {
  return response.ok && !response.redirected &&
    (response.headers.get('content-type') || '').toLowerCase().includes(type);
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Download everything before activating. A failed install leaves the old
    // worker and its cache available.
    const entries = await Promise.all([...assets].map(async ([url, type]) => {
      const response = await fetch(url === index ? home : url, { cache: 'reload' });
      if (!valid(response, type)) throw new Error('Invalid offline asset: ' + url);
      return [url, response];
    }));
    const cache = await caches.open(cacheName);
    await Promise.all(entries.map(([url, response]) => cache.put(url, response)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
async function navigation(request) {
  const cache = await caches.open(cacheName);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    // Always check the published page when connected. No reliance on HTTP cache.
    // The clock is self-contained, so updating HTML alone is safe.
    const response = await fetch(home, { cache: 'no-store', signal: controller.signal });
    if (valid(response, 'text/html')) {
      try { await cache.put(index, response.clone()); } catch (_) {}
      return response;
    }
  } catch (_) {
    // Offline, timeout, or server failure: use the last successful version.
  } finally {
    clearTimeout(timeout);
  }
  return await cache.match(index) || new Response('Clockthing needs one successful online visit before offline use.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== base.origin) return;
  const canonical = url.origin + url.pathname;
  if (request.mode === 'navigate' && (canonical === home || canonical === index)) {
    event.respondWith(navigation(request));
  } else if (assets.has(canonical)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      return await cache.match(canonical) || fetch(request);
    })());
  }
});

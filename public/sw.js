/* Network-first for app code so updates arrive; cache-first for large model and volume data.
   Bump the version in both this file and src/utilities/offline.ts whenever a large file changes. */
const CACHE = 'neurolens-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('neurolens-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || req.cache === 'reload' || url.pathname.includes('/downloads/')) return;
  const big = /\/(models|volumes|tracking|wasm)\//.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // ignoreVary: module-script requests carry an Origin header that the stored download did not
    const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    if (big && hit) return hit;
    try {
      const res = await fetch(req);
      // never cache an HTML fallback page in place of a binary asset
      const html = (res.headers.get('content-type') || '').includes('text/html');
      if (res.status === 200 && !(big && html)) await cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match(new URL('index.html', self.registration.scope).href, { ignoreVary: true });
        if (shell) return shell;
      }
      throw err;
    }
  })());
});

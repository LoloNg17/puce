// Permet d'ouvrir Puce sans réseau. En ligne, la dernière version passe toujours d'abord.
const CACHE = 'puce', FILES = ['./', 'index.html', 'style.css', 'app.js', 'map.js', 'sync.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icons/192.png', 'icons/180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = e.request.url, scope = self.registration.scope, file = url.slice(scope.length).split(/[?#]/)[0];
  if (e.request.method !== 'GET' || !url.startsWith(scope) || (e.request.mode !== 'navigate' && !FILES.includes(file))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = e.request.mode === 'navigate' ? './' : e.request;
    const fresh = fetch(e.request.url, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
    fresh.catch(() => {});
    const saved = await cache.match(key);
    if (!saved) return fresh;
    const slow = new Promise(ok => setTimeout(ok, 3000, saved));
    return Promise.race([fresh.catch(() => saved), slow]);
  })());
});

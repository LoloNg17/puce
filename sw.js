// Permet d'ouvrir Puce sans réseau. Chaque version garde son propre lot complet de fichiers :
// une page ne reçoit jamais les scripts d'une autre version.
const V = '01e1862650', CACHE = 'puce-' + V;
const FILES = ['./', ...['style.css', 'app.js', 'map.js', 'sync.js', 'config.js', 'vendor/supabase.js'].map(f => f + '?v=' + V), 'manifest.webmanifest', 'icons/192.png', 'icons/180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // On garde la version précédente, au cas où une page soit encore en train de la charger.
  const old = (await caches.keys()).filter(k => k.startsWith('puce-') && k !== CACHE);
  await Promise.all([caches.delete('puce'), ...old.slice(0, -1).map(k => caches.delete(k))]);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const { url, method, mode } = e.request, scope = self.registration.scope;
  if (method !== 'GET' || !url.startsWith(scope)) return;
  if (mode === 'navigate') e.respondWith((async () => {
    const fresh = fetch(url, { cache: 'no-cache' });
    fresh.catch(() => {});
    const saved = await (await caches.open(CACHE)).match('./');
    if (!saved) return fresh;
    return Promise.race([fresh.then(r => r.ok ? r : saved, () => saved), new Promise(ok => setTimeout(ok, 3000, saved))]);
  })());
  else if (FILES.includes(url.slice(scope.length)) || /\?v=\w+$/.test(url)) e.respondWith(caches.match(url).then(saved => saved || fetch(e.request)));
});

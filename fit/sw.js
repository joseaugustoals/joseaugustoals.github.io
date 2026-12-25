// FitCoach service worker: app funciona offline (exceto a IA)
const CACHE = 'fitcoach-v37';
const SHELL = ['./', './index.html', './app.js', './foods.js', './recipes.js', './plans.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './vendor/anthropic-sdk-1.1.0.mjs'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API do Claude passa direto
  // rede primeiro (pega atualizações), cache como reserva offline
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

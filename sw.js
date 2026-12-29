// Sube VERSION con cada cambio: los celulares descargan la nueva versión y la usan en la siguiente apertura.
const VERSION = 'guia-1';
const FILES = ['./', 'index.html', 'tools.js', 'tools2.js', 'app.js', 'pwa.js', 'manifest.webmanifest', 'fonts/geist.woff2', 'icons/180.png', 'icons/192.png', 'icons/512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('guia-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request).catch(err => { if (e.request.mode === 'navigate') return caches.match('index.html'); throw err; })));
});

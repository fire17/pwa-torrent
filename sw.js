// Offline shell + emulator files. __BUILD__ is replaced by the commit SHA in CI.
// WebTorrent's streaming worker (webtorrent@3.0.21 dist/sw.min.js, checksum-verified in CI) handles ONLY
// <scope>/webtorrent/… URLs and passes everything else through; it must be imported before our fetch handler.
importScripts('vendor/webtorrent-sw.__BUILD__.min.js');
const CACHE = 'pwalinux-v0.2.0-__BUILD__';
// linux.js is published as linux.<build>.js by CI, so an old SW can never pair a new index.html with an old script.
const SHELL = ['./', 'index.html', 'linux.__BUILD__.js', 'torrent.__BUILD__.js', 'vendor/webtorrent.__BUILD__.min.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
// Emulator files (v86/, vendor/) are cached on first use, so a second launch boots offline.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.href.startsWith(self.registration.scope + 'webtorrent/')) return; // answered by WebTorrent's worker
  // network-first for navigations (fresh updates), cache-first for the rest
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
    return;
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (res.ok && res.status === 200 && !e.request.headers.has('range')) {
      const c = res.clone(); caches.open(CACHE).then(x => x.put(e.request, c));
    }
    return res;
  })));
});

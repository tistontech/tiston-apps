'use strict';
// Network first: new apps show at once when online, the saved copy is used offline.
const PREFIX = 'tiston-apps-';
const CACHE = PREFIX + 'v2';
const CORE = ['./', 'app.css', 'app.js', 'apps.json', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    const { apps } = await (await c.match('apps.json')).json();
    await Promise.allSettled(apps.map(a => c.add(a.logo)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/admin.') || u.pathname.endsWith('.mp4')) return;
  const isImage = e.request.destination === 'image';
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const saved = await c.match(e.request, { ignoreSearch: true });
    // Admin gives each new image a new file name, so saved images never go stale.
    if (isImage && saved) return saved;
    try {
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch {
      return saved || (e.request.mode === 'navigate' ? await c.match('./') : null) || Response.error();
    }
  })());
});

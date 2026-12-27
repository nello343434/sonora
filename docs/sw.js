// service worker Sonora : l'appli s'ouvre même sans réseau ; le réseau reste prioritaire pour recevoir les mises à jour
const C = 'sonora-mwsokv4k';
// dès la première visite : la page et les fichiers qu'elle cite sont mis de côté
const pre = async () => {
  const c = await caches.open(C), res = await fetch('./'); if (!res.ok) return;
  const h = await res.clone().text(); await c.put('./', res);
  await Promise.all([...h.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => c.add(m[1]).catch(() => {})));
};
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(pre().catch(() => {})); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(C).then((c) => c.put(r, cp)).catch(() => {}); } return res; }).catch(() => caches.match(r)));
});

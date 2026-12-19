/* Offline-Betrieb. Netz zuerst, Cache als Rueckfall: die Dateien tragen
   keine Version im Namen, und "Cache zuerst" lieferte 2026 gemischte Staende
   aus altem CSS und neuem JavaScript. */
const V = 'rbf27-v18';
const ZEIT_MS = 2500;
const HUELLE = ['./', 'index.html', 'style.css', 'js/app.js', 'js/kern.js', 'js/zeit.js', 'js/ort.js',
                'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
                'vendor/leaflet/leaflet.markercluster.js', 'vendor/leaflet/MarkerCluster.css', 'js/speicher.js',
                'js/team.js', 'js/bericht.js', 'js/xlsx.js', 'js/spotify.js', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(HUELLE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Nur die eigenen alten Caches: Archiv und Hauptseite teilen sich die Adresse.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rbf27-') && k !== V).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.searchParams.has('code')) return;      // Rueckkehr von Spotify: der Anmeldecode gehoert in keinen Cache
  e.respondWith((async () => {
    const cache = await caches.open(V);
    try {
      const res = await Promise.race([fetch(e.request),
        new Promise((_, nein) => setTimeout(() => nein(new Error('zeit')), ZEIT_MS))]);
      if (res && res.ok) cache.put(e.request, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const treffer = await cache.match(e.request);
      if (treffer) return treffer;
      throw err;
    }
  })());
});

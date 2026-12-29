// Caches all seven apps (drills, table, painter, TrainMDF, Say It Backwards, Bike Map, Note Sprint) so it runs with no connection after the first visit.
const CACHE = "nl25-preflop-v10";
const APPS = ["", "table/", "painter/", "mdf/", "reverse/", "bike/", "notes/"];
const FILES = ["data.js"].concat(...APPS.map(a => [a || "./", a + "index.html", a + "manifest.webmanifest", a + "icon-180.png", a + "icon-512.png"]))
  .concat(["mdf/engine.js", "mdf/preflop.js", "mdf/ranges.js", "mdf/icon-192.png", "reverse/icon-192.png", "bike/icon-192.png", "notes/icon-192.png", "bike/engine.js", "bike/app.js", "bike/streets.json"]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first so chart updates arrive when online; cache when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match(new URL("index.html", e.request.url).href)))
  );
});

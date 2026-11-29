/* SF3: minimal offline fallback service worker for tenant storefronts.
 * Deliberately NOT a caching layer: it never stores pages, API responses, cookies or personal data, so it cannot serve stale prices,
 * another visitor's content or an old session. It only (1) pre-caches one static offline page and (2) shows it when a page NAVIGATION
 * fails because the device is offline. Everything else goes straight to the network untouched.
 * Bump VERSION to roll out a change: the old cache is deleted on activate. */
const VERSION = "v2";
const CACHE = "agro-offline-" + VERSION;
const OFFLINE_URL = "/offline.html";
const ASSETS = [OFFLINE_URL, "/offline.css"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("agro-offline-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // The offline page's own stylesheet is a sub-resource (not a navigation): serve the pre-cached copy, network first so a normal visit is unaffected.
  if (req.method === "GET" && new URL(req.url).pathname === "/offline.css") {
    event.respondWith(fetch(req).catch(async () => (await (await caches.open(CACHE)).match("/offline.css")) || Response.error()));
    return;
  }
  if (req.mode !== "navigate" || req.method !== "GET") return; // not a page load: let the browser handle it
  event.respondWith(
    fetch(req).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(OFFLINE_URL)) || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    })
  );
});

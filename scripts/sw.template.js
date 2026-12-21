/* Pulp service worker. Generated into dist/sw.js by scripts/build-sw.mjs — edit the template, not dist. */
const CACHE_NAME = "__CACHE_NAME__";
const PRECACHE = __PRECACHE__;
const INDEX_URL = new URL("./index.html", self.location.href).href;
const SCOPE_URL = new URL("./", self.location.href).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE.map(async (path) => {
          const url = new URL(path, self.location.href).href;
          const response = await fetch(new Request(url, { cache: "reload" }));
          if (!response.ok) {
            throw new Error("Pulp precache failed for " + path + ": " + response.status);
          }
          await cache.put(url, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("pulp-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(SCOPE_URL)) return;

  // Navigations go to the network first so a new deploy is picked up, and
  // fall back to the cached shell so deep links and offline reloads work.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const cache = await caches.open(CACHE_NAME);
          const fallback = await cache.match(INDEX_URL);
          return fallback || Response.error();
        }
      })(),
    );
    return;
  }

  // Everything else is precached and content-hashed, so cache-first is safe.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return Response.error();
      }
    })(),
  );
});

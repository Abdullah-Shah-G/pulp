/* All For One Tool service worker. Generated into dist/sw.js by scripts/build-sw.mjs — edit the template, not dist. */
const CACHE_NAME = "__CACHE_NAME__";
const RUNTIME_CACHE = "__RUNTIME_CACHE__";
const PRECACHE = __PRECACHE__;
const INDEX_URL = new URL("./index.html", self.location.href).href;
const SCOPE_URL = new URL("./", self.location.href).href;
const ASSETS_URL = new URL("./assets/", self.location.href).href;

// Install: precache only the eager shell (page, entry bundle, CSS, fonts,
// icons, manifest). Heavy tools and their engines stay out of the install.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE.map(async (path) => {
          const url = new URL(path, self.location.href).href;
          const response = await fetch(new Request(url, { cache: "reload" }));
          if (!response.ok) {
            throw new Error("All For One Tool precache failed for " + path + ": " + response.status);
          }
          await cache.put(url, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

// Activate: drop caches from older builds, including their runtime chunks, and
// any legacy caches left over from the pre-rebrand (pulp-*) worker.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              (key.startsWith("allforone-") || key.startsWith("pulp-")) &&
              key !== CACHE_NAME &&
              key !== RUNTIME_CACHE,
          )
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

// Navigations: network first so a new deploy is picked up, falling back to the
// cached shell so deep links and offline reloads keep working.
async function handleNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const fallback = (await cache.match(INDEX_URL)) || (await cache.match(SCOPE_URL));
    return fallback || Response.error();
  }
}

async function handleNonAsset(request) {
  const shell = await caches.open(CACHE_NAME);
  const cached = await shell.match(request);
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch {
    return Response.error();
  }
}

// Hashed assets: shell first, then the runtime cache, then the network. A
// successful first fetch (a lazy tool chunk, PDF.js worker, spreadsheet
// engine…) is stored so the same tool keeps working offline afterwards.
async function handleAsset(request) {
  const shell = await caches.open(CACHE_NAME);
  const precached = await shell.match(request);
  if (precached) return precached;

  const runtime = await caches.open(RUNTIME_CACHE);
  const cached = await runtime.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await runtime.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(SCOPE_URL)) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (url.href.startsWith(ASSETS_URL)) {
    event.respondWith(handleAsset(request));
    return;
  }
  event.respondWith(handleNonAsset(request));
});

const CACHE_VERSION = "accessed-shell-v1";
const PRECACHE_URLS = [
  "/",
  "/manifest.json",
  "/favicon.svg",
  "/favicon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_VERSION)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";

  // Never intercept API calls, WebSockets, or Vite HMR
  if (isSameOrigin && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/vite-hmr"))) {
    return;
  }

  if (!isSameOrigin && !isGoogleFonts) {
    return;
  }

  // Navigation requests: network-first, fall back to cached route or app shell '/'
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => {
              cache.put(request, copy.clone()).catch(() => {});
              cache.put("/", copy).catch(() => {});
            });
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          return (
            (await cache.match(request)) ||
            (await cache.match("/")) ||
            new Response("Offline — open a saved chapter once connected.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        })
    );
    return;
  }

  // Static assets & fonts: network-first with cache fallback so updates stay fresh online
  // and full app shell + fonts remain available offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && (response.ok || response.type === "opaque")) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => {
            cache.put(request, copy).catch(() => {});
          });
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_VERSION);
        const cached = await cache.match(request, { ignoreSearch: isSameOrigin });
        if (cached) return cached;
        return new Response("", { status: 504, statusText: "Offline" });
      })
  );
});

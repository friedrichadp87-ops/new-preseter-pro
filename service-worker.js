/*
 * WebPresenter Pro — Progressive Web App service worker.
 * Offline support is intentionally limited to the app shell and same-origin files.
 * Firebase/authentication, remote media, and large Bible datasets are not cached here.
 */
const WP_CACHE_PREFIX = "webpresenter-pro-shell-";
const WP_CACHE_VERSION = "20261218-active-queue-v1";
const WP_CACHE_NAME = WP_CACHE_PREFIX + WP_CACHE_VERSION;

const WP_APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/css/styles.css?v=20261216-motion-graphics-library-v1",
  "/js/state.js",
  "/js/auth.js",
  "/js/bible.js?v=20261218-active-queue-v1",
  "/js/songs.js?v=20261218-active-queue-v1",
  "/js/warta.js?v=20261218-active-queue-v1",
  "/js/media.js?v=20261218-active-queue-v1",
  "/js/outputs.js?v=20261218-active-queue-v1",
  "/js/main.js",
  "/js/assistant-pdf.js",
  "/js/multi-device-engine.js?v=20261218-active-queue-v1",
  "/js/tutorial.js?v=20261215-wlspotlight-v5",
  "/js/pwa-register.js?v=20261218-rooms-cooperator-v5"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(WP_CACHE_NAME);
    await Promise.all(
      WP_APP_SHELL.map(async (url) => {
        try {
          const response = await fetch(url, { cache: "reload" });
          if (response && response.ok) {
            await cache.put(url, response.clone());
          }
        } catch (error) {
          // One unavailable asset should not prevent the service worker installing.
          console.warn("[WebPresenter PWA] Asset belum dapat dicache:", url, error);
        }
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(WP_CACHE_PREFIX) && key !== WP_CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // HTML always tries the network first so application updates and login flows remain current.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(WP_CACHE_NAME);
          await cache.put("/index.html", response.clone());
        }
        return response;
      } catch (error) {
        const cachedPage = await caches.match("/index.html");
        if (cachedPage) return cachedPage;
        return new Response(
          "WebPresenter Pro belum tersedia secara offline. Hubungkan perangkat ke internet lalu muat ulang halaman.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        );
      }
    })());
    return;
  }

  // Cache only local application shell assets. Do not intercept Firebase or media APIs.
  const isAppAsset =
    url.pathname.startsWith("/js/") ||
    url.pathname.startsWith("/css/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";

  if (!isAppAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(WP_CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      return new Response("Aset WebPresenter Pro belum tersimpan di perangkat ini.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

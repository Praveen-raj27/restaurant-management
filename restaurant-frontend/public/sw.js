const CACHE_PREFIX = "restora-pwa-";
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
        "/",
        OFFLINE_URL,
        "/manifest.webmanifest",
        "/restora-192.png",
        "/restora-512.png",
      ]),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    // Show a generic alert if a payload cannot be read.
  }
  const allowedPaths = ["/waiter/orders", "/kitchen", "/cashier"];
  const url = allowedPaths.includes(payload.url) ? payload.url : "/dashboard";
  event.waitUntil(self.registration.showNotification(payload.title || "Restora", {
    body: payload.body || "There is new restaurant activity.",
    icon: "/restora-192.png",
    badge: "/restora-192.png",
    tag: payload.tag || "restora-activity",
    data: { url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = ["/waiter/orders", "/kitchen", "/cashier", "/dashboard"]
    .includes(event.notification.data?.url) ? event.notification.data.url : "/dashboard";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const client = clients.find((item) => new URL(item.url).origin === self.location.origin);
      if (client) {
        // Let the SPA navigate without reloading and losing its in-memory session.
        client.postMessage({ type: "RESTORA_NOTIFICATION_OPEN", path });
        return client.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match("/")) || (await cache.match(OFFLINE_URL));
        }),
    );
    return;
  }

  // Cache only versioned build assets. API and Socket.IO traffic are untouched.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(async (cachedResponse) => {
        if (cachedResponse) return cachedResponse;

        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, response.clone());
        }
        return response;
      }),
    );
  }
});

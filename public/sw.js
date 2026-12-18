const CACHE_PREFIX = "cpl-pwa-";
const CACHE_VERSION = "v3";
const STATIC_CACHE = `${CACHE_PREFIX}${CACHE_VERSION}-static`;
const REQUIRED_STATIC_ASSETS = ["/offline.html"];
const OPTIONAL_STATIC_ASSETS = [
  "/pwa-icons/v1/192",
  "/pwa-icons/v1/512",
  "/pwa-icons/v1/maskable",
  "/pwa-icons/v1/apple",
];
const STATIC_ASSETS = [...REQUIRED_STATIC_ASSETS, ...OPTIONAL_STATIC_ASSETS];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await cache.addAll(REQUIRED_STATIC_ASSETS);
      await Promise.allSettled(OPTIONAL_STATIC_ASSETS.map((asset) => cache.add(asset)));
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== STATIC_CACHE)
      .map((key) => caches.delete(key)),
    )),
  );
  self.clients.claim();
});

function isUnsafeToCache(url) {
  return url.pathname.startsWith("/api/") || url.hostname.includes("supabase.co") || url.hostname.includes("supabase.in");
}

function isScoreSheetRoute(url) {
  return url.origin === self.location.origin && /^\/(training|competition)-score-sheets\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/?$/i.test(url.pathname);
}

function isStaticAppShellAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
}

async function cachedAsset(request) {
  try {
    return await (await caches.open(STATIC_CACHE)).match(request);
  } catch {
    return undefined;
  }
}

async function rememberAsset(request, response) {
  if (!response.ok || response.type !== "basic" || response.redirected) return;
  try {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, response.clone());
  } catch {
    // Disabled storage or a full cache must not discard a valid network response.
  }
}

// An in-app transition loads React data instead of a navigation document.
// Prepare only the public HTML shell and its immutable scripts and styles.
// Never cache the React payload, an API response or a redirect as a page.
const preparingSheets = new Map();

async function prepareSheet(url) {
  const cache = await caches.open(STATIC_CACHE);
  const options = { credentials: "omit", mode: "same-origin", redirect: "error" };
  const request = new Request(url.href, { ...options, headers: { Accept: "text/html" } });
  const page = await fetch(request);
  if (page.status !== 200 || page.type !== "basic" || page.redirected ||
      !/^text\/html\b/i.test(page.headers.get("Content-Type") || "")) return;

  const html = await page.clone().text();
  const assets = new Set();
  for (const [, path] of html.matchAll(/\b(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)) {
    const asset = new URL(path.replaceAll("&amp;", "&"), url);
    if (isStaticAppShellAsset(asset)) assets.add(asset.href);
  }
  if (!assets.size) return;
  // Keep the previous shell until all assets for its replacement are available.
  await Promise.all(Array.from(assets, async href => {
    const resource = new Request(href, options);
    if (await cache.match(resource)) return;
    const response = await fetch(resource);
    if (response.status !== 200 || response.type !== "basic" || response.redirected) throw new Error("Asset unavailable");
    await cache.put(resource, response);
  }));
  await cache.put(request, page);
}

self.addEventListener("message", event => {
  if (event.origin !== self.location.origin || event.data?.type !== "prepare-score-sheet") return;
  const path = event.data.path;
  if (typeof path !== "string" || !/^\/(training|competition)-score-sheets\/[0-9a-f-]{36}\/?$/i.test(path)) return;
  const url = new URL(path, self.location.origin);
  if (!isScoreSheetRoute(url)) return;
  if (!preparingSheets.has(path)) {
    const task = prepareSheet(url).catch(() => {
      // Preparing an offline copy must never interrupt the active editor.
    }).finally(() => preparingSheets.delete(path));
    preparingSheets.set(path, task);
  }
  event.waitUntil(preparingSheets.get(path));
});

async function offlineFallback() {
  return (await cachedAsset("/offline.html")) || new Response("Offline. Reconnect to open this page.", {
    status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function scoreSheetNavigationResponse(request) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    return (await cachedAsset(request)) || offlineFallback();
  }
  await rememberAsset(request, response);
  return response;
}

async function staticAppShellResponse(request) {
  const cached = await cachedAsset(request);
  if (cached) return cached;
  const response = await fetch(request);
  await rememberAsset(request, response);
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || isUnsafeToCache(url)) return;

  if (request.mode === "navigate") {
    if (isScoreSheetRoute(url)) {
      event.respondWith(scoreSheetNavigationResponse(request));
      return;
    }
    event.respondWith(fetch(request).catch(offlineFallback));
    return;
  }

  if (isStaticAppShellAsset(url)) {
    event.respondWith(staticAppShellResponse(request));
    return;
  }

  if (url.origin === self.location.origin && STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(cachedAsset(request).then((cached) => cached || fetch(request)));
  }
});

function safeNotificationHref(href) {
  if (!href || typeof href !== "string" || !href.startsWith("/") || href.startsWith("//")) return "/notifications";
  try {
    const url = new URL(href, self.location.origin);
    if (url.origin !== self.location.origin) return "/notifications";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/notifications";
  }
}

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === "string" && payload.title.trim() ? payload.title : "Clay Performance Lab";
  const body = typeof payload.body === "string" ? payload.body : undefined;
  const href = safeNotificationHref(payload.href);
  event.waitUntil(self.registration.showNotification(title, { body, data: { href }, icon: "/pwa-icons/v1/192", badge: "/pwa-icons/v1/192" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = safeNotificationHref(event.notification && event.notification.data && event.notification.data.href);
  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windowClients) {
      const url = new URL(client.url);
      if (url.origin === self.location.origin && "focus" in client) {
        await client.focus();
        if ("navigate" in client) return client.navigate(href);
        return;
      }
    }
    return self.clients.openWindow(href);
  })());
});

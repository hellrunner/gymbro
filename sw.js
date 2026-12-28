// Офлайн. VERSION, SHELL и FORM_VERSION проставляет scripts/build_web.py.
const VERSION = "678c83a7fae4";
const FORM_VERSION = "a195c909ccfc";
const SHELL = ["app.css", "app.js", "data/exercises.json", "data/programs.json", "index.html", "js/activity.js", "js/admin-key.js", "js/admin.js", "js/catalog.js", "js/charts.js", "js/duo.js", "js/form/coach.js", "js/form/counter.js", "js/form/draw.js", "js/form/keyframes.js", "js/form/live.js", "js/form/media.js", "js/form/metrics.js", "js/form/pose.js", "js/form/profiles.js", "js/form/report.js", "js/jar.js", "js/partner.js", "js/plates.js", "js/records.js", "js/router.js", "js/screens/admin.js", "js/screens/camera.js", "js/screens/duo.js", "js/screens/exercise.js", "js/screens/exercises.js", "js/screens/home.js", "js/screens/jar.js", "js/screens/program.js", "js/screens/progress.js", "js/screens/session.js", "js/screens/settings.js", "js/screens/together.js", "js/screens/weight.js", "js/screens/workout.js", "js/store.js", "js/tg.js", "js/timer.js", "js/ui.js", "js/workout.js", "vendor/fonts/fonts.css", "vendor/fonts/golos-cyrillic.woff2", "vendor/fonts/golos-latin.woff2", "vendor/fonts/sofia-cyrillic.woff2", "vendor/fonts/sofia-latin.woff2"];

const SHELL_CACHE = `shell-${VERSION}`;
const FORM_CACHE = `form-${FORM_VERSION}`;
const MEDIA_CACHE = "media-v1";
const MEDIA_LIMIT = 200;
const MEDIA_HOST = "raw.githubusercontent.com";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // cache: "reload", чтобы не взять устаревшее из HTTP-кэша.
      cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })))),
  );
});

self.addEventListener("activate", (event) => {
  const keep = [SHELL_CACHE, FORM_CACHE, MEDIA_CACHE];
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => !keep.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

async function cacheFirst(request, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.status === 200) {
    try {
      await cache.put(request, response.clone());
      if (limit) {
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((k) => cache.delete(k)));
      }
    } catch { /* нет места: просто не кэшируем */ }
  }
  return response;
}

async function shell(request) {
  const cache = await caches.open(SHELL_CACHE);
  const key = request.mode === "navigate" ? new URL("index.html", self.registration.scope) : request;
  return (await cache.match(key, { ignoreSearch: true })) ?? fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname === MEDIA_HOST) {
    event.respondWith(cacheFirst(request, MEDIA_CACHE, MEDIA_LIMIT));
  } else if (url.origin === location.origin && url.href.startsWith(self.registration.scope)) {
    const form = url.pathname.includes("/vendor/mediapipe/");
    event.respondWith(form ? cacheFirst(request, FORM_CACHE) : shell(request));
  }
});

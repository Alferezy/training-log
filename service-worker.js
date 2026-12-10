"use strict";

const CACHE_NAME = "training-log-v43";
const APP_FILES = [
  "./",
  "./index.html",
  "./log.html",
  "./history.html",
  "./styles.css",
  "./startup.js",
  "./skills.html",
  "./skills.css",
  "./skills.js",
  "./skills-data.json",
  "./training-plan.json",
  "./calisthenics_skills.json",
  "./skill-progression-seed.json",
  ...Array.from({ length: 29 }, (_, index) =>
    `./images/skills/user/attachment-${String(index + 1).padStart(2, "0")}.jpg`
  ),
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(APP_FILES.map(async (file) => {
          const assetUrl = new URL(file, self.registration.scope);
          assetUrl.searchParams.set("precache", CACHE_NAME);
          const response = await fetch(assetUrl, { cache: "reload" });
          if (!response.ok) throw new Error(`Could not precache ${file} (${response.status}).`);
          await cache.put(new URL(file, self.registration.scope).href, response);
        }));
        await self.skipWaiting();
      })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) =>
      cached || fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
    )
  );
});

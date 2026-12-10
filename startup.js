"use strict";

const FIRST_OPEN_KEY = "training-log-first-open-v1";
const LIVE_PREVIEW = new URLSearchParams(location.search).get("dev") === "1";
window.TRAINING_LIVE_PREVIEW = LIVE_PREVIEW;

if (LIVE_PREVIEW) {
  const liveReloadScript = document.createElement("script");
  liveReloadScript.src = "./live-reload.js?dev=1";
  liveReloadScript.defer = true;
  document.head.append(liveReloadScript);
  document.addEventListener("DOMContentLoaded", () => {
    for (const link of document.querySelectorAll('a[href]')) {
      const target = new URL(link.href, location.href);
      if (target.origin !== location.origin) continue;
      target.searchParams.set("dev", "1");
      link.href = target.href;
    }
  });
}

if (LIVE_PREVIEW && "serviceWorker" in navigator) {
  const reloadKey = "training-log-live-preview-reloaded-v1";
  const hadController = Boolean(navigator.serviceWorker.controller);
  Promise.all([
    navigator.serviceWorker.getRegistrations().then((registrations) =>
      Promise.all(registrations.map((registration) => registration.unregister()))
    ),
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("training-log-v")).map((key) => caches.delete(key))
    )),
  ]).then(() => {
    if (hadController && sessionStorage.getItem(reloadKey) !== "1") {
      sessionStorage.setItem(reloadKey, "1");
      location.reload();
    }
  }).catch((error) => console.error("Could not disable the offline cache for live preview.", error));
}

try {
  if (localStorage.getItem(FIRST_OPEN_KEY) === null) {
    document.documentElement.dataset.firstOpen = "true";
    localStorage.setItem(FIRST_OPEN_KEY, "true");
  } else {
    document.documentElement.dataset.firstOpen = "false";
  }
} catch (error) {
  console.error("Could not read the app's first-open state.", error);
}

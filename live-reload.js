"use strict";

let lastLiveVersion = null;
let reloadRequested = false;

async function checkForLiveChanges() {
  if (reloadRequested || document.visibilityState === "hidden") return;
  try {
    const response = await fetch(`./__live_version?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return;
    const { version } = await response.json();
    if (lastLiveVersion === null) {
      lastLiveVersion = version;
    } else if (version !== lastLiveVersion) {
      reloadRequested = true;
      location.reload();
    }
  } catch (error) {
    console.debug("Live preview server is not reachable yet.", error);
  }
}

checkForLiveChanges();
window.setInterval(checkForLiveChanges, 1200);

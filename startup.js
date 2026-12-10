"use strict";

const FIRST_OPEN_KEY = "training-log-first-open-v1";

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

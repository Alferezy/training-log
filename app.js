"use strict";

const appStartedAt = performance.now();
const STORAGE_KEY = "training-log-workouts-v1";
const typeDetails = {
  mma: { label: "LANDUTAKOA", placeholder: "adib. lurreko borroka, kolpeak, sparring-a", name: "focus" },
  calisthenics: { label: "LANDUTAKO ARIKETAK", placeholder: "adib. dominadak, barrako flexioak, eskuko zutikakoa", name: "movements" },
  running: { label: "DISTANTZIA (KM)", placeholder: "5.0", name: "distance", inputType: "number" },
};
const typeLabels = { mma: "MMA", calisthenics: "KALISTENIA", running: "KORRIKA" };
const typeSymbols = { mma: "◈", calisthenics: "↗", running: "⌁" };
const basqueMonths = [
  "urtarrilaren", "otsailaren", "martxoaren", "apirilaren",
  "maiatzaren", "ekainaren", "uztailaren", "abuztuaren",
  "irailaren", "urriaren", "azaroaren", "abenduaren",
];
const form = document.querySelector("#workout-form");
const detailContainer = document.querySelector("#type-detail");
const list = document.querySelector("#workout-list");
const emptyState = document.querySelector("#empty-state");
const filter = document.querySelector("#history-filter");
const storageError = document.querySelector("#storage-error");

function revealApp() {
  const delay = Math.max(0, 550 - (performance.now() - appStartedAt));
  window.setTimeout(() => document.body.classList.add("app-ready"), delay);
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function loadWorkouts() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === null) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Stored workout data is not a list.");
    return parsed.filter((workout) => {
      if (
        !workout ||
        typeof workout.id !== "string" ||
        !typeLabels[workout.type] ||
        !/^\d{4}-\d{2}-\d{2}$/.test(workout.date) ||
        !Number.isFinite(workout.duration) ||
        workout.duration <= 0
      ) return false;
      if (workout.type === "running") return Number.isFinite(workout.distance) && workout.distance > 0;
      return true;
    });
  } catch (error) {
    console.error("Could not load training sessions.", error);
    storageError.hidden = false;
    return [];
  }
}

let workouts = loadWorkouts();

function saveWorkouts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workouts));
    storageError.hidden = true;
    return true;
  } catch (error) {
    console.error("Could not save training sessions.", error);
    storageError.hidden = false;
    return false;
  }
}

function selectedType() {
  return form.elements.type.value;
}

function renderTypeDetail() {
  const config = typeDetails[selectedType()];
  const inputType = config.inputType || "text";
  const constraints = inputType === "number" ? 'min="0.01" max="9999" step="0.01" required' : 'maxlength="100"';
  detailContainer.innerHTML = `
    <label class="field">
      <span class="field-label">${config.label}${selectedType() === "running" ? "" : ' <span class="field-hint">(AUKERAKOA)</span>'}</span>
      <input name="${config.name}" type="${inputType}" ${constraints} placeholder="${config.placeholder}" ${selectedType() === "running" ? "" : "autocomplete=\"off\""}>
    </label>`;
}

function getWeekStart(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayFromMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - dayFromMonday);
  return start;
}

function formatDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return `${year}ko ${basqueMonths[month - 1]} ${day}a`;
}

function renderStats() {
  const weekStart = getWeekStart(new Date());
  const weekWorkouts = workouts.filter((workout) => {
    const [year, month, day] = workout.date.split("-").map(Number);
    const workoutDate = new Date(year, month - 1, day);
    return workoutDate >= weekStart && workoutDate <= new Date();
  });
  const minutes = weekWorkouts.reduce((total, workout) => total + workout.duration, 0);
  const distance = weekWorkouts
    .filter((workout) => workout.type === "running")
    .reduce((total, workout) => total + (workout.distance || 0), 0);
  document.querySelector("#week-count").textContent = String(weekWorkouts.length);
  document.querySelector("#week-minutes").innerHTML = `${minutes}<span class="stat-unit">min</span>`;
  document.querySelector("#week-distance").innerHTML = `${distance.toFixed(1).replace(".", ",")}<span class="stat-unit">km</span>`;
}

function makeWorkoutItem(workout) {
  const item = document.createElement("li");
  item.className = "workout-item";

  const symbol = document.createElement("span");
  symbol.className = "workout-symbol";
  symbol.setAttribute("aria-hidden", "true");
  symbol.textContent = typeSymbols[workout.type];

  const main = document.createElement("div");
  main.className = "workout-main";
  const titleRow = document.createElement("div");
  titleRow.className = "workout-title-row";
  const title = document.createElement("h3");
  title.className = "workout-title";
  title.textContent = typeLabels[workout.type];
  const date = document.createElement("span");
  date.className = "workout-date";
  date.textContent = formatDate(workout.date);
  titleRow.append(title, date);

  const meta = document.createElement("div");
  meta.className = "workout-meta";
  const duration = document.createElement("span");
  duration.textContent = `${workout.duration} MIN`;
  meta.append(duration);
  if (workout.type === "running" && Number.isFinite(workout.distance)) {
    const distance = document.createElement("span");
    distance.textContent = `${workout.distance.toFixed(2).replace(".", ",")} KM`;
    meta.append(distance);
    if (workout.duration > 0) {
      const pace = document.createElement("span");
      const paceMinutes = workout.duration / workout.distance;
      const wholeMinutes = Math.floor(paceMinutes);
      const seconds = Math.round((paceMinutes - wholeMinutes) * 60) % 60;
      pace.textContent = `${wholeMinutes}:${String(seconds).padStart(2, "0")} /KM`;
      meta.append(pace);
    }
  } else if (workout.detail) {
    const detail = document.createElement("span");
    detail.className = "workout-detail";
    detail.textContent = workout.detail;
    meta.append(detail);
  }

  main.append(titleRow, meta);
  if (workout.notes) {
    const notes = document.createElement("p");
    notes.className = "workout-notes";
    notes.textContent = workout.notes;
    main.append(notes);
  }

  const remove = document.createElement("button");
  remove.className = "delete-button";
  remove.type = "button";
  remove.setAttribute("aria-label", `Ezabatu ${typeLabels[workout.type]} entrenamendua (${formatDate(workout.date)})`);
  remove.textContent = "×";
  remove.addEventListener("click", () => {
    const previousWorkouts = workouts;
    workouts = workouts.filter((entry) => entry.id !== workout.id);
    if (saveWorkouts()) render();
    else workouts = previousWorkouts;
  });

  item.append(symbol, main, remove);
  return item;
}

function renderHistory() {
  const selectedFilter = filter.value;
  const visibleWorkouts = workouts
    .filter((workout) => selectedFilter === "all" || workout.type === selectedFilter)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  list.replaceChildren(...visibleWorkouts.map(makeWorkoutItem));
  emptyState.hidden = visibleWorkouts.length > 0;
  if (!visibleWorkouts.length && workouts.length > 0) {
    emptyState.querySelector("h3").textContent = "Ez dago entrenamendurik mota honetan oraindik.";
    emptyState.querySelector("p").textContent = "Aukeratu beste mota bat edo gehitu entrenamendu berri bat.";
  } else {
    emptyState.querySelector("h3").textContent = "Hasi hemen hurrengo saioa.";
    emptyState.querySelector("p").textContent = "Gehitu entrenamendua, eta hemen gordeko ditugu zure saioak.";
  }
}

function render() {
  renderStats();
  renderHistory();
}

form.addEventListener("change", (event) => {
  if (event.target.name === "type") renderTypeDetail();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  const data = new FormData(form);
  const type = String(data.get("type"));
  const workout = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    date: String(data.get("date")),
    duration: Number(data.get("duration")),
    notes: String(data.get("notes") || "").trim(),
  };
  if (type === "running") {
    workout.distance = Number(data.get("distance"));
  } else {
    workout.detail = String(data.get(typeDetails[type].name) || "").trim();
  }

  const previousWorkouts = workouts;
  workouts = [...workouts, workout];
  if (saveWorkouts()) {
    form.reset();
    form.elements.type.value = type;
    document.querySelector("#workout-date").value = localDateString();
    renderTypeDetail();
    render();
  } else {
    workouts = previousWorkouts;
  }
});

filter.addEventListener("change", renderHistory);

document.querySelector("#workout-date").value = localDateString();
renderTypeDetail();
render();
revealApp();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the offline app worker.", error);
    });
  });
}

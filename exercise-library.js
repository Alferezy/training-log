"use strict";

const libraryGrid = document.querySelector("#exercise-library-grid");
const searchInput = document.querySelector("#exercise-search");
const countLabel = document.querySelector("#exercise-count");
const difficultyFilter = document.querySelector("#exercise-difficulty");
const muscleFilter = document.querySelector("#exercise-muscle");
const locationFilter = document.querySelector("#exercise-location");
const equipmentFilter = document.querySelector("#exercise-equipment");
const emptyLabel = document.querySelector("#exercise-library-empty");
const errorLabel = document.querySelector("#exercise-library-error");
let libraryEntries = [];
const muscleGroupRules = {
  chest: ["pecs", "upper_chest"],
  back: ["lats", "teres_major", "traps", "upper_back", "lower_back", "rhomboids", "mid_back", "lower_traps", "upper_traps"],
  arms: ["biceps", "triceps", "brachialis", "forearms", "forearm_flexors", "forearm_extensors", "grip"],
  shoulders: ["anterior_delts", "lateral_delts", "rear_delts", "delts", "serratus", "rotator_cuff"],
  core: ["abs", "obliques", "core", "quadratus_lumborum"],
  hips: ["glutes", "hip_flexors", "adductors", "abductors"],
  legs: ["quads", "hamstrings", "calves", "tibialis", "adductors", "abductors"],
};

function showLibraryPage() {
  const firstOpen = document.documentElement.dataset.firstOpen === "true";
  window.setTimeout(() => {
    document.body.classList.add("app-ready");
    document.documentElement.dataset.firstOpen = "false";
  }, firstOpen ? 450 : 0);
}

function formatStep(prescription = {}) {
  if (prescription.hold_s !== undefined) return `${prescription.sets || 1} × ${prescription.hold_s} sec hold`;
  if (prescription.reps !== undefined) return `${prescription.sets || 1} × ${prescription.reps} reps`;
  if (prescription.time_s !== undefined) return `${prescription.time_s} sec`;
  if (prescription.time_min !== undefined) return `${prescription.time_min} min`;
  return "See training plan";
}

function renderLibrary() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const difficulty = difficultyFilter.value;
  const muscle = muscleFilter.value;
  const location = locationFilter.value;
  const equipment = equipmentFilter.value;
  const visible = libraryEntries.filter((entry) => {
    const textMatches = `${entry.name} ${entry.sessions.join(" ")} ${entry.chainName} ${entry.currentText} ${entry.nextText} ${entry.muscleNames.join(" ")} ${entry.equipment.join(" ")} ${entry.tendon}`
      .toLocaleLowerCase().includes(query);
    const difficultyMatches = difficulty === "all"
      || (difficulty === "easy" && entry.difficulty <= 3)
      || (difficulty === "medium" && entry.difficulty >= 4 && entry.difficulty <= 6)
      || (difficulty === "hard" && entry.difficulty >= 7);
    const muscleMatches = muscle === "all"
      || [...(entry.muscles.primary || []), ...(entry.muscles.secondary || [])]
        .some((id) => muscleGroupRules[muscle]?.includes(id));
    const locationMatches = location === "all" || entry.locations.includes(location);
    const equipmentMatches = equipment === "all" || entry.equipment.includes(equipment);
    return textMatches && difficultyMatches && muscleMatches && locationMatches && equipmentMatches;
  });
  countLabel.textContent = `${visible.length} / ${libraryEntries.length} EXERCISES`;
  emptyLabel.hidden = visible.length > 0;
  libraryGrid.replaceChildren(...visible.map((entry) => {
    const card = document.createElement("article");
    card.className = "exercise-library-card";
    const number = document.createElement("span");
    number.className = "exercise-library-index";
    number.textContent = entry.chainName ? "PROGRESSION" : "MOVEMENT";
    const title = document.createElement("h2");
    title.textContent = entry.name;
    const context = document.createElement("p");
    context.className = "exercise-library-context";
    context.textContent = entry.sessions.join(" · ") || "Catalog movement";
    card.append(number, title, context);
    const muscles = document.createElement("div");
    muscles.className = "exercise-library-muscles";
    for (const [label, ids, kind] of [
      ["PRIMARY", entry.muscles.primary || [], "primary"],
      ["SECONDARY", entry.muscles.secondary || [], "secondary"],
    ]) {
      if (!ids.length) continue;
      const group = document.createElement("div");
      group.className = `exercise-muscle-group ${kind}`;
      const groupLabel = document.createElement("small");
      groupLabel.textContent = label;
      const tags = document.createElement("div");
      tags.className = "exercise-muscle-tags";
      for (const muscle of ids) {
        const tag = document.createElement("span");
        tag.className = `exercise-muscle-tag ${kind}`;
        tag.textContent = entry.muscleNamesById[muscle] || muscle.replace(/_/g, " ");
        tags.append(tag);
      }
      group.append(groupLabel, tags);
      muscles.append(group);
    }
    card.append(muscles);
    if (entry.equipment.length) {
      const equipment = document.createElement("p");
      equipment.className = "exercise-library-equipment";
      equipment.textContent = `EQUIPMENT · ${entry.equipment.join(" · ")}`;
      card.append(equipment);
    }
    const metadata = document.createElement("div");
    metadata.className = "exercise-library-meta";
    const difficulty = document.createElement("span");
    difficulty.textContent = `LEVEL ${entry.difficulty}/10`;
    const tendon = document.createElement("span");
    tendon.className = `tendon-level tendon-${entry.tendon}`;
    tendon.textContent = `${entry.tendon.toUpperCase()} TENDON LOAD`;
    metadata.append(difficulty, tendon);
    card.append(metadata);
    if (entry.chainName) {
      const current = document.createElement("div");
      current.className = "exercise-library-step";
      const currentLabel = document.createElement("small");
      currentLabel.textContent = `CURRENT · ${entry.chainName}`;
      const currentText = document.createElement("p");
      currentText.textContent = entry.currentText || "Current step not confirmed";
      current.append(currentLabel, currentText);
      card.append(current);
      if (entry.nextText) {
        const next = document.createElement("div");
        next.className = "exercise-library-step is-next";
        const nextLabel = document.createElement("small");
        nextLabel.textContent = "SUGGESTED NEXT";
        const nextText = document.createElement("p");
        nextText.textContent = entry.nextText;
        next.append(nextLabel, nextText);
        card.append(next);
      }
    } else {
      const noProgression = document.createElement("p");
      noProgression.className = "exercise-library-no-progression";
      noProgression.textContent = entry.warmup ? "Warm-up / prep" : "No progression chain attached";
      card.append(noProgression);
    }
    return card;
  }));
}

async function loadLibrary() {
  try {
    await (window.TRAINING_CLOUD_READY || Promise.resolve());
    const [planResponse, progressionResponse, libraryResponse] = await Promise.all([
      fetch("./training_plan.json"),
      fetch("./progressions.json"),
      fetch("./exercise_library.json"),
    ]);
    if (!planResponse.ok || !progressionResponse.ok || !libraryResponse.ok) throw new Error("Could not load the exercise data.");
    const [plan, progressions, library] = await Promise.all([planResponse.json(), progressionResponse.json(), libraryResponse.json()]);
    let savedSteps = {};
    try {
      const tracking = JSON.parse(localStorage.getItem("training-log-progress-tracking-v2") || "{}");
      savedSteps = Object.fromEntries((tracking.seed?.chain_progress || [])
        .filter((entry) => entry.chain_id && entry.current_step_id)
        .map((entry) => [entry.chain_id, entry.current_step_id]));
      Object.assign(savedSteps, JSON.parse(localStorage.getItem("training-log-chain-progress-v1") || "{}").steps || {});
    }
    catch (error) { console.warn("Could not read saved progression steps.", error); }
    const planned = new Map();
    for (const [sessionId, session] of Object.entries(plan.sessions || {})) {
      for (const entry of session.entries || []) {
        if (!planned.has(entry.exercise)) planned.set(entry.exercise, { name: entry.name, sessions: [], chainId: entry.chain, warmup: Boolean(entry.warmup) });
        const record = planned.get(entry.exercise);
        if (!record.sessions.includes(session.name)) record.sessions.push(session.name);
        if (!record.chainId && entry.chain) record.chainId = entry.chain;
      }
    }
    const progressionByExercise = new Map();
    for (const [chainId, chain] of Object.entries(progressions.chains || {})) {
      const stepId = savedSteps[chainId] || progressions.seed_current_steps?.[chainId];
      const current = chain.steps.find((step) => step.id === stepId);
      const nextRef = current?.next;
      const next = typeof nextRef === "string"
        ? chain.steps.find((step) => step.id === nextRef)
        : (nextRef ? progressions.chains?.[nextRef.chain]?.steps.find((step) => step.id === nextRef.step) : null);
      for (const step of chain.steps) {
        if (!progressionByExercise.has(step.exercise)) progressionByExercise.set(step.exercise, { chainId, chain, current, next });
      }
    }
    const muscleNamesById = Object.fromEntries((library.muscles || []).map((muscle) => [
      muscle.id,
      muscle.name || muscle.id.replace(/_/g, " "),
    ]));
    const equipmentOptions = [...new Set((library.exercises || []).flatMap((exercise) => exercise.equipment || []))].sort();
    for (const equipment of equipmentOptions) {
      const option = document.createElement("option");
      option.value = equipment;
      option.textContent = equipment;
      equipmentFilter.append(option);
    }
    libraryEntries = (library.exercises || []).map((exercise) => {
      const planInfo = planned.get(exercise.id);
      const progression = progressionByExercise.get(exercise.id);
      const chainId = planInfo?.chainId || progression?.chainId;
      const chain = chainId ? progressions.chains?.[chainId] : null;
      const currentId = savedSteps[chainId] || progressions.seed_current_steps?.[chainId];
      const current = chain?.steps.find((step) => step.id === currentId) || progression?.current;
      const nextRef = current?.next;
      const next = typeof nextRef === "string"
        ? chain?.steps.find((step) => step.id === nextRef)
        : (nextRef ? progressions.chains?.[nextRef.chain]?.steps.find((step) => step.id === nextRef.step) : null);
      return {
        id: exercise.id,
        name: exercise.name,
        muscleNames: [
          ...(exercise.muscles?.primary || []),
          ...(exercise.muscles?.secondary || []),
        ].map((muscleId) => muscleNamesById[muscleId] || muscleId),
        sessions: planInfo?.sessions || [],
        chainName: chain?.name || "",
        currentText: current ? `${current.exercise.replace(/_/g, " ")} · ${formatStep(current.prescription)}` : "",
        nextText: next ? `${next.exercise.replace(/_/g, " ")} · ${formatStep(next.prescription)}` : "",
        warmup: planInfo?.warmup || false,
        muscles: exercise.muscles || { primary: [], secondary: [] },
        muscleNamesById,
        equipment: exercise.equipment || [],
        locations: exercise.suitable_locations || [],
        difficulty: exercise.difficulty || 1,
        tendon: exercise.tendon?.level || "low",
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    renderLibrary();
  } catch (error) {
    console.error(error);
    errorLabel.textContent = "The exercise library could not load its plan data.";
    errorLabel.hidden = false;
    countLabel.textContent = "DATA UNAVAILABLE";
  } finally {
    showLibraryPage();
  }
}

searchInput.addEventListener("input", renderLibrary);
difficultyFilter.addEventListener("change", renderLibrary);
muscleFilter.addEventListener("change", renderLibrary);
locationFilter.addEventListener("change", renderLibrary);
equipmentFilter.addEventListener("change", renderLibrary);
loadLibrary();

if ("serviceWorker" in navigator && !window.TRAINING_LIVE_PREVIEW) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the offline app worker.", error);
    });
  });
}

"use strict";

const appStartedAt = performance.now();
const STORAGE_KEY = "training-log-workouts-v1";
const PROGRESSION_STORAGE_KEY = "training-log-progression-steps-v1";
const TRACKING_STORAGE_KEY = "training-log-progress-tracking-v2";
const PROGRESSION_SOURCES = ["plan", "skills_file", "none"];
const SECONDS_PER_REP = 3;
const DEFAULT_REST_SECONDS = 120;
const typeLabels = { calisthenics: "KALISTENIA", running: "KORRIKA" };
const typeSymbols = { calisthenics: "↗", running: "⌁" };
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
const progressionStorageError = document.querySelector("#progression-storage-error");
const progressionDialog = document.querySelector("#progression-confirmation-dialog");
const progressionDialogForm = document.querySelector("#progression-confirmation-form");
const progressionDialogFields = document.querySelector("#progression-confirmation-fields");
const progressionDialogError = document.querySelector("#progression-dialog-error");
const prerequisiteReviewDialog = document.querySelector("#prerequisite-review-dialog");
const prerequisiteReviewForm = document.querySelector("#prerequisite-review-form");
const prerequisiteReviewFields = document.querySelector("#prerequisite-review-fields");
let trainingPlan = null;
let progressionChains = {};
let chainProgressState = {};
let updatedExerciseNames = {};
let progressTrackingTemplate = null;
let progressTrackingState = null;
let prerequisiteSkillCatalog = new Map();
let awaitingPrerequisiteReview = false;
let skillsLibrary = null;
let progressionSeed = null;
let progressionState = null;
let progressionStateAvailable = true;
let progressionStateLoadedFromStorage = false;
let selectedCalisthenicsSession = "home_a";
let selectedRunOption = "threshold";
let runningDistanceDraft = "";
let expandedWorkoutId = null;
const exerciseDrafts = new Map();
const exerciseDoneDrafts = new Map();
const exerciseSkippedDrafts = new Map();
const exerciseLoadDrafts = new Map();

function revealApp() {
  const isFirstOpen = document.documentElement.dataset.firstOpen === "true";
  const delay = isFirstOpen ? Math.max(0, 550 - (performance.now() - appStartedAt)) : 0;
  window.setTimeout(() => {
    document.body.classList.add("app-ready");
    document.documentElement.dataset.firstOpen = "false";
  }, delay);
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidPlanExercise(exercise) {
  if (!exercise || typeof exercise.name !== "string" || typeof exercise.prescription !== "string") return false;
  if (exercise.load !== undefined && (
    !exercise.load ||
    !Number.isFinite(exercise.load.baselineKg) ||
    exercise.load.baselineKg < 0 ||
    !Number.isFinite(exercise.load.incrementKg) ||
    exercise.load.incrementKg <= 0 ||
    (exercise.load.maxKg !== undefined &&
      (!Number.isFinite(exercise.load.maxKg) || exercise.load.maxKg < exercise.load.baselineKg)) ||
    typeof exercise.load.label !== "string" ||
    !exercise.load.label.trim()
  )) return false;
  if (exercise.source === undefined) return true;
  if (!PROGRESSION_SOURCES.includes(exercise.source)) return false;
  if (exercise.source === "plan") return typeof exercise.progression === "string" && Boolean(exercise.progression.trim());
  if (exercise.source === "skills_file") return typeof exercise.skill === "string";
  return !exercise.progression && !exercise.skill;
}

function isValidSkillsLibrary(data) {
  if (!Array.isArray(data?.skills)) return false;
  const ids = new Set();
  return data.skills.every((skill) => {
    if (
      !skill ||
      typeof skill.id !== "string" ||
      typeof skill.name !== "string" ||
      ids.has(skill.id) ||
      !Array.isArray(skill.progressions) ||
      !skill.progressions.length ||
      !skill.progressions.every((step) => typeof step === "string" && step.trim())
    ) return false;
    ids.add(skill.id);
    return true;
  });
}

function isValidProgressionSeed(data) {
  if (data?.version !== 1 || !Array.isArray(data.skills)) return false;
  const ids = new Set();
  return data.skills.every((skill) => {
    if (
      !skill ||
      typeof skill.skill_id !== "string" ||
      ids.has(skill.skill_id) ||
      !Number.isInteger(skill.current_step_index) ||
      skill.current_step_index < 0 ||
      typeof skill.confirmed !== "boolean"
    ) return false;
    ids.add(skill.skill_id);
    return true;
  });
}

function isValidProgressionState(data) {
  return data?.version === 1 &&
    data.skills &&
    typeof data.skills === "object" &&
    !Array.isArray(data.skills) &&
    Object.values(data.skills).every((skill) =>
      skill &&
      Number.isInteger(skill.currentStepIndex) &&
      skill.currentStepIndex >= 0 &&
      typeof skill.confirmed === "boolean"
    );
}

function isValidTrainingPlan(plan) {
  const sessions = plan?.sessions;
  if (!sessions || typeof sessions !== "object" || Array.isArray(sessions)) return false;
  return Object.values(sessions).every((session) => {
    if (!session || typeof session.name !== "string") return false;
    if (session.blocks && !(
      Array.isArray(session.blocks) &&
      session.blocks.every((block) =>
        block &&
        typeof block.name === "string" &&
        Array.isArray(block.exercises) &&
        block.exercises.every(isValidPlanExercise)
      )
    )) return false;
    if (session.exercises && !(
      Array.isArray(session.exercises) && session.exercises.every(isValidPlanExercise)
    )) return false;
    if (session.options && !(
      Array.isArray(session.options) &&
      session.options.every((option) =>
        option &&
        typeof option.id === "string" &&
        typeof option.name === "string" &&
        typeof option.prescription === "string"
      )
    )) return false;
    return Boolean(session.blocks || session.exercises || session.options);
  });
}

function formatUpdatedPrescription(prescription = {}) {
  if (prescription.warmup_min || prescription.work_min || prescription.time_min) {
    const parts = [];
    if (prescription.warmup_min) parts.push(`${prescription.warmup_min} min warm-up`);
    if (prescription.reps && prescription.work_min) parts.push(`${prescription.reps} × ${prescription.work_min} min`);
    if (prescription.pace_per_km) parts.push(`${prescription.pace_per_km}/km`);
    if (prescription.time_min) parts.push(`${prescription.time_min} min easy`);
    if (prescription.jog_rest_min) parts.push(`${prescription.jog_rest_min} min jog rest`);
    if (prescription.cooldown_min) parts.push(`${prescription.cooldown_min} min cooldown`);
    return parts.join(" · ");
  }
  const sets = Number(prescription.sets) || 1;
  const measure = prescription.hold_s ?? prescription.time_s ?? prescription.reps ?? prescription.distance_m;
  const unit = prescription.hold_s !== undefined || prescription.time_s !== undefined
    ? "s"
    : (prescription.distance_m !== undefined ? "m" : "reps");
  const load = Number.isFinite(prescription.load_kg) ? ` @ +${prescription.load_kg} kg` : "";
  const tempo = prescription.tempo ? ` · tempo ${prescription.tempo}` : "";
  return measure === undefined ? "As desired" : `${sets}x ${measure} ${unit}${load}${tempo}`;
}

function normalizeUpdatedTrainingPlan(data) {
  if (!data?.sessions || !data.meta) return data;
  const sessions = {};
  const runOptions = [];
  const runMuscles = {};
  updatedExerciseNames = Object.fromEntries(Object.values(data.sessions)
    .flatMap((session) => session.entries || [])
    .map((entry) => [entry.exercise, entry.name]));
  for (const [id, source] of Object.entries(data.sessions)) {
    if (id.startsWith("saturday_run_")) {
      runOptions.push({
        id: id.endsWith("easy") ? "easy" : "threshold",
        name: source.name,
        prescription: source.entries.map((entry) => formatUpdatedPrescription(entry.prescription)).join(" · "),
        rawMuscleSets: source.muscle_sets || {},
        rawEntries: source.entries || [],
      });
      for (const [muscle, sets] of Object.entries(source.muscle_sets || {})) {
        runMuscles[muscle] = (runMuscles[muscle] || 0) + sets;
      }
      continue;
    }
    if (id.startsWith("saturday_run")) continue;
    const groups = new Map();
    for (const entry of source.entries || []) {
      const group = entry.warmup ? "Warm-up" : (entry.optional ? "Optional" : "Main work");
      if (!groups.has(group)) groups.set(group, []);
      const chainId = entry.chain;
      const stepId = chainId ? (chainProgressState[chainId] || entry.current_step_id) : null;
      const step = chainId ? progressionChains[chainId]?.steps.find((item) => item.id === stepId) : null;
      const prescription = step?.prescription || entry.prescription || {};
      const loadKg = Number.isFinite(prescription.load_kg) ? prescription.load_kg : null;
      groups.get(group).push({
        name: updatedExerciseNames[step?.exercise] || entry.name,
        exerciseId: entry.exercise,
        prescription: formatUpdatedPrescription(prescription),
        note: entry.note || "",
        optional: Boolean(entry.optional),
        skip_if: entry.skip_if || "",
        rest: Number.isFinite(entry.rest_s) ? `${entry.rest_s} sec` : "",
        chainId,
        currentStepId: stepId,
        load: loadKg === null ? undefined : {
          baselineKg: loadKg,
          incrementKg: 1,
          label: "ADDED LOAD (KG)",
        },
      });
    }
    sessions[id] = {
      ...source,
      name: source.name,
      focus: source.target_muscles || [],
      blocks: [...groups.entries()].map(([name, exercises]) => ({ name, exercises })),
      rawMuscleSets: source.muscle_sets || {},
      rawEntries: source.entries || [],
    };
  }
  sessions.saturday_run = { name: "Saturday run", options: runOptions, rawMuscleSets: runMuscles };
  return { ...data, sessions };
}

function loadChainProgressState(progressions, tracking) {
  progressionChains = progressions?.chains || {};
  const defaults = progressions?.seed_current_steps || {};
  progressTrackingTemplate = tracking;
  try {
    const saved = localStorage.getItem(TRACKING_STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : null;
    progressTrackingState = parsed?.seed ? parsed : JSON.parse(JSON.stringify(tracking));
    const seededSteps = Object.fromEntries((progressTrackingState?.seed?.chain_progress || [])
      .filter((entry) => entry?.chain_id && entry?.current_step_id)
      .map((entry) => [entry.chain_id, entry.current_step_id]));
    const legacy = JSON.parse(localStorage.getItem("training-log-chain-progress-v1") || "{}");
    chainProgressState = { ...defaults, ...seededSteps, ...(legacy?.steps || {}) };
  } catch (error) {
    console.error("Could not load progression choices.", error);
    progressTrackingState = JSON.parse(JSON.stringify(tracking));
    chainProgressState = { ...defaults };
  }
}

function persistProgressTracking() {
  if (!progressTrackingState) return false;
  try {
    localStorage.setItem(TRACKING_STORAGE_KEY, JSON.stringify(progressTrackingState));
    return true;
  } catch (error) {
    console.error("Could not save the progress tracking log.", error);
    const notice = document.querySelector("#progression-storage-error");
    if (notice) {
      notice.textContent = "Progress tracking could not be saved in this browser.";
      notice.hidden = false;
    }
    return false;
  }
}

function newTrackingId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`;
}

function recordWorkoutInProgressTracking(workout) {
  if (!progressTrackingState?.seed) return;
  const seed = progressTrackingState.seed;
  seed.session_log ||= [];
  seed.set_log ||= [];
  seed.week_log ||= [];
  const date = new Date(`${workout.date}T00:00:00Z`);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - ((day + 6) % 7));
  const weekStart = date.toISOString().slice(0, 10);
  const weekId = `week-${weekStart}`;
  if (!seed.week_log.some((week) => week.id === weekId)) {
    seed.week_log.push({
      id: weekId,
      start_date: weekStart,
      week_type: seed.user_profile?.default_week_type || "three_sessions",
      cycle_week: 1,
      is_deload: false,
      saturday_option: workout.type === "running" ? (workout.runOptionId === "easy" ? "run_easy" : "run_threshold") : "none",
      mma_sessions_done: 0,
      prehab_sessions: 0,
      avg_sleep_h: null,
      notes: null,
    });
  }
  const sessionId = workout.type === "running"
    ? `saturday_run_${workout.runOptionId || "threshold"}`
    : workout.sessionId;
  const sessionLogId = newTrackingId("session");
  seed.session_log.push({
    id: sessionLogId,
    week_id: weekId,
    date: workout.date,
    session_id: sessionId,
    status: workout.skippedExerciseIndexes?.length ? "partial" : "done",
    skipped_reason: null,
    duration_min: workout.duration,
    session_rpe: null,
    before_mma_or_run: "none",
    notes: workout.notes || null,
  });
  for (const exercise of workout.exercises || []) {
    for (const set of exercise.sets || []) {
      seed.set_log.push({
        id: newTrackingId("set"),
        session_log_id: sessionLogId,
        exercise_id: exercise.exerciseId || exercise.exerciseKey,
        chain_id: exercise.chainId || null,
        step_id: exercise.currentStepId || null,
        set_index: set.setIndex,
        ...(Number.isFinite(set.reps) ? { reps: set.reps } : {}),
        ...(Number.isFinite(set.holdS) ? { hold_s: set.holdS } : {}),
        ...(Number.isFinite(exercise.loadKg) ? { added_load_kg: exercise.loadKg } : {}),
        notes: null,
      });
    }
  }
  persistProgressTracking();
}

function updateTrackedChainStep(chainId, step, status = "in_progress") {
  if (!progressTrackingState?.seed?.chain_progress || !chainId || !step) return;
  let state = progressTrackingState.seed.chain_progress.find((entry) => entry.chain_id === chainId);
  if (!state) {
    state = { chain_id: chainId, status, current_step_id: step.id, counter: { unit: step.unit || "sessions", required: 1, clean_count: 0 }, history: [] };
    progressTrackingState.seed.chain_progress.push(state);
  }
  const previousStepId = state.current_step_id;
  state.current_step_id = step.id;
  state.status = status;
  if (state.counter) state.counter.clean_count = 0;
  if (previousStepId !== step.id) {
    state.history ||= [];
    state.history.push({ date: localDateString(), event: "approved", from: previousStepId, to: step.id });
  }
  chainProgressState[chainId] = step.id;
}

function isValidExerciseLog(exercise) {
  if (
    !exercise ||
    typeof exercise.exerciseKey !== "string" ||
    typeof exercise.exerciseName !== "string" ||
    typeof exercise.prescription !== "string" ||
    !Array.isArray(exercise.sets) ||
    (exercise.progression !== undefined && typeof exercise.progression !== "string") ||
    (exercise.progressionSource !== undefined && !PROGRESSION_SOURCES.includes(exercise.progressionSource)) ||
    (exercise.progressionCurrent !== undefined && typeof exercise.progressionCurrent !== "string") ||
    (exercise.progressionStepIndex !== undefined && (!Number.isInteger(exercise.progressionStepIndex) || exercise.progressionStepIndex < 0)) ||
    (exercise.progressionConfirmed !== undefined && typeof exercise.progressionConfirmed !== "boolean") ||
    (exercise.trainingProgressionText !== undefined && typeof exercise.trainingProgressionText !== "string") ||
    (exercise.loadKg !== undefined && (!Number.isFinite(exercise.loadKg) || exercise.loadKg < 0)) ||
    (exercise.loadLabel !== undefined && typeof exercise.loadLabel !== "string") ||
    (exercise.chainId !== undefined && typeof exercise.chainId !== "string") ||
    (exercise.currentStepId !== undefined && typeof exercise.currentStepId !== "string") ||
    (exercise.goalAchieved !== undefined && typeof exercise.goalAchieved !== "boolean") ||
    (exercise.sets.length === 0 && exercise.goalAchieved !== true)
  ) return false;
  return exercise.sets.every((set) => {
    if (!set || !Number.isInteger(set.setIndex) || set.setIndex < 1) return false;
    const values = ["reps", "holdS", "distanceM"].filter((key) => set[key] !== undefined);
    if (values.length !== 1) return false;
    const value = set[values[0]];
    return Number.isFinite(value) && value >= 0 && (values[0] !== "reps" || Number.isInteger(value));
  });
}

function loadWorkouts() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === null) return [];
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Stored workout data is not a list.");
    const validWorkouts = parsed.filter((workout) => {
      if (
        !workout ||
        typeof workout.id !== "string" ||
        !typeLabels[workout.type] ||
        !/^\d{4}-\d{2}-\d{2}$/.test(workout.date) ||
        !Number.isFinite(workout.duration) ||
        workout.duration <= 0
      ) return false;
      if (workout.exercises !== undefined && (
        !Array.isArray(workout.exercises) ||
        !workout.exercises.every(isValidExerciseLog)
      )) return false;
      if (workout.type === "running") {
        if (workout.runOptionId === "padel") {
          return workout.distance === undefined || (Number.isFinite(workout.distance) && workout.distance > 0);
        }
        return Number.isFinite(workout.distance) && workout.distance > 0;
      }
      return true;
    });
    if (parsed.some((workout) => workout?.type === "mma")) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.filter((workout) => workout?.type !== "mma")));
      } catch (error) {
        console.error("Could not remove legacy MMA sessions.", error);
        if (storageError) storageError.hidden = false;
      }
    }
    return validWorkouts;
  } catch (error) {
    console.error("Could not load training sessions.", error);
    if (storageError) storageError.hidden = false;
    return [];
  }
}

let workouts = loadWorkouts();

function saveWorkouts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workouts));
    if (storageError) storageError.hidden = true;
    return true;
  } catch (error) {
    console.error("Could not save training sessions.", error);
    if (storageError) storageError.hidden = false;
    return false;
  }
}

function getSeedProgressionState() {
  return Object.fromEntries(progressionSeed.skills.map((skill) => [
    skill.skill_id,
    {
      currentStepIndex: skill.current_step_index,
      confirmed: skill.confirmed,
    },
  ]));
}

function showProgressionStorageError(error, message) {
  console.error("Could not access skill progression state.", error);
  progressionStateAvailable = false;
  if (progressionStorageError) {
    progressionStorageError.textContent = message;
    progressionStorageError.hidden = false;
  }
  if (progressionDialogError) {
    progressionDialogError.textContent = message;
    progressionDialogError.hidden = false;
  }
}

function validateProgressionIndexes(state) {
  return Object.entries(state).every(([skillId, entry]) => {
    const skill = skillsLibrary.get(skillId);
    return skill && entry.currentStepIndex < skill.progressions.length;
  });
}

function loadProgressionState() {
  const seedState = getSeedProgressionState();
  try {
    const saved = localStorage.getItem(PROGRESSION_STORAGE_KEY);
    if (saved === null) {
      progressionState = seedState;
      return;
    }

    const parsed = JSON.parse(saved);
    if (!isValidProgressionState(parsed) || !validateProgressionIndexes(parsed.skills)) {
      throw new Error("Stored skill progression state has an unsupported or invalid format.");
    }
    progressionState = { ...seedState, ...parsed.skills };
    progressionStateLoadedFromStorage = true;
  } catch (error) {
    progressionState = seedState;
    showProgressionStorageError(
      error,
      "Ezin izan dira trebetasunen mailak kargatu edo gorde. Aldaketak ez dira gordeko biltegiratzea erabilgarri egon arte."
    );
  }
}

function saveProgressionState(nextState) {
  if (!progressionStateAvailable) return false;
  try {
    localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify({
      version: 1,
      skills: nextState,
    }));
    progressionState = nextState;
    progressionStateLoadedFromStorage = true;
    if (progressionStorageError) progressionStorageError.hidden = true;
    return true;
  } catch (error) {
    showProgressionStorageError(
      error,
      "Ezin izan dira trebetasunen mailak gorde. Egiaztatu nabigatzailearen biltegiratze-ezarpenak eta saiatu berriro."
    );
    return false;
  }
}

function resolveExerciseProgression(exercise, state = progressionState) {
  const source = PROGRESSION_SOURCES.includes(exercise.source)
    ? exercise.source
    : (exercise.progression ? "plan" : (exercise.skill ? "skills_file" : "none"));
  if (source === "plan" && typeof exercise.progression === "string" && exercise.progression.trim()) {
    return {
      source: "plan",
      text: exercise.progression,
      currentStepText: "",
      nextStepText: exercise.progression,
      currentStepIndex: null,
      confirmed: true,
    };
  }

  if (source === "none" || !exercise.skill) {
    return {
      source: "none",
      text: "",
      currentStepText: "",
      nextStepText: "",
      currentStepIndex: null,
      confirmed: true,
    };
  }

  const skill = skillsLibrary?.get(exercise.skill);
  const skillState = state?.[exercise.skill];
  if (!skill || !skillState) {
    return {
      source: "skills_file",
      text: "",
      currentStepText: "",
      nextStepText: "",
      currentStepIndex: null,
      confirmed: false,
    };
  }

  const currentStep = skill.progressions[skillState.currentStepIndex];
  const nextStep = skill.progressions[skillState.currentStepIndex + 1];
  return {
    source: nextStep?.source || currentStep?.source || "skills_file",
    text: nextStep?.text || "",
    currentStepText: currentStep?.text || "",
    nextStepText: nextStep?.text || "",
    currentStepIndex: skillState.currentStepIndex,
    confirmed: skillState.confirmed,
  };
}

function renderProgressionConfirmation() {
  const unconfirmed = progressionSeed.skills.filter((skill) => !skill.confirmed);
  if (!progressionDialog || !progressionDialogFields || progressionStateLoadedFromStorage || !unconfirmed.length) return;

  progressionDialogFields.replaceChildren(...unconfirmed.map((seed) => {
    const skill = skillsLibrary.get(seed.skill_id);
    const label = document.createElement("label");
    label.className = "field progression-confirmation-field";
    const caption = document.createElement("span");
    caption.className = "field-label";
    caption.textContent = skill.name;
    const select = document.createElement("select");
    select.dataset.skillId = seed.skill_id;
    select.setAttribute("aria-label", `${skill.name} hasierako maila`);
    skill.progressions.forEach((step, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${index + 1}. ${step.text}`;
      option.selected = index === seed.current_step_index;
      select.append(option);
    });
    label.append(caption, select);
    return label;
  }));
  progressionDialogError.hidden = true;
  if (typeof progressionDialog.showModal === "function") progressionDialog.showModal();
  else progressionDialog.setAttribute("open", "");
}

function closeProgressionConfirmation() {
  if (!progressionDialog) return;
  if (typeof progressionDialog.close === "function") progressionDialog.close();
  else progressionDialog.removeAttribute("open");
}

async function loadProgressionAssets() {
  const [skillsResponse, seedResponse] = await Promise.all([
    fetch("./calisthenics_skills.json"),
    fetch("./skill-progression-seed.json"),
  ]);
  if (!skillsResponse.ok) throw new Error(`Could not load skill progressions (${skillsResponse.status}).`);
  if (!seedResponse.ok) throw new Error(`Could not load skill progression seed (${seedResponse.status}).`);

  const [skillsData, seedData] = await Promise.all([
    skillsResponse.json(),
    seedResponse.json(),
  ]);
  if (!isValidSkillsLibrary(skillsData)) throw new Error("Skill progression data has an invalid shape.");
  if (!isValidProgressionSeed(seedData)) throw new Error("Skill progression seed has an invalid shape.");

  const skillMap = new Map(skillsData.skills.map((skill) => [skill.id, {
    ...skill,
    progressions: skill.progressions.map((text) => ({ source: "skills_file", text })),
  }]));
  const seedIndexesValid = seedData.skills.every((seed) =>
    skillMap.has(seed.skill_id) &&
    seed.current_step_index < skillMap.get(seed.skill_id).progressions.length
  );
  const planSkillIds = trainingPlan
    ? Object.values(trainingPlan.sessions)
      .flatMap(getSessionExerciseEntries)
      .map(({ exercise }) => exercise.skill)
      .filter(Boolean)
    : [];
  if (!seedIndexesValid || planSkillIds.some((skillId) => !skillMap.has(skillId))) {
    throw new Error("Skill progression data does not match the training plan or seed.");
  }

  skillsLibrary = skillMap;
  progressionSeed = seedData;
  loadProgressionState();
  renderProgressionConfirmation();
}

function selectedType() {
  return form.elements.type.value;
}

function createField(labelText, input, optional = false) {
  const field = document.createElement("label");
  field.className = "field";
  const label = document.createElement("span");
  label.className = "field-label";
  label.textContent = labelText;
  if (optional) {
    const hint = document.createElement("span");
    hint.className = "field-hint";
    hint.textContent = " (AUKERAKOA)";
    label.append(hint);
  }
  field.append(label, input);
  return field;
}

function showPlanLoadError() {
  if (detailContainer.querySelector(".plan-load-error")) return;
  const notice = document.createElement("div");
  notice.className = "notice notice-error plan-load-error";
  notice.setAttribute("role", "alert");
  notice.textContent = "Ezin izan da entrenamendu-plana kargatu. Saiatu berriro Interneteko konexioa egiaztatu ondoren.";
  detailContainer.append(notice);
}

function getSessionBlocks(session) {
  if (Array.isArray(session.blocks)) return session.blocks;
  if (Array.isArray(session.exercises)) return [{ name: "Mobility", exercises: session.exercises }];
  return [];
}

function getSessionExerciseEntries(session) {
  return getSessionBlocks(session).flatMap((block) =>
    (block.exercises || []).map((exercise) => ({ block, exercise }))
  );
}

function getExerciseVariants(exercise) {
  const prescriptions = String(exercise.prescription || "").split(/\s+or\s+/i);
  if (prescriptions.length === 1) return [{ label: "", prescription: prescriptions[0] }];

  const names = exercise.name.split(/\s+or\s+/i);
  return prescriptions.map((prescription, index) => {
    const firstWords = prescription.match(/^[a-z][a-z -]*/i);
    return {
      label: names.length === prescriptions.length
        ? names[index].trim()
        : (firstWords?.[0].trim() || `Option ${index + 1}`),
      prescription: prescription.trim(),
    };
  });
}

function getSetTargets(prescription) {
  const matches = [...prescription.matchAll(
    /(\d+(?:-\d+)?)\s*x\s*(\d+(?:-\d+)?)(?:\s*(min(?:utes?)?|sec(?:onds?)?|s|m))?(?!\d)(?!\s*kg\b)/gi
  )];
  if (matches.length) {
    return matches.flatMap((match) => {
      const setCountRange = match[1].split("-");
      const setCount = Number.parseInt(setCountRange[setCountRange.length - 1], 10);
      const unit = (match[3] || "").toLowerCase();
      const normalizedUnit = unit.startsWith("min")
        ? "min"
        : (unit === "s" || unit.startsWith("sec") ? "s" : unit);
      const metric = normalizedUnit === "min" || normalizedUnit === "s"
        ? "holdS"
        : (normalizedUnit === "m" ? "distanceM" : "reps");
      return Array.from({ length: setCount }, () => ({
        metric,
        target: match[2],
        unit: normalizedUnit || "reps",
        scale: normalizedUnit === "min" ? 60 : 1,
      }));
    });
  }

  const repsMatch = /(\d+(?:-\d+)?)\s*reps?\b/i.exec(prescription);
  if (repsMatch) {
    return [{ metric: "reps", target: repsMatch[1], unit: "reps", scale: 1 }];
  }
  const timeMatch = /(\d+(?:-\d+)?)\s*(min(?:utes?)?|sec(?:onds?)?|s)\b/i.exec(prescription);
  if (timeMatch) {
    const unit = timeMatch[2].toLowerCase().startsWith("min") ? "min" : "s";
    return [{ metric: "holdS", target: timeMatch[1], unit, scale: unit === "min" ? 60 : 1 }];
  }
  const distanceMatch = /(\d+(?:-\d+)?)\s*m\b/i.exec(prescription);
  if (distanceMatch) {
    return [{ metric: "distanceM", target: distanceMatch[1], unit: "m", scale: 1 }];
  }
  return [{ metric: "reps", target: "", unit: "reps", scale: 1 }];
}

function getTargetValue(target) {
  if (!target.target) return null;
  const value = Number(target.target.split("-").pop());
  return Number.isFinite(value) ? value * target.scale : null;
}

function getRestDurationSeconds(rest) {
  const match = /(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*(min(?:ute)?s?|m|sec(?:ond)?s?|s)\b/i.exec(rest || "");
  if (!match) return DEFAULT_REST_SECONDS;

  const first = Number(match[1]);
  const second = match[2] ? Number(match[2]) : first;
  const duration = (first + second) / 2;
  return Math.round(duration * (/^(?:m|min)/i.test(match[3]) ? 60 : 1));
}

function isUnilateralExercise(card, inputs) {
  const name = card.querySelector(".exercise-card-heading h4")?.textContent || "";
  const prescriptions = inputs.map((input) => input.dataset.prescription || "").join(" ");
  return /\b(?:per\s+(?:leg|side|arm)|single[- ]leg|one[- ]arm|archer|pistol(?:\s+squat)?|split\s+squat)\b/i
    .test(`${name} ${prescriptions}`);
}

function getExerciseEstimatedSeconds(card) {
  const inputs = Array.from(card.querySelectorAll(".exercise-set-input"));
  const workMultiplier = isUnilateralExercise(card, inputs) ? 2 : 1;
  const workSeconds = inputs.reduce((total, input) => {
    const target = Number(String(input.dataset.target || "").split("-").pop());
    const value = input.value === "" ? target : Number(input.value);
    if (!Number.isFinite(value)) return total;
    if (input.dataset.metric === "holdS") return total + value * workMultiplier;
    if (input.dataset.metric === "reps") return total + value * SECONDS_PER_REP * workMultiplier;
    return total;
  }, 0);
  const parsedRestSeconds = Number(card.dataset.restSeconds);
  const restSeconds = Number.isFinite(parsedRestSeconds) ? parsedRestSeconds : DEFAULT_REST_SECONDS;
  return workSeconds + restSeconds * inputs.length;
}

function updateRemainingTimeEstimate() {
  const display = detailContainer.querySelector("[data-remaining-time]");
  if (!display) return;
  const seconds = Array.from(detailContainer.querySelectorAll(".exercise-card"))
    .filter((card) => card.dataset.done !== "true" && card.dataset.skipped !== "true")
    .reduce((total, card) => total + getExerciseEstimatedSeconds(card), 0);
  display.textContent = `GELDITZEN DEN DENBORA · ~${Math.ceil(seconds / 60)} min`;
}

function isExerciseGoalMet(exercise) {
  if (exercise.goalAchieved) return true;
  const targets = getSetTargets(exercise.prescription);
  return targets.length > 0 && targets.every((target, index) => {
    const targetValue = getTargetValue(target);
    const set = exercise.sets.find((entry) => entry.setIndex === index + 1);
    return targetValue !== null && set && Number.isFinite(set[target.metric]) &&
      set[target.metric] >= targetValue;
  });
}

function progressionIdentity(exercise) {
  if (exercise.skillId || exercise.skill) return `skill:${exercise.skillId || exercise.skill}`;
  const name = exercise.exerciseName || exercise.name || "";
  return `name:${name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`;
}

function getRecentExerciseLogs(exercise, source) {
  const identity = progressionIdentity(exercise);
  return workouts
    .flatMap((workout) => (workout.exercises || [])
      .filter((loggedExercise) =>
        progressionIdentity(loggedExercise) === identity &&
        (loggedExercise.progressionSource || (loggedExercise.progression ? "plan" : "none")) === source &&
        (source !== "skills_file" || loggedExercise.progressionConfirmed !== false)
      )
      .map((loggedExercise) => ({ workout, exercise: loggedExercise })))
    .sort((a, b) => b.workout.date.localeCompare(a.workout.date) || b.workout.id.localeCompare(a.workout.id));
}

function getLastExerciseLog(exercise) {
  const identity = progressionIdentity(exercise);
  return workouts
    .flatMap((workout) => (workout.exercises || [])
      .filter((loggedExercise) => progressionIdentity(loggedExercise) === identity)
      .map((loggedExercise) => ({ workout, exercise: loggedExercise })))
    .sort((a, b) => b.workout.date.localeCompare(a.workout.date) || b.workout.id.localeCompare(a.workout.id))[0] || null;
}

function getExerciseLoadTarget(exercise) {
  if (!exercise.load) return null;
  const last = getLastExerciseLog(exercise);
  if (exercise.chainId) {
    return {
      loadKg: exercise.load.baselineKg,
      previous: last,
      increased: false,
    };
  }
  let loadKg = Number.isFinite(last?.exercise.loadKg)
    ? last.exercise.loadKg
    : exercise.load.baselineKg;
  if (
    Number.isFinite(last?.exercise.loadKg) &&
    isExerciseGoalMet(last.exercise) &&
    (exercise.load.maxKg === undefined || loadKg < exercise.load.maxKg)
  ) {
    loadKg += exercise.load.incrementKg;
    if (exercise.load.maxKg !== undefined) loadKg = Math.min(loadKg, exercise.load.maxKg);
  }
  return {
    loadKg,
    previous: last,
    increased: Number.isFinite(last?.exercise.loadKg) && loadKg > last.exercise.loadKg,
  };
}

function formatExercisePrescription(exercise, loadKg) {
  if (!exercise.load || !Number.isFinite(loadKg)) return exercise.prescription;
  if (exercise.load.label.startsWith("DUMBBELL")) {
    return exercise.prescription.replace(
      /(\d+\s*x\s*)\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\s*kg/i,
      `$1${loadKg} kg`
    );
  }
  return exercise.prescription.replace(
    /@\s*\+?\d+(?:\.\d+)?(?:\s*-\s*\+?\d+(?:\.\d+)?)?\s*kg/i,
    `@ +${loadKg} kg`
  );
}

function formatPreviousExerciseResult(exercise, last) {
  if (!last) return "";
  const logged = last.exercise;
  const targets = getSetTargets(logged.prescription);
  const sets = logged.sets.map((set) => {
    const target = targets[set.setIndex - 1];
    const targetText = target?.target ? ` / HELBURUA ${target.target} ${target.unit}` : "";
    return `${set.setIndex}. MULTZOA ${formatLoggedSet(set)}${targetText}`;
  });
  if (!sets.length && logged.goalAchieved) sets.push("HELBURUA BETETA");
  if (Number.isFinite(logged.loadKg)) {
    const loadLabel = (logged.loadLabel || "PISUA").replace(/\s*\(KG\)$/i, "");
    sets.push(`${loadLabel} ${logged.loadKg} KG`);
  }
  if (!sets.length) return "";
  return `AZKEN SAIOA · ${sets.join(" · ")}`;
}

function getExerciseTrainingProgression(exercise, progression = resolveExerciseProgression(exercise)) {
  if (progression.source === "none") {
    return { stepIndex: null, activeText: "", inputPrescription: exercise.prescription };
  }
  if (exercise.load) {
    return { stepIndex: 0, activeText: "", inputPrescription: exercise.prescription };
  }

  const recent = getRecentExerciseLogs(exercise, progression.source);
  const baseStepIndex = progression.source === "skills_file"
    ? (progression.currentStepIndex ?? 0)
    : 0;
  const lastStepIndex = recent[0]?.exercise.progressionStepIndex;
  let stepIndex = Number.isInteger(lastStepIndex) ? Math.max(baseStepIndex, lastStepIndex) : baseStepIndex;
  const previousTwo = recent.slice(0, 2);
  if (
    (progression.source !== "skills_file" || progression.confirmed) &&
    previousTwo.length === 2 &&
    previousTwo.every(({ exercise: logged }) =>
      isExerciseGoalMet(logged) &&
      (logged.progressionStepIndex ?? baseStepIndex) === stepIndex
    )
  ) {
    if (progression.source === "skills_file") {
      const skill = skillsLibrary?.get(exercise.skill);
      if (skill && stepIndex + 1 < skill.progressions.length) stepIndex += 1;
    } else if (stepIndex === 0 && progression.text) {
      stepIndex = 1;
    }
  }

  let activeText = "";
  let inputPrescription = exercise.prescription;
  if (progression.source === "skills_file" && stepIndex > baseStepIndex) {
    const skill = skillsLibrary?.get(exercise.skill);
    activeText = skill?.progressions[stepIndex]?.text || "";
    if (activeText) inputPrescription = activeText;
  } else if (progression.source === "plan" && stepIndex > 0) {
    activeText = progression.text;
  }
  return { stepIndex, activeText, inputPrescription };
}

function findPlanExerciseForLog(workout, exercise) {
  const session = trainingPlan?.sessions?.[workout.sessionId];
  if (!session) return null;
  const entries = getSessionExerciseEntries(session);
  const index = entries.findIndex((entry, entryIndex) =>
    exerciseKey(entry.exercise.name, entryIndex) === exercise.exerciseKey
  );
  return index < 0 ? null : entries[index].exercise;
}

function getExerciseProgression(workout, exercise) {
  if (exercise.progressionSource) {
    return {
      source: exercise.progressionSource,
      text: exercise.progression || "",
      currentStepText: exercise.progressionCurrent || "",
      nextStepText: exercise.progression || "",
      currentStepIndex: exercise.progressionStepIndex ?? null,
      confirmed: exercise.progressionConfirmed ?? exercise.progressionSource !== "skills_file",
    };
  }
  if (exercise.progression) {
    return {
      source: "plan",
      text: exercise.progression,
      currentStepText: "",
      nextStepText: exercise.progression,
      currentStepIndex: null,
      confirmed: true,
    };
  }
  const planExercise = findPlanExerciseForLog(workout, exercise);
  return planExercise
    ? resolveExerciseProgression(planExercise)
    : { source: "none", text: "", currentStepText: "", nextStepText: "", currentStepIndex: null, confirmed: true };
}

function formatProgressionDetails(progression) {
  if (progression.source === "plan" && progression.text) {
    return `AURRERAPENA · ${progression.text}`;
  }
  if (progression.source !== "skills_file") return "";

  const steps = [];
  if (progression.currentStepText) steps.push(`UNEKO MAILA · ${progression.currentStepText}`);
  if (progression.nextStepText) steps.push(`HURRENGOA · ${progression.nextStepText}`);
  if (!steps.length) return "";
  const label = progression.confirmed
    ? "PROGRESIO IRADOKITUA"
    : "PROGRESIO IRADOKITUA · ABIAPUNTUA BAIEZTATU GABE";
  return `${label} · ${steps.join(" → ")}`;
}

function exerciseKey(name, index) {
  const slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug}-${index + 1}`;
}

function renderExerciseSetInputs(container, sessionId, exercise, index, variantSelect, prescriptionOverride) {
  const variants = getExerciseVariants(exercise);
  const variantIndex = variantSelect ? Number(variantSelect.value) : 0;
  const variant = variants[variantIndex];
  const targets = getSetTargets(prescriptionOverride || variant.prescription);
  const grid = document.createElement("div");
  grid.className = "exercise-set-grid";

  targets.forEach((target, setIndex) => {
    const metric = target.metric;
    const scale = 1;
    const field = document.createElement("label");
    field.className = "exercise-set-field";
    const caption = document.createElement("span");
    caption.className = "exercise-set-caption";
    const displayedTarget = target.target && target.metric === "holdS"
      ? `${target.target.split("-").map((value) => Number(value) * target.scale).join("-")} s`
      : `${target.target} ${target.unit}`;
    const targetText = target.target ? ` · HELBURUA ${displayedTarget}` : "";
    caption.textContent = `${setIndex + 1}. MULTZOA${targetText}`;

    const draftKey = `${sessionId}:${index}:${variantIndex}:${setIndex}`;
    const draftValue = exerciseDrafts.get(draftKey);
    const pickerGoal = getTargetValue(target);
    const useNumberPicker = window.matchMedia("(max-width: 760px)").matches &&
      ["reps", "holdS"].includes(metric);
    const input = useNumberPicker
      ? document.createElement("select")
      : document.createElement("input");
    input.className = "exercise-set-input";
    const targetDescription = target.target ? `, helburua ${target.target} ${target.unit}` : "";
    input.setAttribute("aria-label", `${exercise.name}, ${setIndex + 1}. multzoa${targetDescription}`);
    if (useNumberPicker) {
      input.classList.add("exercise-number-picker");
      const maximum = Math.min(
        9999,
        Math.max(pickerGoal === null ? 100 : Math.floor(pickerGoal * 1.5), Number(draftValue) || 0)
      );
      for (let value = 0; value <= maximum; value += 1) {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = String(value);
        input.append(option);
      }
      input.value = draftValue ?? String(pickerGoal ?? 0);
      input.dataset.exerciseTouched = String(draftValue !== undefined);
      input.addEventListener("focus", () => {
        input.dataset.exerciseTouched = "true";
        exerciseDrafts.set(draftKey, input.value);
      });
    } else {
      input.type = "number";
      input.min = "0";
      input.max = "9999";
      input.step = "1";
      input.inputMode = "numeric";
      input.placeholder = metric === "holdS" ? "s" : (metric === "distanceM" ? "m" : "errep.");
      input.value = draftValue || "";
    }
    input.dataset.exerciseDraftKey = draftKey;
    input.dataset.exerciseIndex = String(index);
    input.dataset.variantIndex = String(variantIndex);
    input.dataset.setIndex = String(setIndex + 1);
    input.dataset.metric = metric;
    input.dataset.scale = String(scale);
    input.dataset.target = String(target.metric === "holdS"
      ? getTargetValue(target) ?? target.target
      : target.target);
    input.dataset.prescription = prescriptionOverride || variant.prescription;
    field.append(caption, input);
    grid.append(field);
  });

  container.replaceChildren(grid);
}

function orderExerciseCards(section) {
  const cards = Array.from(section.children)
    .filter((child) => child.classList.contains("exercise-card"))
    .sort((left, right) => Number(left.dataset.exerciseIndex) - Number(right.dataset.exerciseIndex));
  cards.forEach((card) => section.append(card));
}

function updateExerciseCardPosition(card, originalSection, completedSection, skippedSection, done, skipped) {
  const destination = done ? completedSection : (skipped ? skippedSection : originalSection);
  destination.append(card);
  card.dataset.done = String(done);
  card.dataset.skipped = String(skipped);
  for (const control of card.querySelectorAll("input, select")) control.disabled = skipped;
  orderExerciseCards(destination);
  completedSection.hidden = !completedSection.querySelector(".exercise-card");
  skippedSection.hidden = !skippedSection.querySelector(".exercise-card");
  updateRemainingTimeEstimate();
}

function createExerciseCard(entry, sessionId, index, originalSection, completedSection, skippedSection) {
  const { block, exercise } = entry;
  const progression = resolveExerciseProgression(exercise);
  const trainingProgression = getExerciseTrainingProgression(exercise, progression);
  const loadTarget = getExerciseLoadTarget(exercise);
  const targetPrescription = loadTarget
    ? formatExercisePrescription(exercise, loadTarget.loadKg)
    : exercise.prescription;
  const previousResult = formatPreviousExerciseResult(exercise, getLastExerciseLog(exercise));
  const card = document.createElement("article");
  card.className = "exercise-card";
  card.dataset.exerciseIndex = String(index);
  card.dataset.restSeconds = String(getRestDurationSeconds(exercise.rest));
  const heading = document.createElement("div");
  heading.className = "exercise-card-heading";
  const name = document.createElement("h4");
  name.textContent = exercise.name;
  heading.append(name);
  if (exercise.optional || block.name.toLowerCase() === "optional") {
    const optional = document.createElement("span");
    optional.className = "exercise-optional";
    optional.textContent = "AUKERAKOA";
    heading.append(optional);
  }

  const prescription = document.createElement("p");
  prescription.className = "exercise-prescription";
  const isNewTarget = Boolean(
    (trainingProgression.activeText && progression.source === "skills_file") ||
    loadTarget?.increased
  );
  prescription.textContent = `${isNewTarget ? "HELBURU BERRIA" : "HELBURUA"} · ${
    trainingProgression.activeText && progression.source === "skills_file"
      ? trainingProgression.activeText
      : (targetPrescription || "Ez dago zenbakizko helbururik")
  }`;
  card.append(heading, prescription);
  if (previousResult) {
    const previous = document.createElement("p");
    previous.className = "exercise-note exercise-previous-result";
    previous.textContent = previousResult;
    card.append(previous);
  }
  if (trainingProgression.activeText && progression.source !== "skills_file") {
    const activeProgression = document.createElement("p");
    activeProgression.className = "exercise-note exercise-progression-note is-active";
    activeProgression.textContent = `HELBURU BERRIA · ${trainingProgression.activeText}`;
    card.append(activeProgression);
  }

  if (exercise.load && loadTarget) {
    const loadInput = document.createElement("input");
    loadInput.type = "number";
    loadInput.min = "0";
    loadInput.max = "9999";
    loadInput.step = "0.5";
    loadInput.inputMode = "decimal";
    loadInput.required = true;
    loadInput.value = exerciseLoadDrafts.get(`${sessionId}:${index}`) ?? String(loadTarget.loadKg);
    loadInput.dataset.exerciseLoad = "";
    loadInput.dataset.exerciseIndex = String(index);
    loadInput.setAttribute("aria-label", `${exercise.name} ${exercise.load.label}`);
    loadInput.addEventListener("input", () => {
      if (loadInput.value === "") return;
      const currentLoadKg = Number(loadInput.value);
      if (!Number.isFinite(currentLoadKg) || currentLoadKg < 0) return;
      const targetLabel = loadTarget.increased || currentLoadKg !== loadTarget.loadKg
        ? "HELBURU BERRIA"
        : "HELBURUA";
      prescription.textContent = `${targetLabel} · ${formatExercisePrescription(exercise, currentLoadKg)}`;
    });
    card.append(createField(exercise.load.label, loadInput));
  }

  for (const [label, value] of [
    ["OHARRA", exercise.note],
    ["EZ EGIN BALDIN", exercise.skip_if],
  ]) {
    if (!value) continue;
    const note = document.createElement("p");
    note.className = "exercise-note";
    note.textContent = `${label} · ${value}`;
    card.append(note);
  }

  const variants = getExerciseVariants(exercise);
  let variantSelect = null;
  if (variants.length > 1) {
    variantSelect = document.createElement("select");
    variantSelect.className = "exercise-variant-select";
    variantSelect.setAttribute("aria-label", `${exercise.name} variation`);
    variants.forEach((variant, variantIndex) => {
      const option = document.createElement("option");
      option.value = String(variantIndex);
      option.textContent = variant.label;
      variantSelect.append(option);
    });
    const variantField = createField("ALDAERA", variantSelect);
    card.append(variantField);
  }

  const setContainer = document.createElement("div");
  setContainer.className = "exercise-set-inputs";
  const prescriptionOverride = trainingProgression.inputPrescription !== exercise.prescription
    ? trainingProgression.inputPrescription
    : (targetPrescription !== exercise.prescription ? targetPrescription : "");
  const renderSetInputs = () => {
    renderExerciseSetInputs(setContainer, sessionId, exercise, index, variantSelect, prescriptionOverride);
    for (const input of setContainer.querySelectorAll(".exercise-set-input")) {
      input.dataset.progressionStepIndex = trainingProgression.stepIndex === null
        ? ""
        : String(trainingProgression.stepIndex);
      input.dataset.progressionText = trainingProgression.activeText;
    }
  };
  renderSetInputs();
  const doneToggle = document.createElement("button");
  doneToggle.className = "exercise-done-toggle";
  doneToggle.type = "button";
  const checkmark = document.createElement("span");
  checkmark.setAttribute("aria-hidden", "true");
  checkmark.textContent = "✓";
  const doneLabel = document.createElement("span");
  doneToggle.append(checkmark, doneLabel);
  const doneKey = `${sessionId}:${index}`;
  const skipToggle = document.createElement("button");
  skipToggle.className = "exercise-skip-toggle";
  skipToggle.type = "button";
  const skippedLabel = document.createElement("span");
  skipToggle.append(skippedLabel);
  const updateExerciseStatus = () => {
    const skipped = exerciseSkippedDrafts.get(doneKey) === true;
    const done = !skipped && exerciseDoneDrafts.get(doneKey) === true;
    card.dataset.done = String(done);
    card.dataset.skipped = String(skipped);
    doneToggle.setAttribute("aria-pressed", String(done));
    doneToggle.classList.toggle("is-done", done);
    doneToggle.setAttribute(
      "aria-label",
      `${exercise.name}: ${done ? "desmarkatu eginda" : "markatu eginda"}`
    );
    doneLabel.textContent = done ? "EGINDA" : "EGIN DUT";
    skipToggle.setAttribute("aria-pressed", String(skipped));
    skipToggle.classList.toggle("is-skipped", skipped);
    skipToggle.setAttribute("aria-label", `${exercise.name}: ${skipped ? "utzi baztertzea" : "baztertu ariketa"}`);
    skippedLabel.textContent = skipped ? "BAZTERTUTA · DESEGIN" : "BAZTERTU";
    if (card.parentElement) {
      updateExerciseCardPosition(card, originalSection, completedSection, skippedSection, done, skipped);
    }
  };
  updateExerciseStatus();
  doneToggle.addEventListener("click", () => {
    exerciseSkippedDrafts.delete(doneKey);
    if (exerciseDoneDrafts.get(doneKey) === true) {
      exerciseDoneDrafts.delete(doneKey);
    } else {
      exerciseDoneDrafts.set(doneKey, true);
    }
    updateExerciseStatus();
  });
  skipToggle.addEventListener("click", () => {
    exerciseDoneDrafts.delete(doneKey);
    if (exerciseSkippedDrafts.get(doneKey) === true) exerciseSkippedDrafts.delete(doneKey);
    else exerciseSkippedDrafts.set(doneKey, true);
    updateExerciseStatus();
  });
  if (variantSelect) {
    variantSelect.addEventListener("change", () => {
      renderSetInputs();
      updateRemainingTimeEstimate();
    });
  }
  const actionRow = document.createElement("div");
  actionRow.className = "exercise-actions";
  actionRow.append(doneToggle, skipToggle);
  card.append(setContainer, actionRow);
  return card;
}

function renderCalisthenicsSession(sessionId) {
  const session = trainingPlan.sessions[sessionId];
  if (!session) return;

  const overview = document.createElement("div");
  overview.className = "session-overview";
  const title = document.createElement("strong");
  title.textContent = `${session.location || "Training"} · ${session.duration_min || "—"} min`;
  overview.append(title);
  if (session.focus?.length) {
    const focus = document.createElement("p");
    focus.textContent = session.focus.join(" · ");
    overview.append(focus);
  }
  if (session.role) {
    const role = document.createElement("p");
    role.textContent = session.role;
    overview.append(role);
  }
  const remainingTime = document.createElement("p");
  remainingTime.className = "session-time-remaining";
  remainingTime.dataset.remainingTime = "";
  remainingTime.setAttribute("aria-live", "polite");
  overview.append(remainingTime);
  detailContainer.append(overview);

  const completedSection = document.createElement("section");
  completedSection.className = "exercise-block exercise-completed-block";
  completedSection.hidden = true;
  const completedHeading = document.createElement("h3");
  completedHeading.textContent = "EGINDAKOAK";
  completedSection.append(completedHeading);

  const skippedSection = document.createElement("section");
  skippedSection.className = "exercise-block exercise-skipped-block";
  skippedSection.hidden = true;
  const skippedHeading = document.createElement("h3");
  skippedHeading.textContent = "SALTATUTAKOAK";
  skippedSection.append(skippedHeading);

  let exerciseIndex = 0;
  for (const block of getSessionBlocks(session)) {
    const section = document.createElement("section");
    section.className = "exercise-block";
    const heading = document.createElement("h3");
    heading.textContent = block.name;
    section.append(heading);
    const entries = (block.exercises || []).map((exercise) => ({ block, exercise }));
    for (const entry of entries) {
      const card = createExerciseCard(entry, sessionId, exerciseIndex, section, completedSection, skippedSection);
      section.append(card);
      if (card.dataset.done === "true" || card.dataset.skipped === "true") {
        updateExerciseCardPosition(card, section, completedSection, skippedSection, card.dataset.done === "true", card.dataset.skipped === "true");
      }
      exerciseIndex += 1;
    }
    detailContainer.append(section);
  }
  detailContainer.append(completedSection);
  detailContainer.append(skippedSection);
  updateRemainingTimeEstimate();
  if (session.rules?.length) {
    const rules = document.createElement("p");
    rules.className = "session-rules";
    rules.textContent = session.rules.join(" · ");
    detailContainer.append(rules);
  }
  if (session.optional_addon) {
    const addon = document.createElement("p");
    addon.className = "session-rules";
    addon.textContent = `OPTIONAL · ${session.optional_addon}`;
    detailContainer.append(addon);
  }
}

function updateRunningOptionDisplay() {
  const runSession = trainingPlan?.sessions?.saturday_run;
  const option = runSession?.options.find((entry) => entry.id === selectedRunOption);
  const target = detailContainer.querySelector(".run-target");
  const distanceField = detailContainer.querySelector("[data-running-distance-field]");
  const distanceInput = distanceField?.querySelector("input");
  if (!option || !target || !distanceField || !distanceInput) return;
  target.textContent = `${option.name} · ${option.prescription}`;
  const isPadel = option.id === "padel";
  distanceField.hidden = isPadel;
  distanceInput.required = !isPadel;
  distanceInput.disabled = isPadel;
}

function renderTypeDetail() {
  if (!form || !detailContainer) return;
  detailContainer.replaceChildren();
  const type = selectedType();
  if (!trainingPlan) {
    showPlanLoadError();
    return;
  }

  if (type === "calisthenics") {
    const sessions = Object.entries(trainingPlan.sessions)
      .filter(([id, session]) => id !== "saturday_run" && (session.blocks || session.exercises));
    const select = document.createElement("select");
    select.id = "calisthenics-session";
    select.name = "sessionId";
    select.required = true;
    select.className = "plan-session-select";
    select.setAttribute("aria-label", "Aukeratu entrenamendu-plana");
    for (const [id, session] of sessions) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = session.name;
      select.append(option);
    }
    const customOption = document.createElement("option");
    customOption.value = "custom";
    customOption.textContent = "Saio pertsonalizatua";
    select.append(customOption);
    if (selectedCalisthenicsSession !== "custom" && !sessions.some(([id]) => id === selectedCalisthenicsSession)) {
      selectedCalisthenicsSession = sessions[0]?.[0] || "";
    }
    select.value = selectedCalisthenicsSession;
    const planField = createField("PLAN SAIOA", select);
    planField.classList.add("plan-session-field");
    detailContainer.append(planField);
    const planHint = document.createElement("p");
    planHint.className = "plan-session-hint";
    planHint.textContent = "Aukeratu gaurko helburura ondoen egokitzen den saioa.";
    detailContainer.append(planHint);
    if (selectedCalisthenicsSession === "custom") {
      const input = document.createElement("input");
      input.name = "movements";
      input.maxLength = 100;
      input.autocomplete = "off";
      input.placeholder = "adib. dominadak, barrako flexioak";
      detailContainer.append(createField("LANDUTAKO ARIKETAK", input, true));
      return;
    }
    renderCalisthenicsSession(selectedCalisthenicsSession);
    return;
  }

  const runSession = trainingPlan.sessions.saturday_run;
  if (!runSession?.options?.length) {
    showPlanLoadError();
    return;
  }
  const select = document.createElement("select");
  select.id = "run-option";
  select.name = "runOptionId";
  select.required = true;
  for (const option of runSession.options) {
    const item = document.createElement("option");
    item.value = option.id;
    item.textContent = option.name;
    select.append(item);
  }
  if (!runSession.options.some((option) => option.id === selectedRunOption)) {
    selectedRunOption = runSession.options[0].id;
  }
  select.value = selectedRunOption;
  detailContainer.append(createField("KORRIKA MOTA", select));

  const target = document.createElement("p");
  target.className = "run-target";
  detailContainer.append(target);

  const distance = document.createElement("input");
  distance.name = "distance";
  distance.type = "number";
  distance.min = "0.01";
  distance.max = "9999";
  distance.step = "0.01";
  distance.required = true;
  distance.placeholder = "5.0";
  distance.value = runningDistanceDraft;
  const distanceField = createField("DISTANTZIA (KM)", distance);
  distanceField.dataset.runningDistanceField = "";
  detailContainer.append(distanceField);
  updateRunningOptionDisplay();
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
  const count = document.querySelector("#week-count");
  const minutesDisplay = document.querySelector("#week-minutes");
  const distanceDisplay = document.querySelector("#week-distance");
  if (!count || !minutesDisplay || !distanceDisplay) return;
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
  count.textContent = String(weekWorkouts.length);
  minutesDisplay.innerHTML = `${minutes}<span class="stat-unit">min</span>`;
  distanceDisplay.innerHTML = `${distance.toFixed(1).replace(".", ",")}<span class="stat-unit">km</span>`;
}

function isValidDashboardDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function getDashboardSkillAchievements() {
  const saved = localStorage.getItem("training-log-skill-progress-v1");
  if (saved === null) return [];
  const parsed = JSON.parse(saved);
  if (
    parsed?.version !== 1 ||
    !parsed.skills ||
    typeof parsed.skills !== "object" ||
    Array.isArray(parsed.skills) ||
    !Object.values(parsed.skills).every((progress) => progress && typeof progress.canDo === "boolean")
  ) {
    throw new Error("Stored skill progress has an unsupported or invalid format.");
  }
  return Object.entries(parsed.skills)
    .filter(([, progress]) => progress.canDo)
    .map(([skillId, progress]) => ({
      date: isValidDashboardDate(progress.achievedOn) ? progress.achievedOn : "",
      title: skillsLibrary?.get(skillId)?.name || skillId.replace(/_/g, " "),
      detail: "TREBETASUNA MENPERATUTA",
    }));
}

function makeDashboardAchievement(achievement) {
  const item = document.createElement("li");
  item.className = "achievement-item";
  const icon = document.createElement("span");
  icon.className = "achievement-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "✓";
  const content = document.createElement("span");
  content.className = "achievement-content";
  const title = document.createElement("strong");
  title.textContent = achievement.title;
  const detail = document.createElement("span");
  detail.textContent = achievement.date
    ? `${achievement.detail} · ${formatDate(achievement.date)}`
    : achievement.detail;
  content.append(title, detail);
  item.append(icon, content);
  return item;
}

function makeDashboardSkill(seed) {
  const skill = skillsLibrary?.get(seed.skill_id);
  if (!skill) return null;
  const state = progressionState?.[seed.skill_id] || {
    currentStepIndex: seed.current_step_index,
    confirmed: seed.confirmed,
  };
  const stepIndex = Math.min(state.currentStepIndex, skill.progressions.length - 1);
  const currentStep = skill.progressions[stepIndex];
  const nextStep = skill.progressions[stepIndex + 1];
  const item = document.createElement("article");
  item.className = "dashboard-skill-card";
  const heading = document.createElement("div");
  heading.className = "dashboard-skill-heading";
  const title = document.createElement("h3");
  title.textContent = skill.name;
  const step = document.createElement("span");
  step.textContent = `${stepIndex + 1}/${skill.progressions.length}`;
  heading.append(title, step);
  const progress = document.createElement("div");
  progress.className = "dashboard-skill-track";
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", `${skill.name} progresio-maila`);
  progress.setAttribute("aria-valuemin", "1");
  progress.setAttribute("aria-valuemax", String(skill.progressions.length));
  progress.setAttribute("aria-valuenow", String(stepIndex + 1));
  const fill = document.createElement("span");
  fill.style.width = `${((stepIndex + 1) / skill.progressions.length) * 100}%`;
  progress.append(fill);
  const target = document.createElement("p");
  target.className = "dashboard-skill-target";
  target.textContent = currentStep.text;
  const next = document.createElement("p");
  next.className = "dashboard-skill-next";
  if (nextStep) {
    next.textContent = `HURRENGOA · ${nextStep.text}`;
  } else {
    next.textContent = "AZKEN URRATSA";
  }
  item.append(heading, progress, target, next);
  if (!state.confirmed) {
    const suggested = document.createElement("span");
    suggested.className = "dashboard-skill-suggestion";
    suggested.textContent = "IRADOKITAKO ABIAPUNTUA · BAIEZTATU SAIOA ERREGISTRATZEAN";
    item.append(suggested);
  }
  return item;
}

function renderDashboard() {
  const achievementCount = document.querySelector("#dashboard-achievement-count");
  const achievementsList = document.querySelector("#dashboard-achievements");
  const skillList = document.querySelector("#dashboard-skill-progress");
  if (!achievementCount || !achievementsList || !skillList) return;

  const workoutAchievements = workouts.flatMap((workout) =>
    (workout.exercises || [])
      .filter(isExerciseGoalMet)
      .map((exercise) => ({
        date: workout.date,
        title: exercise.exerciseName,
        detail: `${typeLabels[workout.type]} · HELBURUA BETETA`,
      }))
  );
  let skillAchievements = [];
  const achievementError = document.querySelector("#dashboard-achievement-error");
  try {
    skillAchievements = getDashboardSkillAchievements();
    if (achievementError) achievementError.hidden = true;
  } catch (error) {
    console.error("Could not load skill achievements for the dashboard.", error);
    if (achievementError) {
      achievementError.textContent = "Ezin izan dira trebetasunen lorpenak kargatu. Zure erregistroak Trebetasunak orrian ikus ditzakezu.";
      achievementError.hidden = false;
    }
  }
  const achievements = [...workoutAchievements, ...skillAchievements]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);
  achievementCount.textContent = String(workoutAchievements.length + skillAchievements.length);
  if (achievements.length) {
    achievementsList.replaceChildren(...achievements.map(makeDashboardAchievement));
  } else {
    const empty = document.createElement("li");
    empty.className = "dashboard-empty";
    empty.textContent = "Oraindik ez dago lorpenik. Gorde saio bat zure lehen urratsa markatzeko.";
    achievementsList.replaceChildren(empty);
  }

  if (!progressionSeed || !skillsLibrary) {
    skillList.textContent = "Ezin izan dira progresio-mailak kargatu.";
    return;
  }
  const skillCards = progressionSeed.skills
    .map(makeDashboardSkill)
    .filter(Boolean);
  skillList.replaceChildren(...skillCards);
}

const muscleLabels = {
  triceps: "Triceps", anterior_delts: "Anterior delts", biceps: "Biceps", abs: "Abs",
  quads: "Quads", lats: "Lats", serratus: "Serratus", forearm_flexors: "Forearm flexors",
  hip_flexors: "Hip flexors", pecs: "Pecs", mid_back: "Mid back", grip: "Grip",
  brachialis: "Brachialis", glutes: "Glutes", calves: "Calves", teres_major: "Teres major",
  lower_traps: "Lower traps", rear_delts: "Rear delts", obliques: "Obliques",
  lower_back: "Lower back", adductors: "Adductors", hamstrings: "Hamstrings",
  abductors: "Abductors", tibialis: "Tibialis", shoulders: "Shoulders",
};

function displayProgressionPrescription(prescription = {}) {
  const sets = prescription.sets ? `${prescription.sets} × ` : "";
  const value = prescription.hold_s !== undefined
    ? `${prescription.hold_s} sec hold`
    : (prescription.reps !== undefined ? `${prescription.reps} reps` : formatUpdatedPrescription(prescription));
  const load = Number.isFinite(prescription.load_kg) ? ` at +${prescription.load_kg} kg` : "";
  return `${sets}${value}${load}`;
}

function applyApprovedStepToWorkoutPlan(chainId, step) {
  if (!trainingPlan || !step) return;
  for (const session of Object.values(trainingPlan.sessions)) {
    for (const block of session.blocks || []) {
      for (const exercise of block.exercises || []) {
        if (exercise.chainId !== chainId) continue;
        exercise.name = updatedExerciseNames[step.exercise] || exercise.name;
        exercise.currentStepId = step.id;
        exercise.prescription = formatUpdatedPrescription(step.prescription);
        const loadKg = step.prescription?.load_kg;
        exercise.load = Number.isFinite(loadKg) ? {
          baselineKg: loadKg,
          incrementKg: 1,
          label: "ADDED LOAD (KG)",
        } : undefined;
      }
    }
  }
}

function renderPostWorkoutSummary(workout) {
  const dialog = document.querySelector("#post-workout-dialog");
  const muscles = document.querySelector("#post-workout-muscles");
  const progressionList = document.querySelector("#post-workout-progressions");
  if (!dialog || !muscles || !progressionList) return;
  const session = trainingPlan?.sessions?.[workout.sessionId];
  const runOption = workout.type === "running"
    ? session?.options?.find((option) => option.id === workout.runOptionId)
    : null;
  const muscleSets = runOption?.rawMuscleSets || session?.rawMuscleSets || {};
  const rankedMuscles = Object.entries(muscleSets)
    .filter(([, value]) => Number.isFinite(value) && value > 0)
    .sort((a, b) => b[1] - a[1]);
  if (rankedMuscles.length) {
    const maximum = Math.max(...rankedMuscles.map(([, value]) => value));
    muscles.replaceChildren(...rankedMuscles.map(([key, value]) => {
      const row = document.createElement("div");
      row.className = "muscle-summary-row";
      const label = document.createElement("span");
      label.textContent = muscleLabels[key] || key.replace(/_/g, " ");
      const amount = document.createElement("small");
      amount.textContent = `${value} sets`;
      const track = document.createElement("div");
      track.className = "muscle-summary-track";
      const fill = document.createElement("span");
      fill.style.width = `${Math.max(8, value / maximum * 100)}%`;
      fill.style.opacity = String(.4 + .6 * value / maximum);
      track.append(fill);
      row.append(label, amount, track);
      return row;
    }));
  } else {
    const empty = document.createElement("p");
    empty.className = "summary-empty";
    empty.textContent = "There are no muscle set estimates for this session.";
    muscles.replaceChildren(empty);
  }

  const proposalEntries = runOption?.rawEntries || session?.rawEntries || [];
  const proposals = proposalEntries
    .map((entry, index) => {
      if (!entry.chain) return null;
      const logged = (workout.exercises || []).find((exercise) => exercise.chainId === entry.chain);
      const skipped = workout.skippedExerciseIndexes?.includes(index);
      return {
        exerciseName: entry.name,
        chainId: entry.chain,
        currentStepId: chainProgressState[entry.chain] || entry.current_step_id,
        logged,
        skipped,
      };
    })
    .filter(Boolean);
  if (!proposals.length) {
    const empty = document.createElement("p");
    empty.className = "summary-empty";
    empty.textContent = "This session has no progression chains to review.";
    progressionList.replaceChildren(empty);
  } else {
    progressionList.replaceChildren(...proposals.map((exercise) => {
      const item = document.createElement("article");
      item.className = "post-progression-card";
      const title = document.createElement("h3");
      title.textContent = exercise.exerciseName;
      const chain = progressionChains[exercise.chainId];
      const currentId = chainProgressState[exercise.chainId] || exercise.currentStepId;
      const current = chain?.steps.find((step) => step.id === currentId);
      const complete = Boolean(exercise.logged && isExerciseGoalMet(exercise.logged));
      const nextRef = current?.next;
      let nextChainId = exercise.chainId;
      let nextStepId = typeof nextRef === "string" ? nextRef : null;
      if (nextRef && typeof nextRef === "object") {
        nextChainId = nextRef.chain || exercise.chainId;
        nextStepId = nextRef.step || null;
      }
      const next = progressionChains[nextChainId]?.steps.find((step) => step.id === nextStepId);
      const advanceRule = current?.advance_when;
      const advanceGuidance = next && advanceRule?.consecutive
        ? ` · Plan guide: ${advanceRule.consecutive} consecutive ${advanceRule.unit}${advanceRule.form_clean ? ", clean form" : ""}`
        : "";
      const detail = document.createElement("p");
      detail.className = "post-progression-detail";
      detail.textContent = exercise.skipped
        ? "This exercise was skipped. No progression change is suggested."
        : (next && complete
        ? `Suggested: ${next.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(next.prescription)}${advanceGuidance}`
        : (current ? `Stay at: ${current.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(current.prescription)}${complete ? " · final step" : (exercise.logged ? " · current target not yet met" : " · no sets were logged")}` : "No progression step found."));
      const actions = document.createElement("div");
      actions.className = "post-progression-actions";
      const stay = document.createElement("button");
      stay.type = "button";
      stay.className = "progression-stay-button";
      stay.textContent = "STAY HERE";
      stay.addEventListener("click", () => {
        stay.textContent = "STAYING HERE ✓";
        stay.disabled = true;
        item.querySelector(".progression-approve-button")?.setAttribute("disabled", "");
      });
      actions.append(stay);
      if (next && complete && !exercise.skipped) {
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "progression-approve-button";
        approve.textContent = "APPROVE STEP";
        approve.addEventListener("click", () => {
          const previous = chainProgressState[nextChainId];
          const progressSnapshot = JSON.parse(JSON.stringify(progressTrackingState));
          updateTrackedChainStep(nextChainId, next);
          try {
            localStorage.setItem("training-log-chain-progress-v1", JSON.stringify({ steps: chainProgressState }));
            if (!persistProgressTracking()) throw new Error("Progress tracking storage is unavailable.");
            applyApprovedStepToWorkoutPlan(nextChainId, next);
            approve.textContent = "APPROVED ✓";
            approve.disabled = true;
            stay.disabled = true;
            detail.textContent = `Approved: ${next.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(next.prescription)}`;
          } catch (error) {
            chainProgressState[nextChainId] = previous;
            progressTrackingState = progressSnapshot;
            detail.textContent = "Could not save this step. Check browser storage and try again.";
          }
        });
        actions.append(approve);
      } else {
        stay.classList.add("is-emphasized");
      }
      item.append(title, detail, actions);
      return item;
    }));
  }
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function formatLoggedSet(set) {
  if (Number.isFinite(set.reps)) return `${set.reps} errep.`;
  if (Number.isFinite(set.holdS)) {
    return set.holdS >= 60 && set.holdS % 60 === 0
      ? `${set.holdS / 60} min`
      : `${set.holdS} s`;
  }
  if (Number.isFinite(set.distanceM)) return `${set.distanceM} m`;
  return "";
}

function createExerciseHistory(workout) {
  if (!Array.isArray(workout.exercises) || !workout.exercises.length) return null;
  const details = document.createElement("details");
  details.className = "workout-exercise-details";
  const summary = document.createElement("summary");
  const setCount = workout.exercises.reduce((total, exercise) => total + exercise.sets.length, 0);
  const achievedCount = workout.exercises.filter(isExerciseGoalMet).length;
  summary.textContent = setCount
    ? `ARIKETAK ETA EMAITZAK · ${setCount} MULTZO`
    : `ARIKETAK · ${workout.exercises.length}`;
  if (achievedCount) summary.textContent += ` · ${achievedCount} HELBURU BETE`;
  details.append(summary);

  const exerciseList = document.createElement("ul");
  exerciseList.className = "workout-exercise-list";
  for (const exercise of workout.exercises) {
    const progressionDetails = getExerciseProgression(workout, exercise);
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = `${exercise.exerciseName}${exercise.variation ? ` · ${exercise.variation}` : ""}`;
    const target = document.createElement("span");
    target.textContent = `HELBURUA · ${exercise.prescription}`;
    item.append(name, target);
    if (isExerciseGoalMet(exercise)) {
      const achieved = document.createElement("span");
      achieved.className = "exercise-goal-achieved";
      achieved.textContent = "✓ HELBURUA BETETA";
      item.append(achieved);
    }
    const progressionText = exercise.trainingProgressionText
      ? `HELBURU BERRIA · ${exercise.trainingProgressionText}`
      : formatProgressionDetails(progressionDetails);
    if (progressionText) {
      const progression = document.createElement("span");
      progression.className = "exercise-next-progression";
      progression.textContent = progressionText;
      item.append(progression);
    }
    const loggedSets = exercise.sets.map(formatLoggedSet).filter(Boolean);
    if (loggedSets.length) {
      const actual = document.createElement("span");
      actual.textContent = `EGINDA · ${loggedSets.join(" · ")}`;
      item.append(actual);
    }
    if (Number.isFinite(exercise.loadKg)) {
      const load = document.createElement("span");
      const loadLabel = (exercise.loadLabel || "PISUA").replace(/\s*\(KG\)$/i, "");
      load.textContent = `${loadLabel} · ${exercise.loadKg} KG`;
      item.append(load);
    }
    exerciseList.append(item);
  }
  details.append(exerciseList);
  details.open = workout.id === expandedWorkoutId;
  return details;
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
  if (workout.sessionName) {
    const sessionName = document.createElement("span");
    sessionName.className = "workout-detail";
    sessionName.textContent = workout.sessionName;
    meta.append(sessionName);
  } else if (workout.runOptionName) {
    const runOptionName = document.createElement("span");
    runOptionName.className = "workout-detail";
    runOptionName.textContent = workout.targetPrescription
      ? `${workout.runOptionName} · ${workout.targetPrescription}`
      : workout.runOptionName;
    meta.append(runOptionName);
  }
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
  } else if (!workout.sessionName && !workout.runOptionName && workout.detail) {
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
  const exerciseHistory = createExerciseHistory(workout);
  if (exerciseHistory) main.append(exerciseHistory);

  const remove = document.createElement("button");
  remove.className = "delete-button";
  remove.type = "button";
  remove.setAttribute("aria-label", `Ezabatu ${typeLabels[workout.type]} entrenamendua (${formatDate(workout.date)})`);
  remove.textContent = "×";
  remove.addEventListener("click", () => {
    const previousWorkouts = workouts;
    workouts = workouts.filter((entry) => entry.id !== workout.id);
    if (saveWorkouts()) {
      renderTypeDetail();
      render();
    }
    else workouts = previousWorkouts;
  });

  item.append(symbol, main, remove);
  return item;
}

function renderHistory() {
  if (!list || !emptyState) return;
  const selectedFilter = filter?.value || "all";
  const visibleWorkouts = workouts
    .filter((workout) => selectedFilter === "all" || workout.type === selectedFilter)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  list.replaceChildren(...visibleWorkouts.map(makeWorkoutItem));
  emptyState.hidden = visibleWorkouts.length > 0;
  emptyState.querySelector(".empty-action").hidden = workouts.length > 0;
  if (!visibleWorkouts.length && workouts.length > 0) {
    emptyState.querySelector("h3").textContent = "Ez dago entrenamendurik mota honetan oraindik.";
    emptyState.querySelector("p").textContent = "Aukeratu beste mota bat edo gehitu entrenamendu berri bat.";
  } else {
    emptyState.querySelector("h3").textContent = "Zure lehen saioa hemen agertuko da.";
    emptyState.querySelector("p").textContent = "Gorde entrenamendu bat, eta jarraitu zure saioak eta aurrerapena.";
  }
}

function render() {
  renderStats();
  renderHistory();
  renderDashboard();
}

function collectExerciseLogs(sessionId) {
  const session = trainingPlan.sessions[sessionId];
  const entries = getSessionExerciseEntries(session);
  const grouped = new Map();
  const getExerciseLog = (exerciseIndex, variantIndex, sourceElement) => {
    const entry = entries[exerciseIndex];
    if (!entry) throw new Error("The selected exercise is no longer in the training plan.");
    const variants = getExerciseVariants(entry.exercise);
    const variant = variants[variantIndex];
    if (!variant) throw new Error("The selected exercise variation is no longer available.");
    const key = `${exerciseIndex}:${variantIndex}`;
    if (!grouped.has(key)) {
      const progression = resolveExerciseProgression(entry.exercise);
      const trainingProgression = getExerciseTrainingProgression(entry.exercise, progression);
      const loadInput = sourceElement?.closest(".exercise-card")?.querySelector("[data-exercise-load]");
      const loadKg = loadInput ? Number(loadInput.value) : undefined;
      if (entry.exercise.load && (!Number.isFinite(loadKg) || loadKg < 0)) {
        throw new Error("Exercise loads must be valid non-negative numbers.");
      }
      const stepIndexText = sourceElement?.dataset.progressionStepIndex || "";
      const stepIndex = stepIndexText ? Number(stepIndexText) : Number.NaN;
      grouped.set(key, {
        exerciseKey: exerciseKey(entry.exercise.name, exerciseIndex),
        exerciseName: entry.exercise.name,
        exerciseId: entry.exercise.exerciseId || null,
        chainId: entry.exercise.chainId || undefined,
        currentStepId: entry.exercise.currentStepId || undefined,
        skillId: entry.exercise.skill || null,
        prescription: entry.exercise.load
          ? formatExercisePrescription(entry.exercise, loadKg)
          : (sourceElement?.dataset.prescription || variant.prescription),
        progression: progression.source === "plan" ? progression.text : progression.nextStepText,
        progressionSource: progression.source,
        progressionCurrent: progression.currentStepText,
        progressionStepIndex: Number.isInteger(stepIndex)
          ? stepIndex
          : (trainingProgression.stepIndex ?? undefined),
        progressionConfirmed: progression.confirmed,
        trainingProgressionText: sourceElement?.dataset.progressionText || undefined,
        loadKg,
        loadLabel: entry.exercise.load?.label,
        variation: variant.label || null,
        sets: [],
      });
    }
    return grouped.get(key);
  };

  for (const input of detailContainer.querySelectorAll(".exercise-set-input")) {
    if (input.closest(".exercise-card")?.dataset.skipped === "true") continue;
    if (
      input.value === "" ||
      (input.tagName === "SELECT" && input.dataset.exerciseTouched !== "true")
    ) continue;
    const exerciseIndex = Number(input.dataset.exerciseIndex);
    const variantIndex = Number(input.dataset.variantIndex);
    const metric = input.dataset.metric;
    if (!["reps", "holdS", "distanceM"].includes(metric)) {
      throw new Error("The selected exercise has an unsupported measurement.");
    }
    const enteredValue = Number(input.value);
    if (!Number.isFinite(enteredValue) || enteredValue < 0 || (metric === "reps" && !Number.isInteger(enteredValue))) {
      throw new Error("Exercise values must be valid non-negative numbers.");
    }
    const value = enteredValue * Number(input.dataset.scale);
    if (!Number.isFinite(value)) throw new Error("Exercise values must be valid non-negative numbers.");
    getExerciseLog(exerciseIndex, variantIndex, input).sets.push({
      setIndex: Number(input.dataset.setIndex),
      [metric]: value,
    });
  }

  return [...grouped.values()].map((exercise) => ({
    ...exercise,
    sets: exercise.sets.sort((a, b) => a.setIndex - b.setIndex),
  }));
}

function renderPrerequisiteReview() {
  if (!prerequisiteReviewFields || !progressTrackingState) return;
  const data = new FormData(form);
  let entries = [];
  let selectedSessionId = String(data.get("sessionId") || "");
  if (selectedType() === "running") {
    const optionId = String(data.get("runOptionId") || "");
    const option = trainingPlan?.sessions?.saturday_run?.options.find((item) => item.id === optionId);
    entries = option?.rawEntries || [];
    selectedSessionId = optionId === "easy" ? "saturday_run_easy" : "saturday_run_threshold";
  } else {
    entries = trainingPlan?.sessions?.[selectedSessionId]?.rawEntries || [];
  }
  const catalogMap = progressTrackingTemplate?.meta?.skill_catalog_map || {};
  const skillIds = [...new Set(entries.flatMap((entry) => {
    const mapped = catalogMap[entry.chain] || catalogMap[entry.exercise] || entry.chain || entry.exercise;
    const aliases = {
      l_sit_floor_ladder: "l_sit_floor",
      straddle_v_sit: "straddle_lsit",
      handstand: "freestanding_handstand",
    };
    const skillId = aliases[mapped] || mapped;
    return prerequisiteSkillCatalog.has(skillId) ? [skillId] : [];
  }))];
  const fieldset = document.createElement("section");
  fieldset.className = "prerequisite-review-list";
  if (skillIds.length) {
    for (const skillId of skillIds) {
      const skill = prerequisiteSkillCatalog.get(skillId);
      const group = document.createElement("div");
      group.className = "prerequisite-review-group";
      const title = document.createElement("h3");
      title.textContent = skill.name;
      group.append(title);
      for (const [index, prerequisite] of (skill.prerequisites || []).entries()) {
        const label = document.createElement("label");
        label.className = "prerequisite-review-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.skillId = skillId;
        checkbox.dataset.prerequisiteIndex = String(index);
        const text = document.createElement("span");
        text.textContent = prerequisite;
        label.append(checkbox, text);
        group.append(label);
      }
      fieldset.append(group);
    }
  } else {
    const note = document.createElement("p");
    note.className = "summary-empty";
    note.textContent = "No prerequisite list is linked to this session. Use your judgment and adapt movements to your current ability.";
    fieldset.append(note);
    const label = document.createElement("label");
    label.className = "prerequisite-review-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.required = true;
    checkbox.dataset.sessionReadiness = "true";
    const text = document.createElement("span");
    text.textContent = "I have reviewed the session and will adjust it to my current level.";
    label.append(checkbox, text);
    fieldset.append(label);
  }
  prerequisiteReviewFields.replaceChildren(fieldset);
  prerequisiteReviewFields.dataset.sessionId = selectedSessionId;
  prerequisiteReviewFields.dataset.skillIds = JSON.stringify(skillIds);
}

function openPrerequisiteReview(resumeSubmission = true) {
  if (!prerequisiteReviewDialog || !prerequisiteReviewForm) return false;
  renderPrerequisiteReview();
  awaitingPrerequisiteReview = resumeSubmission;
  if (typeof prerequisiteReviewDialog.showModal === "function") prerequisiteReviewDialog.showModal();
  else prerequisiteReviewDialog.setAttribute("open", "");
  return true;
}

if (form) {
  form.addEventListener("input", (event) => {
    if (event.target.matches(".exercise-set-input")) {
      exerciseDrafts.set(event.target.dataset.exerciseDraftKey, event.target.value);
      event.target.dataset.exerciseTouched = "true";
    } else if (event.target.matches("[data-exercise-load]")) {
      exerciseLoadDrafts.set(
        `${selectedCalisthenicsSession}:${event.target.dataset.exerciseIndex}`,
        event.target.value
      );
    } else if (event.target.name === "distance") {
      runningDistanceDraft = event.target.value;
    }
  });

  form.addEventListener("change", (event) => {
    if (event.target.matches(".exercise-set-input")) {
      exerciseDrafts.set(event.target.dataset.exerciseDraftKey, event.target.value);
      event.target.dataset.exerciseTouched = "true";
    } else if (event.target.name === "type") {
      renderTypeDetail();
    } else if (event.target.id === "calisthenics-session") {
      selectedCalisthenicsSession = event.target.value;
      renderTypeDetail();
    } else if (event.target.id === "run-option") {
      selectedRunOption = event.target.value;
      updateRunningOptionDisplay();
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    if (!progressTrackingState?.seed?.prerequisite_review && !awaitingPrerequisiteReview && openPrerequisiteReview()) return;

    const data = new FormData(form);
    const type = String(data.get("type"));
    const workout = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      date: String(data.get("date")),
      duration: Number(data.get("duration")),
      notes: String(data.get("notes") || "").trim(),
    };
    if (type === "calisthenics") {
      const sessionId = String(data.get("sessionId") || "");
      if (sessionId === "custom") {
        workout.sessionId = "custom";
        workout.detail = String(data.get("movements") || "").trim();
      } else {
        const session = trainingPlan?.sessions?.[sessionId];
        if (!session) {
          showPlanLoadError();
          return;
        }
        workout.sessionId = sessionId;
        workout.sessionName = session.name;
        workout.exercises = collectExerciseLogs(sessionId);
        workout.skippedExerciseIndexes = [...exerciseSkippedDrafts.entries()]
          .filter(([key, skipped]) => skipped && key.startsWith(`${sessionId}:`))
          .map(([key]) => Number(key.slice(sessionId.length + 1)));
      }
    } else if (type === "running") {
      const optionId = String(data.get("runOptionId") || "");
      const option = trainingPlan?.sessions?.saturday_run?.options
        .find((entry) => entry.id === optionId);
      if (!option) {
        showPlanLoadError();
        return;
      }
      workout.runOptionId = option.id;
      workout.runOptionName = option.name;
      workout.targetPrescription = option.prescription;
      const distance = String(data.get("distance") || "").trim();
      if (distance && option.id !== "padel") workout.distance = Number(distance);
    }

    const previousWorkouts = workouts;
    workouts = [...workouts, workout];
    if (saveWorkouts()) {
      recordWorkoutInProgressTracking(workout);
      expandedWorkoutId = workout.id;
      form.reset();
      form.elements.type.value = type;
      exerciseDrafts.clear();
      exerciseDoneDrafts.clear();
      exerciseSkippedDrafts.clear();
      exerciseLoadDrafts.clear();
      runningDistanceDraft = "";
      const dateInput = document.querySelector("#workout-date");
      if (dateInput) dateInput.value = localDateString();
      renderTypeDetail();
      render();
      renderPostWorkoutSummary(workout);
    } else {
      workouts = previousWorkouts;
    }
  });
}

filter?.addEventListener("change", renderHistory);

document.querySelector("#prerequisite-review-cancel")?.addEventListener("click", () => {
  awaitingPrerequisiteReview = false;
  prerequisiteReviewDialog?.close();
});

prerequisiteReviewForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const answers = [...prerequisiteReviewFields.querySelectorAll("input[type=checkbox]")].map((input) => ({
    skill_id: input.dataset.skillId || null,
    prerequisite_index: input.dataset.prerequisiteIndex === undefined ? null : Number(input.dataset.prerequisiteIndex),
    prerequisite: input.dataset.skillId
      ? prerequisiteSkillCatalog.get(input.dataset.skillId)?.prerequisites?.[Number(input.dataset.prerequisiteIndex)] || ""
      : "session_readiness",
    met: input.checked,
  }));
  progressTrackingState.seed.prerequisite_review = {
    completed_at: localDateString(),
    session_id: prerequisiteReviewFields.dataset.sessionId || "unknown",
    answers,
  };
  persistProgressTracking();
  const resumeSubmission = awaitingPrerequisiteReview;
  awaitingPrerequisiteReview = false;
  if (typeof prerequisiteReviewDialog.close === "function") prerequisiteReviewDialog.close();
  else prerequisiteReviewDialog.removeAttribute("open");
  if (resumeSubmission) form.requestSubmit();
});

document.querySelector("#post-workout-close")?.addEventListener("click", () => {
  const dialog = document.querySelector("#post-workout-dialog");
  if (typeof dialog?.close === "function") dialog.close();
  else dialog?.removeAttribute("open");
});

document.querySelector("#post-workout-dialog")?.addEventListener("close", () => {
  if (trainingPlan) renderTypeDetail();
});

document.querySelector("#progression-confirmation-later")
  ?.addEventListener("click", closeProgressionConfirmation);

progressionDialogForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const nextState = { ...progressionState };
  for (const select of progressionDialogFields.querySelectorAll("select")) {
    const skillId = select.dataset.skillId;
    const currentStepIndex = Number(select.value);
    const skill = skillsLibrary.get(skillId);
    if (!skill || !Number.isInteger(currentStepIndex) || currentStepIndex >= skill.progressions.length) {
      progressionDialogError.textContent = "Aukeratutako maila ez da baliozkoa. Aukeratu urrats bat trebetasun bakoitzerako.";
      progressionDialogError.hidden = false;
      return;
    }
    nextState[skillId] = { currentStepIndex, confirmed: true };
  }
  if (!saveProgressionState(nextState)) return;
  progressionDialogError.hidden = true;
  closeProgressionConfirmation();
  renderTypeDetail();
  render();
});

async function initializeApp() {
  try {
    const [planResponse, progressionResponse, trackingResponse, prerequisiteResponse] = await Promise.all([
      fetch("./training_plan.json"),
      fetch("./progressions.json"),
      fetch("./progress_tracking.json"),
      fetch("./skills-data.json"),
    ]);
    if (!planResponse.ok) throw new Error(`Could not load training plan (${planResponse.status}).`);
    if (!progressionResponse.ok) throw new Error(`Could not load progression chains (${progressionResponse.status}).`);
    if (!trackingResponse.ok) throw new Error(`Could not load progress tracking (${trackingResponse.status}).`);
    const [sourcePlan, progressions, tracking, prerequisiteData] = await Promise.all([
      planResponse.json(), progressionResponse.json(), trackingResponse.json(), prerequisiteResponse.json(),
    ]);
    prerequisiteSkillCatalog = new Map((prerequisiteData.skills || []).map((skill) => [skill.id, skill]));
    loadChainProgressState(progressions, tracking);
    const plan = normalizeUpdatedTrainingPlan(sourcePlan);
    if (!isValidTrainingPlan(plan)) throw new Error("Training plan data has an invalid shape.");
    trainingPlan = plan;
  } catch (error) {
    console.error("Could not load the training plan.", error);
  }
  try {
    await loadProgressionAssets();
  } catch (error) {
    console.error("Could not load skill progressions.", error);
    const notice = document.querySelector("#progression-data-error");
    notice.textContent = "Ezin izan dira skill fitxategiko progresioak kargatu. Planeko progresio esplizituak erabilgarri daude.";
    notice.hidden = false;
  }
  const dateInput = document.querySelector("#workout-date");
  if (dateInput) dateInput.value = localDateString();
  renderTypeDetail();
  render();
  if (!progressTrackingState?.seed?.prerequisite_review) {
    const showPrerequisites = () => openPrerequisiteReview(false);
    if (progressionDialog?.open) progressionDialog.addEventListener("close", showPrerequisites, { once: true });
    else showPrerequisites();
  }
  revealApp();
}

initializeApp();

if ("serviceWorker" in navigator && !window.TRAINING_LIVE_PREVIEW) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the offline app worker.", error);
    });
  });
}

"use strict";

const appStartedAt = performance.now();
const STORAGE_KEY = "training-log-workouts-v1";
const PROGRESSION_STORAGE_KEY = "training-log-progression-steps-v1";
const WORKOUT_DRAFT_KEY = "training-log-workout-draft-v1";
const CUSTOM_PLAN_KEY = "training-log-custom-plans-v1";
const LOAD_PROGRESSION_KEY = "training-log-load-progression-v1";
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
const workoutEditDialog = document.querySelector("#workout-edit-dialog");
const workoutEditForm = document.querySelector("#workout-edit-form");
const workoutEditFields = document.querySelector("#workout-edit-fields");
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
let customPlanState = {};
let exerciseCatalog = [];
let loadProgressState = {};
let planEditMode = false;
let editingWorkoutId = null;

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

function loadCustomPlanOverrides(plan) {
  try {
    const saved = JSON.parse(localStorage.getItem(CUSTOM_PLAN_KEY) || "{}");
    if (saved?.version !== 1 || !saved.sessions || typeof saved.sessions !== "object") return plan;
    customPlanState = saved.sessions;
    for (const [sessionId, blocks] of Object.entries(saved.sessions)) {
      if (!plan.sessions[sessionId] || !Array.isArray(blocks)) continue;
      const valid = blocks.every((block) => block && typeof block.name === "string" && Array.isArray(block.exercises) && block.exercises.every(isValidPlanExercise));
      if (valid) plan.sessions[sessionId].blocks = blocks;
    }
  } catch (error) {
    console.warn("Could not load saved plan edits.", error);
  }
  return plan;
}

function persistCustomPlan(sessionId) {
  try {
    customPlanState[sessionId] = trainingPlan.sessions[sessionId].blocks;
    localStorage.setItem(CUSTOM_PLAN_KEY, JSON.stringify({ version: 1, sessions: customPlanState }));
    return true;
  } catch (error) {
    console.error("Could not save plan edits.", error);
    return false;
  }
}

function remapSessionDrafts(sessionId, previousEntries) {
  const updatedEntries = getSessionExerciseEntries(trainingPlan.sessions[sessionId]);
  const newIndexes = new Map(updatedEntries.map((entry, index) => [entry.exercise, index]));
  for (const map of [exerciseDrafts, exerciseDoneDrafts, exerciseSkippedDrafts, exerciseLoadDrafts]) {
    const remapped = [];
    for (const [key, value] of map) {
      if (!key.startsWith(`${sessionId}:`)) continue;
      const parts = key.slice(sessionId.length + 1).split(":");
      const oldIndex = Number(parts.shift());
      const exercise = previousEntries[oldIndex]?.exercise;
      const nextIndex = newIndexes.get(exercise);
      if (nextIndex !== undefined) remapped.push([`${sessionId}:${nextIndex}${parts.length ? `:${parts.join(":")}` : ""}`, value]);
    }
    for (const key of [...map.keys()]) if (key.startsWith(`${sessionId}:`)) map.delete(key);
    for (const [key, value] of remapped) map.set(key, value);
  }
  persistWorkoutDraft();
}

function showWorkoutEdit(workout) {
  if (!workoutEditDialog || !workoutEditForm || !workoutEditFields) return;
  editingWorkoutId = workout.id;
  const priorError = document.querySelector("#workout-edit-error");
  if (priorError) priorError.hidden = true;
  workoutEditFields.replaceChildren();
  const addField = (labelText, name, value, type, attributes = {}) => {
    const label = document.createElement("label");
    label.className = "field";
    const caption = document.createElement("span");
    caption.className = "field-label";
    caption.textContent = labelText;
    const input = document.createElement("input");
    input.name = name;
    input.type = type;
    input.value = value ?? "";
    Object.assign(input, attributes);
    label.append(caption, input);
    workoutEditFields.append(label);
    return input;
  };
  addField("DATA", "date", workout.date, "date", { required: true });
  addField("IRAUPENA · MIN", "duration", workout.duration, "number", { min: "1", max: "1440", step: "1", required: true });
  if (workout.sessionName) addField("SAIOAREN IZENA", "sessionName", workout.sessionName, "text", { maxLength: 120 });
  if (workout.detail) addField("XEhetasunak", "detail", workout.detail, "text", { maxLength: 240 });
  if (workout.type === "running") addField("DISTANTZIA · KM", "distance", workout.distance || "", "number", { min: "0.01", step: "0.01", required: workout.runOptionId !== "padel" });
  const notesLabel = document.createElement("label");
  notesLabel.className = "field";
  notesLabel.innerHTML = '<span class="field-label">OHARRAK</span>';
  const notes = document.createElement("textarea");
  notes.name = "notes";
  notes.maxLength = 500;
  notes.rows = 3;
  notes.value = workout.notes || "";
  notesLabel.append(notes);
  workoutEditFields.append(notesLabel);
  if (workout.runOptionId) addField("KORRIKAKO AUKERA", "runOptionName", workout.runOptionName || workout.runOptionId, "text", { maxLength: 120 });
  if (workout.targetPrescription) addField("HELBURUA", "targetPrescription", workout.targetPrescription, "text", { maxLength: 240 });
  const exerciseEditor = document.createElement("section");
  exerciseEditor.className = "workout-edit-exercise-list";
  const editorHeading = document.createElement("p");
  editorHeading.className = "field-label";
  editorHeading.textContent = "ARIKETAK ETA HELBURUAK";
  exerciseEditor.append(editorHeading);
  const groups = document.createElement("div");
  groups.className = "workout-edit-exercise-groups";
  exerciseEditor.append(groups);
  const addRow = document.createElement("div");
  addRow.className = "workout-edit-add-row";
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", "Gehitu ariketa");
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "AUKERATU ARIKETA";
  picker.append(placeholder);
  for (const item of exerciseCatalog) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    picker.append(option);
  }
  picker.dataset.editExercisePicker = "true";
  const addExercise = document.createElement("button");
  addExercise.type = "button";
  addExercise.className = "progression-later-button";
  addExercise.dataset.addEditExercise = "true";
  addExercise.textContent = "+ GEHITU";
  addRow.append(picker, addExercise);
  exerciseEditor.append(addRow);
  workoutEditFields.append(exerciseEditor);
  const appendExercise = (exercise, exerciseIndex) => {
    const group = document.createElement("fieldset");
    group.className = "workout-edit-exercise";
    group.dataset.editExerciseGroup = "true";
    group.dataset.exerciseId = exercise.exerciseId || "";
    group.dataset.exerciseIndex = String(exerciseIndex);
    const legend = document.createElement("legend");
    legend.textContent = `ARIKETA ${exerciseIndex + 1}`;
    const nameLabel = document.createElement("label");
    nameLabel.className = "workout-edit-field";
    nameLabel.textContent = "IZENA";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.required = true;
    nameInput.maxLength = 120;
    nameInput.value = exercise.exerciseName || "";
    nameInput.dataset.editExerciseName = "true";
    nameLabel.append(nameInput);
    const prescriptionLabel = document.createElement("label");
    prescriptionLabel.className = "workout-edit-field";
    prescriptionLabel.textContent = "HELBURUA";
    const prescriptionInput = document.createElement("input");
    prescriptionInput.type = "text";
    prescriptionInput.required = true;
    prescriptionInput.maxLength = 160;
    prescriptionInput.value = exercise.prescription || "";
    prescriptionInput.dataset.editPrescription = "true";
    prescriptionLabel.append(prescriptionInput);
    const loadLabel = document.createElement("label");
    loadLabel.className = "workout-edit-field";
    loadLabel.textContent = "PISUA · KG";
    const loadInput = document.createElement("input");
    loadInput.type = "number";
    loadInput.min = "0";
    loadInput.step = "0.1";
    loadInput.value = Number.isFinite(exercise.loadKg) ? String(exercise.loadKg) : "";
    loadInput.dataset.editLoad = "true";
    loadLabel.append(loadInput);
    const setList = document.createElement("div");
    setList.className = "workout-edit-set-list";
    setList.dataset.editSetList = "true";
    const metric = exercise.sets?.length
      ? (["reps", "holdS", "distanceM"].find((key) => Number.isFinite(exercise.sets[0][key])) || "reps")
      : "reps";
    for (const set of exercise.sets || []) {
      appendEditSet(setList, set, metric);
    }
    if (!exercise.sets?.length) appendEditSet(setList, { setIndex: 1, [metric]: 0 }, metric);
    const setActions = document.createElement("div");
    setActions.className = "workout-edit-exercise-actions";
    const addSet = document.createElement("button");
    addSet.type = "button";
    addSet.className = "progression-later-button";
    addSet.dataset.addEditSet = "true";
    addSet.textContent = "+ MULTZOA";
    const removeExercise = document.createElement("button");
    removeExercise.type = "button";
    removeExercise.className = "progression-later-button";
    removeExercise.dataset.removeEditExercise = "true";
    removeExercise.textContent = "KENDU ARIKETA";
    setActions.append(addSet, removeExercise);
    group.append(legend, nameLabel, prescriptionLabel, loadLabel, setList, setActions);
    groups.append(group);
  };
  for (const [exerciseIndex, exercise] of (workout.exercises || []).entries()) {
    appendExercise(exercise, exerciseIndex);
  }
  if (typeof workoutEditDialog.showModal === "function") workoutEditDialog.showModal();
  else workoutEditDialog.setAttribute("open", "");
}

function appendEditSet(list, set, metric) {
  const row = document.createElement("div");
  row.className = "workout-edit-set-row";
  const label = document.createElement("label");
  label.className = "workout-edit-set";
  const caption = document.createElement("span");
  caption.textContent = `${metric === "holdS" ? "SEGUNDO" : metric === "distanceM" ? "METRO" : "ERREPIKAPEN"} · ${set.setIndex}. MULTZOA`;
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.step = metric === "reps" ? "1" : "0.1";
  input.value = String(set[metric] ?? 0);
  input.dataset.editSetMetric = metric;
  label.append(caption, input);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "progression-later-button";
  remove.dataset.removeEditSet = "true";
  remove.setAttribute("aria-label", "Kendu multzoa");
  remove.textContent = "−";
  row.append(label, remove);
  list.append(row);
}

function updateTrackedWorkout(workout, previousWorkout = workout) {
  const sessionLogs = progressTrackingState?.seed?.session_log || [];
  let log = sessionLogs.find((entry) => entry.id === workout.trackingSessionLogId);
  if (!log) {
    const trackingSessionId = workout.type === "running"
      ? `saturday_run_${workout.runOptionId || "threshold"}`
      : workout.sessionId;
    const candidates = sessionLogs.filter((entry) => entry.date === previousWorkout.date && entry.session_id === trackingSessionId && entry.duration_min === previousWorkout.duration);
    if (candidates.length === 1) log = candidates[0];
  }
  if (!log) return;
  workout.trackingSessionLogId = log.id;
  const date = new Date(`${workout.date}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  log.date = workout.date;
  log.duration_min = workout.duration;
  log.notes = workout.notes || null;
  log.status = isWorkoutPartial(workout) ? "partial" : "done";
  log.week_id = `week-${date.toISOString().slice(0, 10)}`;
  progressTrackingState.seed.week_log ||= [];
  if (!progressTrackingState.seed.week_log.some((week) => week.id === log.week_id)) {
    progressTrackingState.seed.week_log.push({
      id: log.week_id, start_date: log.week_id.slice(5),
      week_type: progressTrackingState.seed.user_profile?.default_week_type || "three_sessions",
      cycle_week: 1, is_deload: false, saturday_option: "none",
      mma_sessions_done: 0, prehab_sessions: 0, avg_sleep_h: null, notes: null,
    });
  }
  progressTrackingState.seed.set_log = progressTrackingState.seed.set_log.filter((set) => set.session_log_id !== log.id);
  for (const exercise of workout.exercises || []) {
    for (const set of exercise.sets || []) {
      progressTrackingState.seed.set_log.push({
        id: newTrackingId("set"), session_log_id: log.id,
        exercise_id: exercise.exerciseId || exercise.exerciseKey,
        chain_id: exercise.chainId || null, step_id: exercise.currentStepId || null,
        set_index: set.setIndex,
        ...(Number.isFinite(set.reps) ? { reps: set.reps } : {}),
        ...(Number.isFinite(set.holdS) ? { hold_s: set.holdS } : {}),
        ...(Number.isFinite(exercise.loadKg) ? { added_load_kg: exercise.loadKg } : {}), notes: null,
      });
    }
  }
  persistProgressTracking();
  return log.id;
}

function persistWorkoutDraft() {
  if (!form) return;
  const data = new FormData(form);
  const draft = {
    type: String(data.get("type") || "calisthenics"),
    date: String(data.get("date") || ""),
    duration: String(data.get("duration") || ""),
    notes: String(data.get("notes") || ""),
    sessionId: selectedCalisthenicsSession,
    runOptionId: selectedRunOption,
    runningDistance: runningDistanceDraft,
    exerciseDrafts: Object.fromEntries(exerciseDrafts),
    done: Object.fromEntries(exerciseDoneDrafts),
    skipped: Object.fromEntries(exerciseSkippedDrafts),
    loads: Object.fromEntries(exerciseLoadDrafts),
  };
  try {
    localStorage.setItem(WORKOUT_DRAFT_KEY, JSON.stringify(draft));
  } catch (error) {
    console.warn("Could not save the workout draft.", error);
  }
}

function restoreWorkoutDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(WORKOUT_DRAFT_KEY) || "null");
    if (!draft || !["calisthenics", "running"].includes(draft.type)) return;
    selectedCalisthenicsSession = draft.sessionId || selectedCalisthenicsSession;
    selectedRunOption = draft.runOptionId || selectedRunOption;
    runningDistanceDraft = draft.runningDistance || "";
    for (const [key, value] of Object.entries(draft.exerciseDrafts || {})) exerciseDrafts.set(key, value);
    for (const [key, value] of Object.entries(draft.done || {})) exerciseDoneDrafts.set(key, value);
    for (const [key, value] of Object.entries(draft.skipped || {})) exerciseSkippedDrafts.set(key, value);
    for (const [key, value] of Object.entries(draft.loads || {})) exerciseLoadDrafts.set(key, value);
    form.elements.type.value = draft.type;
    form.elements.date.value = draft.date || localDateString();
    form.elements.duration.value = draft.duration || "";
    form.elements.notes.value = draft.notes || "";
    const status = document.querySelector("#workout-draft-status");
    if (status) {
      status.textContent = "Lehen amaitu gabeko saioa berreskuratu da. Gorde edo jarraitu editatzen.";
      status.hidden = false;
    }
  } catch (error) {
    console.warn("Could not restore the workout draft.", error);
  }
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
  if (!progressTrackingState?.seed) return null;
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
    status: isWorkoutPartial(workout) ? "partial" : "done",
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
  return sessionLogId;
}

function getChainSuccessStreak(chainId, stepId, fromDate) {
  const recent = workouts.flatMap((workout) => (workout.exercises || [])
    .filter((exercise) => exercise.chainId === chainId && exercise.currentStepId === stepId)
    .map((exercise) => ({ workout, exercise })))
    .sort((a, b) => b.workout.date.localeCompare(a.workout.date) || b.workout.id.localeCompare(a.workout.id));
  const successfulWeeks = new Set();
  for (const entry of recent) {
    if (!isExerciseGoalMet(entry.exercise)) continue;
    const date = new Date(`${entry.workout.date}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    successfulWeeks.add(date.toISOString().slice(0, 10));
  }
  const currentWeek = new Date(`${fromDate}T00:00:00Z`);
  currentWeek.setUTCDate(currentWeek.getUTCDate() - ((currentWeek.getUTCDay() + 6) % 7));
  let count = 0;
  for (let week = currentWeek; count < 52; week = new Date(week.getTime() - 7 * 86400000)) {
    if (!successfulWeeks.has(week.toISOString().slice(0, 10))) break;
    count += 1;
  }
  return count;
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

function isWorkoutPartial(workout) {
  if (workout.type !== "calisthenics" || workout.sessionId === "custom") return false;
  if (Number.isInteger(workout.sessionExerciseCount)) {
    const required = new Set(workout.sessionExerciseIndexes || []);
    const completed = new Set(workout.completedExerciseIndexes || []);
    const skipped = new Set(workout.skippedExerciseIndexes || []);
    const completedCount = [...required].filter((index) => completed.has(index)).length;
    const skippedCount = [...required].filter((index) => skipped.has(index)).length;
    return skippedCount > 0 || completedCount + skippedCount < workout.sessionExerciseCount;
  }
  return Boolean(workout.skippedExerciseIndexes?.length)
    || !workout.exercises?.some((exercise) => exercise.sets.length || exercise.goalAchieved);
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
      .filter((loggedExercise) =>
        (exercise.chainId && loggedExercise.chainId === exercise.chainId) ||
        (exercise.exerciseId && loggedExercise.exerciseId === exercise.exerciseId) ||
        progressionIdentity(loggedExercise) === identity
      )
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
  const key = exercise.exerciseId || exerciseKey(exercise.name, 0);
  const savedLoad = loadProgressState[key]?.loadKg;
  const loadKg = Number.isFinite(savedLoad)
    ? savedLoad
    : (Number.isFinite(last?.exercise.loadKg) ? last.exercise.loadKg : exercise.load.baselineKg);
  return {
    loadKg,
    previous: last,
    increased: false,
  };
}

function saveLoadDecision(exercise, workout, loadKg) {
  const key = exercise.exerciseId || exerciseKey(exercise.exerciseName || exercise.name || "movement", 0);
  const next = { ...loadProgressState, [key]: { loadKg, reviewedWorkoutId: workout.id } };
  try {
    localStorage.setItem(LOAD_PROGRESSION_KEY, JSON.stringify(next));
    loadProgressState = next;
    return true;
  } catch (error) {
    console.error("Could not save the load progression choice.", error);
    if (storageError) storageError.hidden = false;
    return false;
  }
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
  const readinessCount = previousTwo.reduce((count, row, index) => {
    if (index !== count || !isExerciseGoalMet(row.exercise) || (row.exercise.progressionStepIndex ?? baseStepIndex) !== stepIndex) return count;
    return count + 1;
  }, 0);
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
  return { stepIndex, activeText, inputPrescription, readinessCount };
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

function updateExerciseSetDelta(input) {
  const difference = input.closest(".exercise-set-control-row")?.querySelector(".exercise-set-delta");
  if (!difference) return;
  const previousValue = Number(difference.dataset.previousValue);
  const goalValue = Number(difference.dataset.goalValue);
  const currentValue = Number(input.value);
  if (input.value === "" || !Number.isFinite(currentValue)) {
    difference.textContent = "—";
    difference.className = "exercise-set-delta is-even";
    return;
  }
  const hasPrevious = difference.dataset.hasPrevious === "true";
  const isEdited = input.dataset.deltaEdited === "true";
  if (!isEdited && !hasPrevious) {
    difference.hidden = true;
    return;
  }
  difference.hidden = false;
  const delta = Number(((isEdited ? currentValue - goalValue : goalValue - previousValue)).toFixed(1));
  difference.textContent = `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta)}`;
  difference.className = `exercise-set-delta ${delta > 0 ? "is-up" : delta < 0 ? "is-down" : "is-even"}`;
  difference.setAttribute("aria-label", `Previous session difference ${delta}`);
}

function renderExerciseSetInputs(container, sessionId, exercise, index, variantSelect, prescriptionOverride) {
  const variants = getExerciseVariants(exercise);
  const variantIndex = variantSelect ? Number(variantSelect.value) : 0;
  const variant = variants[variantIndex];
  const targets = getSetTargets(prescriptionOverride || variant.prescription);
  const previousExercise = getLastExerciseLog(exercise)?.exercise;
  const grid = document.createElement("div");
  grid.className = "exercise-set-grid";

  targets.forEach((target, setIndex) => {
    const metric = target.metric;
    const scale = 1;
    const field = document.createElement("label");
    field.className = "exercise-set-field";
    const caption = document.createElement("span");
    caption.className = "exercise-set-caption";
    caption.textContent = `${setIndex + 1}. MULTZOA`;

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
      input.value = draftValue ?? String(pickerGoal ?? 0);
    }
    input.dataset.exerciseDraftKey = draftKey;
    input.dataset.exerciseTouched = String(draftValue !== undefined);
    input.dataset.deltaEdited = String(draftValue !== undefined);
    input.dataset.exerciseIndex = String(index);
    input.dataset.variantIndex = String(variantIndex);
    input.dataset.setIndex = String(setIndex + 1);
    input.dataset.metric = metric;
    input.dataset.scale = String(scale);
    input.dataset.target = String(target.metric === "holdS"
      ? getTargetValue(target) ?? target.target
      : target.target);
    input.dataset.prescription = prescriptionOverride || variant.prescription;
    const controlRow = document.createElement("div");
    controlRow.className = "exercise-set-control-row";
    controlRow.append(input);
    const previousValue = previousExercise?.sets?.find((set) => set.setIndex === setIndex + 1)?.[metric];
    const goalValue = getTargetValue(target);
    if (Number.isFinite(previousValue) || Number.isFinite(goalValue)) {
      const difference = document.createElement("strong");
      difference.className = "exercise-set-delta is-even";
      difference.setAttribute("aria-live", "polite");
      difference.dataset.previousValue = String(previousValue ?? 0);
      difference.dataset.goalValue = String(goalValue ?? 0);
      difference.dataset.hasPrevious = String(Number.isFinite(previousValue));
      controlRow.append(difference);
      updateExerciseSetDelta(input);
    }
    field.append(caption, controlRow);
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
  card.append(heading);
  if (trainingProgression.readinessCount === 1 && !trainingProgression.activeText) {
    const readiness = document.createElement("p");
    readiness.className = "exercise-progression-readiness";
    readiness.textContent = "PROGRESIO IRADOKIZUNA · HELBURUA BETE BESTE SAIO BATEAN";
    card.append(readiness);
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
  card.append(prescription);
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
    persistWorkoutDraft();
  });
  skipToggle.addEventListener("click", () => {
    exerciseDoneDrafts.delete(doneKey);
    if (exerciseSkippedDrafts.get(doneKey) === true) exerciseSkippedDrafts.delete(doneKey);
    else exerciseSkippedDrafts.set(doneKey, true);
    updateExerciseStatus();
    persistWorkoutDraft();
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

  const planTools = document.createElement("div");
  planTools.className = "plan-customize-tools";
  const customize = document.createElement("button");
  customize.type = "button";
  customize.className = "plan-customize-toggle";
  customize.textContent = planEditMode ? "AMAITU PLANA DOITZEN" : "PLANA DOITU";
  customize.setAttribute("aria-pressed", String(planEditMode));
  customize.addEventListener("click", () => {
    planEditMode = !planEditMode;
    renderTypeDetail();
    persistWorkoutDraft();
  });
  planTools.append(customize);
  if (planEditMode) {
    const addSelect = document.createElement("select");
    addSelect.className = "plan-add-select";
    addSelect.setAttribute("aria-label", "Aukeratu planari gehitzeko ariketa bat");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "GEHITU ARIKETA…";
    addSelect.append(placeholder);
    for (const exercise of exerciseCatalog) {
      const option = document.createElement("option");
      option.value = exercise.id;
      option.textContent = exercise.name;
      addSelect.append(option);
    }
    addSelect.addEventListener("change", () => {
      const selected = exerciseCatalog.find((exercise) => exercise.id === addSelect.value);
      if (!selected) return;
      const previousEntries = getSessionExerciseEntries(session);
      const blocks = getSessionBlocks(session);
      const block = blocks.find((item) => item.name === "My additions") || { name: "My additions", exercises: [] };
      if (!blocks.includes(block)) blocks.push(block);
      const prescription = selected.type === "hold_s" ? "3x 20 sec"
        : selected.type === "distance_m" ? "3x 200 m"
          : selected.type === "time" ? "3x 1 min" : "3x 8 reps";
      block.exercises.push({
        name: selected.name,
        exerciseId: selected.id,
        prescription,
        note: selected.notes || "",
        source: "none",
      });
      remapSessionDrafts(sessionId, previousEntries);
      persistCustomPlan(sessionId);
      renderTypeDetail();
    });
    planTools.append(addSelect);
  }
  detailContainer.append(planTools);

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
      if (planEditMode) {
        const cardExerciseIndex = exerciseIndex;
        const controls = document.createElement("div");
        controls.className = "plan-exercise-controls";
        const target = document.createElement("input");
        target.type = "text";
        target.maxLength = 100;
        target.value = entry.exercise.prescription || "";
        target.setAttribute("aria-label", `${entry.exercise.name} target prescription`);
        target.addEventListener("change", () => {
          for (const key of [...exerciseDrafts.keys()]) {
            if (key.startsWith(`${sessionId}:${cardExerciseIndex}:`)) exerciseDrafts.delete(key);
          }
          entry.exercise.prescription = target.value.trim() || "As desired";
          entry.exercise.source = "none";
          delete entry.exercise.progression;
          delete entry.exercise.skill;
          delete entry.exercise.chainId;
          delete entry.exercise.currentStepId;
          persistCustomPlan(sessionId);
          persistWorkoutDraft();
          renderTypeDetail();
        });
        const swap = document.createElement("select");
        swap.setAttribute("aria-label", `Replace ${entry.exercise.name}`);
        const swapPrompt = document.createElement("option");
        swapPrompt.value = "";
        swapPrompt.textContent = "ALDATU ARIKETA…";
        swap.append(swapPrompt);
        for (const candidate of exerciseCatalog) {
          const option = document.createElement("option");
          option.value = candidate.id;
          option.textContent = candidate.name;
          swap.append(option);
        }
        swap.addEventListener("change", () => {
          const candidate = exerciseCatalog.find((item) => item.id === swap.value);
          if (!candidate) return;
          const previousEntries = getSessionExerciseEntries(session);
          const index = block.exercises.indexOf(entry.exercise);
          const prescription = candidate.type === "hold_s" ? "3x 20 sec"
            : candidate.type === "distance_m" ? "3x 200 m"
              : candidate.type === "time" ? "3x 1 min" : "3x 8 reps";
          block.exercises[index] = { name: candidate.name, exerciseId: candidate.id, prescription, note: candidate.notes || "", source: "none" };
          remapSessionDrafts(sessionId, previousEntries);
          persistCustomPlan(sessionId);
          renderTypeDetail();
        });
        const move = (offset) => {
          const previousEntries = getSessionExerciseEntries(session);
          const currentIndex = block.exercises.indexOf(entry.exercise);
          const nextIndex = currentIndex + offset;
          if (currentIndex < 0 || nextIndex < 0 || nextIndex >= block.exercises.length) return;
          [block.exercises[currentIndex], block.exercises[nextIndex]] = [block.exercises[nextIndex], block.exercises[currentIndex]];
          remapSessionDrafts(sessionId, previousEntries);
          persistCustomPlan(sessionId);
          renderTypeDetail();
        };
        for (const [label, offset] of [["↑", -1], ["↓", 1]]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = label;
          button.setAttribute("aria-label", label === "↑" ? "Move exercise up" : "Move exercise down");
          button.disabled = block.exercises.indexOf(entry.exercise) + offset < 0 || block.exercises.indexOf(entry.exercise) + offset >= block.exercises.length;
          button.addEventListener("click", () => move(offset));
          controls.append(button);
        }
        const remove = document.createElement("button");
        remove.type = "button";
          remove.textContent = "KENDU";
        remove.addEventListener("click", () => {
          const previousEntries = getSessionExerciseEntries(session);
          block.exercises = block.exercises.filter((exercise) => exercise !== entry.exercise);
          session.blocks = session.blocks.filter((item) => item.exercises.length > 0);
          remapSessionDrafts(sessionId, previousEntries);
          persistCustomPlan(sessionId);
          renderTypeDetail();
        });
        controls.prepend(target, swap);
        card.append(controls);
      }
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

function renderTrainingTrends() {
  const chart = document.querySelector("#training-trend-chart");
  const change = document.querySelector("#training-trend-change");
  if (!chart) return;
  const thisWeek = getWeekStart(new Date());
  const weeks = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const start = new Date(thisWeek);
    start.setDate(start.getDate() - offset * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const total = workouts.filter((workout) => {
      const [year, month, day] = workout.date.split("-").map(Number);
      const date = new Date(year, month - 1, day);
      return date >= start && date < end;
    }).reduce((sum, workout) => sum + workout.duration, 0);
    weeks.push({ start, total });
  }
  const max = Math.max(60, ...weeks.map((week) => week.total));
  chart.replaceChildren(...weeks.map((week, index) => {
    const column = document.createElement("div");
    column.className = `training-trend-column${index === weeks.length - 1 ? " is-current" : ""}`;
    column.setAttribute("aria-label", `${week.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${week.total} minutes`);
    const value = document.createElement("span");
    value.className = "training-trend-value";
    value.textContent = week.total ? `${week.total}m` : "—";
    const track = document.createElement("div");
    track.className = "training-trend-track";
    const fill = document.createElement("span");
    fill.style.height = `${week.total ? Math.max(5, (week.total / max) * 100) : 2}%`;
    track.append(fill);
    const label = document.createElement("small");
    label.textContent = week.start.toLocaleDateString(undefined, { weekday: undefined, month: "short", day: "numeric" });
    column.append(value, track, label);
    return column;
  }));
  if (change) {
    const current = weeks.at(-1)?.total || 0;
    const previous = weeks.at(-2)?.total || 0;
    const difference = current - previous;
    change.textContent = `${difference > 0 ? "+" : ""}${difference} MIN · VS AURREKO ASTEA`;
    change.classList.toggle("is-up", difference > 0);
    change.classList.toggle("is-down", difference < 0);
  }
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
const muscleBodyRegions = {
  pecs: ["chest"],
  anterior_delts: ["shoulders"], lateral_delts: ["shoulders"], rear_delts: ["shoulders", "upper-back"],
  shoulders: ["shoulders"], rotator_cuff: ["shoulders"], upper_traps: ["shoulders", "upper-back"],
  lower_traps: ["upper-back"], mid_back: ["upper-back"], lats: ["lats"], teres_major: ["lats"], lower_back: ["lower-back"],
  biceps: ["biceps"], brachialis: ["biceps"], triceps: ["triceps"], forearm_flexors: ["forearms"], forearm_extensors: ["forearms"], grip: ["forearms"],
  serratus: ["serratus"], abs: ["core"], obliques: ["obliques"], quadratus_lumborum: ["obliques", "lower-back"],
  hip_flexors: ["hip-flexors"], quads: ["quads"], adductors: ["adductors"],
  glutes: ["glutes"], abductors: ["glutes"], hamstrings: ["hamstrings"], calves: ["calves"], tibialis: ["calves"],
};

function renderRecapMuscleMap(muscles, muscleSets) {
  const legend = document.querySelector("#post-workout-muscle-legend");
  const regionTotals = {};
  for (const [muscle, sets] of Object.entries(muscleSets)) {
    for (const region of muscleBodyRegions[muscle] || []) regionTotals[region] = (regionTotals[region] || 0) + sets;
  }
  const maximum = Math.max(0, ...Object.values(regionTotals));
  for (const region of muscles.querySelectorAll("[data-recap-region]")) {
    const amount = regionTotals[region.dataset.recapRegion] || 0;
    region.classList.toggle("is-active", amount > 0);
    region.style.opacity = amount ? String(.35 + .65 * amount / maximum) : "0.76";
  }
  const ranked = Object.entries(muscleSets)
    .filter(([, sets]) => Number.isFinite(sets) && sets > 0)
    .sort((a, b) => b[1] - a[1]);
  if (legend) {
    legend.replaceChildren(...ranked.map(([id, sets], index) => {
      const tag = document.createElement("span");
      tag.className = `recap-muscle-tag${index === 0 ? " is-primary" : ""}`;
      tag.textContent = `${muscleLabels[id] || id.replace(/_/g, " ")} · ${sets} set${sets === 1 ? "" : "s"}`;
      return tag;
    }));
  }
  const description = muscles.querySelector("#recap-body-description");
  if (description) description.textContent = ranked.length
    ? `Front and back body views. Targeted muscles: ${ranked.map(([id]) => muscleLabels[id] || id.replace(/_/g, " ")).join(", ")}. Brighter red indicates more planned sets.`
    : "No planned muscle targets are available for this session.";
}

function buildWorkoutTargetSummary(workout, session) {
  const section = document.querySelector("#post-workout-exercise-summary");
  if (!section) return;
  let items = [];
  if (workout.type === "calisthenics" && session && workout.sessionId !== "custom") {
    items = getSessionExerciseEntries(session)
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => !entry.exercise.optional && entry.block.name.toLocaleLowerCase() !== "optional")
      .map(({ entry, index }) => {
        const exercise = (workout.exercises || []).find((logged) => logged.exerciseKey === exerciseKey(entry.exercise.name, index));
        const skipped = workout.skippedExerciseIndexes?.includes(index) || false;
        return { name: entry.exercise.name, skipped, logged: exercise, met: Boolean(exercise && isExerciseGoalMet(exercise)) };
      });
  } else {
    items = (workout.exercises || []).map((exercise) => ({
      name: exercise.exerciseName, logged: exercise, skipped: false, met: isExerciseGoalMet(exercise),
    }));
  }
  const met = items.filter((item) => item.met).length;
  const notMet = items.filter((item) => item.logged && !item.met && !item.skipped).length;
  const skipped = items.filter((item) => item.skipped).length;
  const missing = items.filter((item) => !item.logged && !item.skipped).length;
  const headline = document.createElement("strong");
  headline.className = "exercise-target-score";
  headline.textContent = items.length ? `${met} / ${items.length} exercise targets met` : "Session recorded";
  const breakdown = document.createElement("p");
  breakdown.className = "exercise-target-breakdown";
  breakdown.textContent = items.length
    ? `${notMet} target${notMet === 1 ? "" : "s"} not met · ${missing} not logged · ${skipped} skipped`
    : "No individual exercise targets were recorded for this session.";
  const results = document.createElement("ul");
  results.className = "exercise-target-results";
  for (const item of items) {
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = item.name;
    const result = document.createElement("strong");
    result.className = `exercise-target-status ${item.skipped ? "is-skipped" : item.met ? "is-met" : item.logged ? "is-not-met" : "is-unlogged"}`;
    result.textContent = item.skipped ? "SKIPPED" : item.met ? "TARGET MET ✓" : item.logged ? "TARGET NOT MET" : "NOT LOGGED";
    row.append(name, result);
    results.append(row);
  }
  section.replaceChildren(headline, breakdown, results);
}

function moveReviewedProgressionDown(item) {
  item.classList.add("is-reviewed");
  item.dataset.reviewed = "true";
  item.parentElement?.append(item);
}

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
  dialog.dataset.workoutId = workout.id;
  const session = trainingPlan?.sessions?.[workout.type === "running" ? "saturday_run" : workout.sessionId];
  const runOption = workout.type === "running"
    ? session?.options?.find((option) => option.id === workout.runOptionId)
    : null;
  const muscleSets = runOption?.rawMuscleSets || session?.rawMuscleSets || {};
  renderRecapMuscleMap(muscles, muscleSets);
  buildWorkoutTargetSummary(workout, session);

  const proposalEntries = runOption?.rawEntries || session?.rawEntries || [];
  const loadProposals = (workout.exercises || []).flatMap((logged) => {
    if (!Number.isFinite(logged.loadKg)) return [];
    const planExercise = findPlanExerciseForLog(workout, logged);
    if (!planExercise?.load) return [];
    const currentLoad = logged.loadKg;
    const nextLoad = Math.min(planExercise.load.maxKg ?? Number.POSITIVE_INFINITY, currentLoad + planExercise.load.incrementKg);
    return [{ logged, planExercise, currentLoad, nextLoad }];
  });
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
  if (!proposals.length && !loadProposals.length) {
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
      const currentId = exercise.logged?.currentStepId || chainProgressState[exercise.chainId] || exercise.currentStepId;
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
      const regressTo = current?.regress_to;
      const previousStep = regressTo
        ? chain?.steps.find((step) => step.id === regressTo)
        : chain?.steps.find((step) => step.index === current?.index - 1);
      const advanceRule = current?.advance_when;
      const requiredSuccesses = Number(advanceRule?.consecutive) || 2;
      const ruleUnit = advanceRule?.unit === "weeks" ? "aste" : advanceRule?.unit === "sessions" ? "saio" : "saio";
      const successStreak = current ? getChainSuccessStreak(exercise.chainId, current.id, workout.date) : 0;
      const readyToAdvance = Boolean(next && complete && successStreak >= requiredSuccesses);
      const advanceGuidance = next && advanceRule?.consecutive
        ? ` · Plan irizpidea: ${advanceRule.consecutive} ${ruleUnit} jarraian${advanceRule.form_clean ? ", teknika garbiarekin" : ""}`
        : "";
      const detail = document.createElement("p");
      detail.className = "post-progression-detail";
      const outcome = document.createElement("span");
      outcome.className = `exercise-target-status ${exercise.skipped ? "is-skipped" : complete ? "is-met" : exercise.logged ? "is-not-met" : "is-unlogged"}`;
      outcome.textContent = exercise.skipped ? "SKIPPED" : complete ? "TARGET MET ✓" : exercise.logged ? "TARGET NOT MET" : "NO SETS LOGGED";
      detail.textContent = exercise.skipped
        ? "Ariketa baztertuta dago; ez da progresiorik proposatzen."
        : (next && readyToAdvance
        ? `IRADOKITAKO AURRERAPENA · irizpideak beteta (${requiredSuccesses} ${ruleUnit} jarraian)`
        : (current ? `UNEKO MAILA · ${current.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(current.prescription)}${!next ? " · azken maila" : (complete ? ` · ${Math.min(successStreak, requiredSuccesses)}/${requiredSuccesses} jarraian${advanceGuidance}` : (exercise.logged ? ` · helburua ez da bete${advanceGuidance}` : ` · ez da serierik erregistratu${advanceGuidance}`))}` : "Ez da progresio-mailarik aurkitu."));
      const nextStep = document.createElement("p");
      nextStep.className = "post-progression-next";
      nextStep.textContent = next
        ? `HURRENGO MAILA · ${next.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(next.prescription)}`
        : "AZKEN MAILA · ez dago hurrengo progresiorik";
      const actions = document.createElement("div");
      actions.className = "post-progression-actions";
      const stay = document.createElement("button");
      stay.type = "button";
      stay.className = "progression-stay-button";
      stay.textContent = "GERATU";
      stay.addEventListener("click", () => {
        if (exercise.logged) {
          exercise.logged.progressionDecision = "stay";
          const currentStep = chain?.steps.find((step) => step.id === exercise.logged.currentStepId);
          if (currentStep) {
            const previousStep = chainProgressState[exercise.chainId];
            const progressSnapshot = JSON.parse(JSON.stringify(progressTrackingState));
            updateTrackedChainStep(exercise.chainId, currentStep);
            try {
              localStorage.setItem("training-log-chain-progress-v1", JSON.stringify({ steps: chainProgressState }));
              if (!persistProgressTracking()) throw new Error("Progress tracking storage is unavailable.");
              applyApprovedStepToWorkoutPlan(exercise.chainId, currentStep);
            } catch (error) {
              chainProgressState[exercise.chainId] = previousStep;
              progressTrackingState = progressSnapshot;
              detail.textContent = "Could not save this step. Check browser storage and try again.";
              return;
            }
          }
        }
        stay.textContent = "GERATU ✓";
        stay.disabled = true;
        item.querySelector(".progression-approve-button")?.setAttribute("disabled", "");
        saveWorkouts();
        moveReviewedProgressionDown(item);
      });
      actions.append(stay);
      const chosenStep = complete ? next : previousStep;
      const chosenChainId = complete ? nextChainId : exercise.chainId;
      if (chosenStep && !exercise.skipped) {
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "progression-approve-button";
        approve.textContent = complete ? "HOBETU · HURRENGO MAILA" : "ATZERA EGIN · AURREKO MAILA";
        approve.addEventListener("click", () => {
          const previous = chainProgressState[chosenChainId];
          const progressSnapshot = JSON.parse(JSON.stringify(progressTrackingState));
          updateTrackedChainStep(chosenChainId, chosenStep);
            if (exercise.logged) {
              exercise.logged.progressionDecision = complete ? "improve" : "go_back";
              exercise.logged.progressionApprovedStepId = chosenStep.id;
            }
          try {
            localStorage.setItem("training-log-chain-progress-v1", JSON.stringify({ steps: chainProgressState }));
            if (!persistProgressTracking()) throw new Error("Progress tracking storage is unavailable.");
            applyApprovedStepToWorkoutPlan(chosenChainId, chosenStep);
            saveWorkouts();
            approve.textContent = complete ? "HOBETU ✓" : "ATZERA EGIN DA ✓";
            approve.disabled = true;
            stay.disabled = true;
            detail.textContent = `${complete ? "HURRENGO MAILA" : "AURREKO MAILA"} · ${chosenStep.exercise.replace(/_/g, " ")} · ${displayProgressionPrescription(chosenStep.prescription)}`;
            moveReviewedProgressionDown(item);
          } catch (error) {
            chainProgressState[chosenChainId] = previous;
            progressTrackingState = progressSnapshot;
            detail.textContent = "Could not save this step. Check browser storage and try again.";
          }
        });
        actions.append(approve);
      } else {
        stay.classList.add("is-emphasized");
      }
      item.append(title, outcome, nextStep, detail, actions);
      return item;
    }));
  }
  for (const proposal of loadProposals) {
    const item = document.createElement("article");
    item.className = "post-progression-card";
    const title = document.createElement("h3");
    title.textContent = proposal.logged.exerciseName;
    const detail = document.createElement("p");
    detail.className = "post-progression-detail";
    const complete = isExerciseGoalMet(proposal.logged);
    const chosenLoad = complete
      ? proposal.nextLoad
      : Math.max(0, proposal.currentLoad - proposal.planExercise.load.incrementKg);
    const canChangeLoad = chosenLoad !== proposal.currentLoad;
    const outcome = document.createElement("span");
    outcome.className = `exercise-target-status ${complete ? "is-met" : "is-not-met"}`;
    outcome.textContent = complete ? "TARGET MET ✓" : "TARGET NOT MET";
    detail.textContent = complete && canChangeLoad
      ? `SUGGESTED · Goal met at ${proposal.currentLoad} kg. Plan criteria met; suggested next load: ${proposal.nextLoad} kg.`
      : `Current load: ${proposal.currentLoad} kg. ${canChangeLoad ? (complete ? "Maximum load reached; no increase is available." : "Target not met; choose a lower load for the next session.") : "No lower load is available."}`;
    const actions = document.createElement("div");
    actions.className = "post-progression-actions";
    const stay = document.createElement("button");
    stay.type = "button";
    stay.className = "progression-stay-button";
    stay.textContent = "GERATU";
    stay.addEventListener("click", () => {
      if (!saveLoadDecision(proposal.planExercise, workout, proposal.currentLoad)) return;
      proposal.logged.progressionDecision = "stay";
      proposal.logged.progressionLoadKg = proposal.currentLoad;
      saveWorkouts();
      stay.textContent = "GERATU ✓";
      stay.disabled = true;
      item.querySelector(".progression-approve-button")?.setAttribute("disabled", "");
      moveReviewedProgressionDown(item);
    });
    actions.append(stay);
    if (canChangeLoad) {
      const approve = document.createElement("button");
      approve.type = "button";
      approve.className = "progression-approve-button";
      approve.textContent = complete
        ? `HOBETU +${chosenLoad - proposal.currentLoad} KG`
        : `ATZERA EGIN −${proposal.currentLoad - chosenLoad} KG`;
      approve.addEventListener("click", () => {
        if (!saveLoadDecision(proposal.planExercise, workout, chosenLoad)) return;
        proposal.logged.progressionDecision = complete ? "improve" : "go_back";
        proposal.logged.progressionLoadKg = chosenLoad;
        saveWorkouts();
        approve.textContent = complete ? "HOBETU ✓" : "ATZERA EGIN DA ✓";
        approve.disabled = true;
        stay.disabled = true;
        renderTypeDetail();
        detail.textContent = `${complete ? "Next session target" : "Lowered next session target"}: ${chosenLoad} kg.`;
        moveReviewedProgressionDown(item);
      });
      actions.append(approve);
    } else {
      stay.classList.add("is-emphasized");
    }
    item.append(title, outcome, detail, actions);
    progressionList.append(item);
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
  if (isWorkoutPartial(workout)) {
    const status = document.createElement("span");
    status.className = "workout-partial-status";
    const required = new Set(workout.sessionExerciseIndexes || []);
    const completed = new Set(workout.completedExerciseIndexes || []);
    const skipped = new Set(workout.skippedExerciseIndexes || []);
    const completedCount = [...required].filter((index) => completed.has(index)).length;
    const skippedCount = [...required].filter((index) => skipped.has(index)).length;
    status.textContent = Number.isInteger(workout.sessionExerciseCount)
      ? `SAIO PARTZIALA · ${completedCount}/${workout.sessionExerciseCount} ARIKETA ERREGISTRATUTA${skippedCount ? ` · ${skippedCount} BAZTERTUTA` : ""}`
      : (workout.skippedExerciseIndexes?.length ? `SAIO PARTZIALA · ${workout.skippedExerciseIndexes.length} ARIKETA BAZTERTUTA` : "SAIO PARTZIALA · MULTZORIK EZ DA ERREGISTRATU");
    meta.append(status);
  }
  const exerciseHistory = createExerciseHistory(workout);
  if (exerciseHistory) main.append(exerciseHistory);

  const actions = document.createElement("div");
  actions.className = "workout-item-actions";
  const edit = document.createElement("button");
  edit.className = "workout-edit-button";
  edit.type = "button";
  edit.textContent = "ALDATU";
  edit.setAttribute("aria-label", `Edit ${typeLabels[workout.type]} training from ${formatDate(workout.date)}`);
  edit.addEventListener("click", () => showWorkoutEdit(workout));
  actions.append(edit);
  const reopen = document.createElement("button");
  reopen.className = "workout-edit-button";
  reopen.type = "button";
  reopen.textContent = "REOPEN";
  reopen.setAttribute("aria-label", `Reopen ${typeLabels[workout.type]} training from ${formatDate(workout.date)}`);
  reopen.addEventListener("click", () => {
    try {
      localStorage.setItem("training-log-reopen-workout-v1", workout.id);
      window.location.href = "./log.html?review=1";
    } catch (error) {
      console.error("Could not reopen the saved training recap.", error);
    }
  });
  actions.append(reopen);
  const remove = document.createElement("button");
  remove.className = "delete-button";
  remove.type = "button";
  remove.setAttribute("aria-label", `Ezabatu ${typeLabels[workout.type]} entrenamendua (${formatDate(workout.date)})`);
  remove.textContent = "×";
  remove.addEventListener("click", () => {
    const previousWorkouts = workouts;
    workouts = workouts.filter((entry) => entry.id !== workout.id);
    if (saveWorkouts()) {
      if (workout.trackingSessionLogId && progressTrackingState?.seed?.session_log) {
        progressTrackingState.seed.session_log = progressTrackingState.seed.session_log.filter((entry) => entry.id !== workout.trackingSessionLogId);
        progressTrackingState.seed.set_log = (progressTrackingState.seed.set_log || []).filter((entry) => entry.session_log_id !== workout.trackingSessionLogId);
        persistProgressTracking();
      }
      renderTypeDetail();
      render();
    }
    else workouts = previousWorkouts;
  });

  actions.append(remove);
  item.append(symbol, main, actions);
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
  renderTrainingTrends();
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
      (input.dataset.exerciseTouched !== "true" && exerciseDoneDrafts.get(`${sessionId}:${input.dataset.exerciseIndex}`) !== true)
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
      event.target.dataset.deltaEdited = "true";
      updateExerciseSetDelta(event.target);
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
    persistWorkoutDraft();
  });

  form.addEventListener("change", (event) => {
    if (event.target.matches(".exercise-set-input")) {
      event.target.dataset.deltaEdited = "true";
      updateExerciseSetDelta(event.target);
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
    persistWorkoutDraft();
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
        const sessionEntries = getSessionExerciseEntries(session);
        workout.sessionExerciseIndexes = sessionEntries.flatMap((entry, index) =>
          !entry.exercise.optional && entry.block.name.toLocaleLowerCase() !== "optional" ? [index] : []
        );
        workout.sessionExerciseCount = workout.sessionExerciseIndexes.length;
        workout.completedExerciseIndexes = workout.sessionExerciseIndexes.filter((index) => {
          const entry = sessionEntries[index];
          const logged = workout.exercises.some((exercise) => exercise.exerciseKey === exerciseKey(entry.exercise.name, index));
          return logged || exerciseDoneDrafts.get(`${sessionId}:${index}`) === true;
        });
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
      workout.trackingSessionLogId = recordWorkoutInProgressTracking(workout);
      saveWorkouts();
      expandedWorkoutId = workout.id;
      form.reset();
      form.elements.type.value = type;
      exerciseDrafts.clear();
      exerciseDoneDrafts.clear();
      exerciseSkippedDrafts.clear();
      exerciseLoadDrafts.clear();
      localStorage.removeItem(WORKOUT_DRAFT_KEY);
      const draftStatus = document.querySelector("#workout-draft-status");
      if (draftStatus) draftStatus.hidden = true;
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

document.querySelectorAll("[data-close-workout-edit]").forEach((button) => {
  button.addEventListener("click", () => workoutEditDialog?.close());
});

workoutEditForm?.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const group = button.closest("[data-edit-exercise-group]");
  if (button.matches("[data-add-edit-exercise]")) {
    const picker = workoutEditFields.querySelector("[data-edit-exercise-picker]");
    const item = exerciseCatalog.find((entry) => entry.id === picker?.value);
    if (!item) return;
    const index = workoutEditFields.querySelectorAll("[data-edit-exercise-group]").length;
    const group = document.createElement("fieldset");
    group.className = "workout-edit-exercise";
    group.dataset.editExerciseGroup = "true";
    group.dataset.exerciseId = item.id;
    group.dataset.exerciseIndex = "-1";
    const legend = document.createElement("legend");
    legend.textContent = `ARIKETA ${index + 1}`;
    const nameLabel = document.createElement("label");
    nameLabel.className = "workout-edit-field";
    nameLabel.textContent = "IZENA";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.required = true;
    nameInput.maxLength = 120;
    nameInput.value = item.name;
    nameInput.dataset.editExerciseName = "true";
    nameLabel.append(nameInput);
    const prescriptionLabel = document.createElement("label");
    prescriptionLabel.className = "workout-edit-field";
    prescriptionLabel.textContent = "HELBURUA";
    const prescriptionInput = document.createElement("input");
    prescriptionInput.type = "text";
    prescriptionInput.required = true;
    prescriptionInput.maxLength = 160;
    prescriptionInput.value = item.prescription || "3 x 8 reps";
    prescriptionInput.dataset.editPrescription = "true";
    prescriptionLabel.append(prescriptionInput);
    const loadLabel = document.createElement("label");
    loadLabel.className = "workout-edit-field";
    loadLabel.textContent = "PISUA · KG";
    const loadInput = document.createElement("input");
    loadInput.type = "number";
    loadInput.min = "0";
    loadInput.step = "0.1";
    loadInput.dataset.editLoad = "true";
    loadLabel.append(loadInput);
    const list = document.createElement("div");
    list.className = "workout-edit-set-list";
    appendEditSet(list, { setIndex: 1, reps: 0 }, "reps");
    const actions = document.createElement("div");
    actions.className = "workout-edit-exercise-actions";
    const addSet = document.createElement("button");
    addSet.type = "button";
    addSet.className = "progression-later-button";
    addSet.dataset.addEditSet = "true";
    addSet.textContent = "+ MULTZOA";
    const removeExercise = document.createElement("button");
    removeExercise.type = "button";
    removeExercise.className = "progression-later-button";
    removeExercise.dataset.removeEditExercise = "true";
    removeExercise.textContent = "KENDU ARIKETA";
    actions.append(addSet, removeExercise);
    group.append(legend, nameLabel, prescriptionLabel, loadLabel, list, actions);
    workoutEditFields.querySelector(".workout-edit-exercise-groups")?.append(group);
    picker.value = "";
  } else if (button.matches("[data-remove-edit-exercise]")) {
    group?.remove();
  } else if (button.matches("[data-add-edit-set]")) {
    const list = group?.querySelector("[data-edit-set-list]");
    const metric = list?.querySelector("[data-edit-set-metric]")?.dataset.editSetMetric || "reps";
    appendEditSet(list, { setIndex: list.querySelectorAll(".workout-edit-set-row").length + 1, [metric]: 0 }, metric);
  } else if (button.matches("[data-remove-edit-set]")) {
    const list = button.closest("[data-edit-set-list]");
    if (list?.querySelectorAll(".workout-edit-set-row").length > 1) button.closest(".workout-edit-set-row")?.remove();
  }
});

workoutEditForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!workoutEditForm.reportValidity()) return;
  const workout = workouts.find((entry) => entry.id === editingWorkoutId);
  if (!workout) return workoutEditDialog?.close();
  const data = new FormData(workoutEditForm);
  const date = String(data.get("date") || "");
  const duration = Number(data.get("duration"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(duration) || duration <= 0) return;
  const previous = JSON.parse(JSON.stringify(workout));
  workout.date = date;
  workout.duration = duration;
  workout.notes = String(data.get("notes") || "").trim();
  if (data.has("sessionName")) workout.sessionName = String(data.get("sessionName") || "").trim();
  if (data.has("detail")) workout.detail = String(data.get("detail") || "").trim();
  if (data.has("runOptionName")) workout.runOptionName = String(data.get("runOptionName") || "").trim();
  if (data.has("targetPrescription")) workout.targetPrescription = String(data.get("targetPrescription") || "").trim();
  if (workout.type === "running") {
    const distance = String(data.get("distance") || "").trim();
    workout.distance = distance ? Number(distance) : undefined;
  }
  const editedExercises = [];
  for (const [index, group] of [...workoutEditFields.querySelectorAll("[data-edit-exercise-group]")].entries()) {
    const name = group.querySelector("[data-edit-exercise-name]")?.value.trim();
    const prescription = group.querySelector("[data-edit-prescription]")?.value.trim();
    const original = previous.exercises?.[Number(group.dataset.exerciseIndex)];
    const exercise = original ? JSON.parse(JSON.stringify(original)) : {
      exerciseKey: exerciseKey(name || "exercise", index),
      exerciseName: name || "",
      prescription: prescription || "",
      sets: [],
    };
    exercise.exerciseName = name;
    exercise.prescription = prescription;
    if (Number(group.dataset.exerciseIndex) < 0 || name !== original?.exerciseName) exercise.exerciseKey = exerciseKey(name, index);
    const loadValue = group.querySelector("[data-edit-load]")?.value.trim() || "";
    if (loadValue) exercise.loadKg = Number(loadValue);
    else delete exercise.loadKg;
    const rows = [...group.querySelectorAll(".workout-edit-set-row")];
    const sets = [];
    for (const [setIndex, row] of rows.entries()) {
      const input = row.querySelector("[data-edit-set-metric]");
      const value = Number(input?.value);
      const metric = input?.dataset.editSetMetric;
      if (!Number.isFinite(value) || value < 0 || (metric === "reps" && !Number.isInteger(value))) {
        const error = document.querySelector("#workout-edit-error");
        error.textContent = "Errepikapenak zenbaki oso positiboak izan behar dira; denborak eta distantziak zero edo handiagoak.";
        error.hidden = false;
        return;
      }
      sets.push({ setIndex: setIndex + 1, [metric]: value });
    }
    exercise.sets = sets;
    if (!sets.length) exercise.goalAchieved = true;
    else delete exercise.goalAchieved;
    editedExercises.push(exercise);
  }
  workout.exercises = editedExercises;
  if (workout.sessionId && workout.sessionId !== "custom" && workout.type !== "running") {
    const keptSkipped = (workout.skippedExerciseIndexes || []).length;
    workout.sessionExerciseCount = editedExercises.length + keptSkipped;
    workout.sessionExerciseIndexes = Array.from({ length: workout.sessionExerciseCount }, (_, index) => index);
    workout.completedExerciseIndexes = Array.from({ length: editedExercises.length }, (_, index) => index);
    workout.skippedExerciseIndexes = Array.from({ length: keptSkipped }, (_, index) => editedExercises.length + index);
  }
  if (saveWorkouts()) {
    updateTrackedWorkout(workout, previous);
    saveWorkouts();
    render();
    workoutEditDialog?.close();
  } else {
    Object.assign(workout, previous);
    const error = document.querySelector("#workout-edit-error");
    error.textContent = "Ezin izan dira aldaketak gorde. Saiatu berriro.";
    error.hidden = false;
  }
});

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

document.querySelector("#post-workout-edit")?.addEventListener("click", () => {
  const dialog = document.querySelector("#post-workout-dialog");
  const workout = workouts.find((entry) => entry.id === dialog?.dataset.workoutId);
  if (!workout) return;
  dialog.close?.();
  showWorkoutEdit(workout);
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
    const savedLoads = JSON.parse(localStorage.getItem(LOAD_PROGRESSION_KEY) || "{}");
    if (savedLoads && typeof savedLoads === "object" && !Array.isArray(savedLoads)) loadProgressState = savedLoads;
  } catch (error) {
    console.warn("Could not load approved load progressions.", error);
  }
  try {
    const [planResponse, progressionResponse, trackingResponse, prerequisiteResponse, libraryResponse] = await Promise.all([
      fetch("./training_plan.json"),
      fetch("./progressions.json"),
      fetch("./progress_tracking.json"),
      fetch("./skills-data.json"),
      fetch("./exercise_library.json"),
    ]);
    if (!planResponse.ok) throw new Error(`Could not load training plan (${planResponse.status}).`);
    if (!progressionResponse.ok) throw new Error(`Could not load progression chains (${progressionResponse.status}).`);
    if (!trackingResponse.ok) throw new Error(`Could not load progress tracking (${trackingResponse.status}).`);
    if (!libraryResponse.ok) throw new Error(`Could not load the exercise library (${libraryResponse.status}).`);
    const [sourcePlan, progressions, tracking, prerequisiteData, library] = await Promise.all([
      planResponse.json(), progressionResponse.json(), trackingResponse.json(), prerequisiteResponse.json(), libraryResponse.json(),
    ]);
    exerciseCatalog = library.exercises || [];
    prerequisiteSkillCatalog = new Map((prerequisiteData.skills || []).map((skill) => [skill.id, skill]));
    loadChainProgressState(progressions, tracking);
    const plan = normalizeUpdatedTrainingPlan(sourcePlan);
    if (!isValidTrainingPlan(plan)) throw new Error("Training plan data has an invalid shape.");
    trainingPlan = loadCustomPlanOverrides(plan);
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
  restoreWorkoutDraft();
  renderTypeDetail();
  render();
  try {
    const reopenId = localStorage.getItem("training-log-reopen-workout-v1");
    if (reopenId && new URLSearchParams(window.location.search).has("review")) {
      localStorage.removeItem("training-log-reopen-workout-v1");
      const workout = workouts.find((entry) => entry.id === reopenId);
      if (workout) {
        document.querySelector("#post-workout-dialog").dataset.workoutId = workout.id;
        renderPostWorkoutSummary(workout);
      }
    }
  } catch (error) {
    console.warn("Could not reopen the saved workout recap.", error);
  }
  if (!progressTrackingState?.seed?.prerequisite_review) {
    const showPrerequisites = () => openPrerequisiteReview(false);
    if (progressionDialog?.open) progressionDialog.addEventListener("close", showPrerequisites, { once: true });
    else if (document.querySelector("#post-workout-dialog")?.open) {
      document.querySelector("#post-workout-dialog").addEventListener("close", showPrerequisites, { once: true });
    } else showPrerequisites();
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

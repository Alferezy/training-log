const {
  buildSummary,
  confirmPlacement,
  libraryById,
  nextPlacementSession,
  placeNoTestChains,
  runChainTest,
  stepIndex,
} = globalThis.PlacementLogic || {};

const TRACKING_KEY = "training-log-progress-tracking-v2";
const LEGACY_PROGRESS_KEY = "training-log-chain-progress-v1";
const DATA_FILES = ["./placement_tests.json", "./progressions.json", "./exercise_library.json", "./progress_tracking.json"];
const picker = document.querySelector("#placement-session-picker");
const sessionGrid = document.querySelector("#placement-session-grid");
const sessionCount = document.querySelector("#placement-session-count");
const workspace = document.querySelector("#placement-workspace");
const errorBox = document.querySelector("#placement-error");
const successBox = document.querySelector("#placement-success");
const loadingBox = document.querySelector("#placement-loading");
let placement;
let progressions;
let library;
let libById;
let tracking;
let selectedSession = null;
let testResults = {};
let flexibilityValues = {};
let overrides = {};
let isReviewing = false;

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dateToday = () => new Date().toISOString().slice(0, 10);
const stateRows = () => tracking?.seed?.chain_progress || [];

async function loadData() {
  await (window.TRAINING_CLOUD_READY || Promise.resolve());
  if (!buildSummary || !confirmPlacement || !runChainTest) {
    throw new Error("Kokapen-proben logika ezin izan da kargatu.");
  }
  const [p, g, l, t] = await Promise.all(DATA_FILES.map(async (file) => {
    const response = await fetch(file, { cache: "no-store" });
    if (!response.ok) throw new Error(`Ezin izan da ${file} fitxategia irakurri.`);
    return response.json();
  }));
  placement = p;
  progressions = g;
  library = l;
  libById = libraryById(library);
  try {
    const saved = JSON.parse(localStorage.getItem(TRACKING_KEY) || "null");
    tracking = saved?.seed ? saved : JSON.parse(JSON.stringify(t));
  } catch (error) {
    console.warn("Could not load stored progress; using the included seed.", error);
    tracking = JSON.parse(JSON.stringify(t));
  }
  tracking.seed.placement_log ||= [];
  tracking.seed.flexibility_log ||= [];
  tracking.seed.retest ||= [];
  tracking.seed.chain_progress ||= [];
  sessionCount.textContent = `${Object.keys(placement.placement_sessions).length} SAIO`;
  loadingBox.hidden = true;
  renderSessions();
}

function currentProgressMap() {
  const map = new Map(stateRows().map((entry) => [entry.chain_id, entry]));
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_PROGRESS_KEY) || "{}");
    for (const [cid, stepId] of Object.entries(legacy.steps || {})) if (!map.has(cid)) map.set(cid, { chain_id: cid, current_step_id: stepId, confirmed: false });
  } catch { /* use the progress tracking seed */ }
  return [...map.values()];
}

function getDefaultNext() {
  const logs = tracking.seed.placement_log || [];
  const done = [...new Set(logs.map((entry) => entry.placement_session_id))];
  return nextPlacementSession({ placement, chainProgress: currentProgressMap(), doneSessions: done });
}

function renderSessions() {
  const recommended = getDefaultNext()?.session_id;
  sessionGrid.innerHTML = Object.entries(placement.placement_sessions).map(([id, session], index) => {
    const measuredCount = new Set([...(session.tests || []), ...(session.skip_if_placed || [])]).size;
    const tested = (tracking.seed.placement_log || []).some((entry) => entry.placement_session_id === id);
    const location = session.location === "home" ? "ETXEAN" : session.location === "park" ? "KANPOAN" : session.location === "outdoors" ? "KANPOAN" : "MUGIKORTASUNA";
    const countLabel = session.flexibility_measures?.length ? `${session.flexibility_measures.length} NEURKETA` : `${measuredCount} PROGRESIO`;
    return `<button type="button" class="placement-session-card ${id === recommended ? "is-recommended" : ""}" data-session="${escapeHTML(id)}">
      <span class="placement-session-card-top"><span>${String(index + 1).padStart(2, "0")} / ${escapeHTML(location)}</span><span>${tested ? "ERREPIKATU ↻" : id === recommended ? "HURRENGOA" : escapeHTML(session.duration_min ? `${session.duration_min} MIN` : "")}</span></span>
      <strong>${escapeHTML(session.name)}</strong><small>${escapeHTML(countLabel)}${session.replaces_first_run_of ? ` · ${escapeHTML(session.replaces_first_run_of.replaceAll("_", " "))}` : ""}</small>
      <span class="placement-session-card-arrow" aria-hidden="true">↗</span>
    </button>`;
  }).join("");
  sessionGrid.querySelectorAll("[data-session]").forEach((button) => button.addEventListener("click", () => openSession(button.dataset.session)));
}

function buildContext(sessionId, results = testResults) {
  const session = placement.placement_sessions[sessionId];
  const bases = currentProgressMap();
  const partial = buildSummary({ placement, progressions, library, chainProgress: bases, sessionId, results });
  const newByChain = Object.fromEntries(partial.rows.filter((row) => row.picked).map((row) => [row.chain_id, row.picked.step_id]));
  return {
    conditions: session.conditions || [],
    placedIndex(cid) {
      if (newByChain[cid]) return stepIndex(progressions.chains, newByChain[cid]);
      const current = bases.find((entry) => entry.chain_id === cid);
      return current?.current_step_id ? stepIndex(progressions.chains, current.current_step_id) : null;
    },
  };
}

function currentRun(test, chainId) {
  const response = testResults[chainId] || { nodes: {} };
  if (response.pain) return { status: "pain" };
  return runChainTest(test, response.nodes, buildContext(selectedSession, testResults));
}

function nodeMetricLabel(metric) {
  return ({ best_hold_s: "BEST HOLD (S) · GEHIENEKOA HOBE", best_free_hold_s: "HORMARIK GABEKO HOLD (S)", max_reps: "ERREPIKAPENAK", heaviest_load_kg_for_5_reps: "KARGA GARBIA 5 ERREPIKAPENETAN (KG)", best_time_s: "DENBORA (S) · TXIKIAGOA HOBE", best_distance_cm: "DISTANTZIA (CM)" })[metric] || metric;
}

function nodeInputMarkup(chainId, nodeId, node) {
  const saved = testResults[chainId]?.nodes?.[nodeId];
  const attempts = node.attempts || 1;
  const values = Array.isArray(saved) ? saved : saved === undefined ? [] : [saved];
  const attemptFields = Array.from({ length: attempts }, (_, index) => `<label>${attempts > 1 ? `SAIAKERA ${index + 1}` : "EMAITZA"}<input type="number" step="any" min="${node.metric === "best_time_s" ? "0.01" : "0"}" inputmode="decimal" name="attempt-${index}" value="${values[index] ?? ""}" required aria-label="${escapeHTML(nodeMetricLabel(node.metric))}, ${index + 1}. saiakera"></label>`).join("");
  const protocol = (node.protocol || []).map((line) => `<li>${escapeHTML(line)}</li>`).join("");
  return `<div class="placement-node"><h4>${escapeHTML(libById[node.exercise]?.name || node.exercise)}</h4><ol class="placement-protocol">${protocol}</ol><p class="placement-result-meta"><strong>${escapeHTML(nodeMetricLabel(node.metric))}</strong>${node.cap != null ? ` · MUGA SEGURUA: ${node.cap} ${escapeHTML(node.unit)}` : ""}${node.rest_s ? ` · ATSEDENA: ${Math.round(node.rest_s / 60)} MIN` : ""}</p>
    <form class="placement-node-form" data-chain="${escapeHTML(chainId)}" data-node="${escapeHTML(nodeId)}"><div class="placement-attempts">${attemptFields}</div><button class="placement-node-save" type="submit">${saved !== undefined ? "EMAITZA EGUNERATU" : "EMAITZA GORDE"}</button></form></div>`;
}

function progressStatusForChain(cid) {
  const row = currentProgressMap().find((entry) => entry.chain_id === cid);
  return row ? `${row.confirmed ? "BAIEZTATUA" : "AURREIKUSPENA"} · ${row.current_step_id}` : "ORAINDIK EZ DA KOKATU";
}

function renderSession() {
  if (!selectedSession || isReviewing) return;
  const session = placement.placement_sessions[selectedSession];
  const chainIds = [...new Set([...(session.tests || []), ...(session.skip_if_placed || []).filter((cid) => currentProgressMap().find((r) => r.chain_id === cid)?.confirmed !== true)])];
  const testCards = chainIds.map((cid) => {
    const test = placement.tests[cid];
    const out = currentRun(test, cid);
    const chain = progressions.chains[cid];
    const done = out.status === "done";
    const blocked = out.status === "blocked";
    const status = done ? "AMAITUTA" : blocked ? "AURREBALDINTZA" : out.status === "pain" ? "MINA · GELDITUTA" : "PROBA EGIN";
    let activeNode = out.status === "needs_input" ? nodeInputMarkup(cid, out.node_id, out.node) : "";
    if (out.status === "pain") activeNode = `<p class="placement-result-warning">Uneko progresioa mantenduko da; ez da proba honetatik emaitzarik gordeko.</p>`;
    if (blocked) activeNode = `<p class="placement-result-warning">${escapeHTML(progressions.chains[out.needs_chain]?.name || out.needs_chain)} proba eta kokapena behar dira lehenik.</p>`;
    const result = done ? `<p class="placement-node-done">Emaitza: <strong>${escapeHTML(out.trace.map((item) => `${libById[item.exercise]?.name || item.exercise}: ${item.value} ${item.unit}`).join(" → ") || "baldintzaren arabera")}</strong></p>` : "";
    return `<article class="placement-test-card" data-status="${escapeHTML(out.status)}"><div class="placement-test-card-heading"><div><h3>${escapeHTML(chain.name)}</h3><p>${escapeHTML(progressStatusForChain(cid))}</p></div><span class="placement-status ${done ? "is-done" : blocked ? "is-blocked" : ""}">${escapeHTML(status)}</span></div>${activeNode}${result}<label class="placement-pain"><input type="checkbox" data-pain="${escapeHTML(cid)}" ${testResults[cid]?.pain ? "checked" : ""}><span>Gelditu proba artikulazio edo tendoi-mina badut (4/10 edo gehiago).</span></label></article>`;
  }).join("");

  const flex = (session.flexibility_measures || []).map((item) => `<div class="placement-flex-field"><label>${escapeHTML(item.measure.replaceAll("_", " ").toUpperCase())}<input type="number" step="any" inputmode="decimal" data-flex="${escapeHTML(item.measure)}" value="${flexibilityValues[item.measure] ?? ""}" placeholder="${item.measure.endsWith("_cm") ? "cm" : "s"}"></label><p class="placement-result-meta">${escapeHTML(item.how)}</p></div>`).join("");
  const testReady = chainIds.some((cid) => currentRun(placement.tests[cid], cid).status === "done");
  const recordOnlySession = session.tests?.length && session.tests.every((cid) => placement.tests[cid]?.record_only);
  const flexReady = flex.length > 0 && (selectedSession !== "test_sunday_mobility" || Object.keys(flexibilityValues).length === flex.length);
  const canContinue = testReady || flexReady || (recordOnlySession && session.tests.every((cid) => currentRun(placement.tests[cid], cid).status === "done"));
  const caution = placement.meta?.safety_rules || [];

  workspace.hidden = false;
  picker.hidden = true;
  workspace.innerHTML = `<div class="placement-toolbar"><div><p class="eyebrow">${escapeHTML((session.location || "home").toUpperCase())} · ${session.duration_min ? `${session.duration_min} MIN` : "NEURKETA"}</p><h2>${escapeHTML(session.name)}</h2></div><button class="placement-back" type="button" data-action="back">← SAIOEN ZERRENDA</button></div>
    <p class="placement-muted">${escapeHTML(session.note || placement.meta?.purpose || "Egin protokoloa, sartu emaitzak, eta berrikusi proposatutako mailak gorde aurretik.")}</p>
    <div class="placement-session-summary">${(session.warmup || []).map((item) => `<span class="placement-chip">${escapeHTML(item)}</span>`).join("")}</div>
    ${caution.length ? `<div class="placement-rules"><strong>SEGURTASUNA</strong><ul>${caution.map((rule) => `<li>${escapeHTML(rule)}</li>`).join("")}</ul></div>` : ""}
    ${session.tests?.length || session.skip_if_placed?.length ? `<div class="placement-test-list">${testCards || `<p class="placement-empty">Ez dago kokatzeko beste probarik saio honetan; kokatutako progresioak eguneratu nahi badituzu, errepikatu saioa edo aukeratu beste bat.</p>`}</div>` : ""}
    ${flex ? `<div class="placement-flex-grid">${flex}</div>` : ""}
    <div class="placement-actions"><button class="submit-button" type="button" data-action="review" ${canContinue ? "" : "disabled"}>EMAITZAK BERRIKUSI <span aria-hidden="true">↗</span></button><button class="placement-secondary-action" type="button" data-action="discard">UTZI</button></div>`;
  bindSessionEvents();
}

function bindSessionEvents() {
  workspace.querySelector("[data-action='back']")?.addEventListener("click", backToSessions);
  workspace.querySelector("[data-action='discard']")?.addEventListener("click", backToSessions);
  workspace.querySelector("[data-action='review']")?.addEventListener("click", openReview);
  workspace.querySelectorAll(".placement-node-form").forEach((form) => form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const chainId = form.dataset.chain;
    const nodeId = form.dataset.node;
    const values = [...data.values()].map(Number);
    if (values.some((value) => !Number.isFinite(value))) return;
    testResults[chainId] ||= { nodes: {} };
    testResults[chainId].nodes[nodeId] = values.length === 1 ? values[0] : values;
    testResults[chainId].pain = false;
    renderSession();
  }));
  workspace.querySelectorAll("[data-pain]").forEach((input) => input.addEventListener("change", () => {
    testResults[input.dataset.pain] ||= { nodes: {} };
    testResults[input.dataset.pain].pain = input.checked;
    renderSession();
  }));
  workspace.querySelectorAll("[data-flex]").forEach((input) => input.addEventListener("input", () => {
    if (input.value.trim() === "") delete flexibilityValues[input.dataset.flex];
    else if (Number.isFinite(Number(input.value))) flexibilityValues[input.dataset.flex] = Number(input.value);
    const review = workspace.querySelector("[data-action='review']");
    if (review && selectedSession === "test_sunday_mobility") review.disabled = Object.keys(flexibilityValues).length === 0;
  }));
}

function openSession(sessionId) {
  selectedSession = sessionId;
  testResults = {};
  flexibilityValues = {};
  overrides = {};
  isReviewing = false;
  errorBox.hidden = true;
  successBox.hidden = true;
  renderSession();
  workspace.scrollIntoView({ behavior: "smooth", block: "start" });
}

function statusLabel(status) {
  return ({ ready: "MAILA PROPOSATUTA", skipped_condition: "BALDINTZAK ZEHAZTUTA", needs_input: "PROBA OSATU GABE", blocked: "AURREBALDINTZA", flagged: "MINAGATIK GELDITU DA" })[status] || status;
}

function summaryForSession() {
  return buildSummary({ placement, progressions, library, chainProgress: currentProgressMap(), sessionId: selectedSession, results: testResults, overrides });
}

function renderReview() {
  isReviewing = true;
  let summary;
  try { summary = summaryForSession(); }
  catch (error) { showError(error); isReviewing = false; return renderSession(); }
  const rows = summary.rows.map((row) => {
    const alternatives = row.alternatives.map((step) => `<option value="${escapeHTML(step.step_id)}" ${step.step_id === row.picked?.step_id ? "selected" : ""}>${step.index}. maila — ${escapeHTML(step.text)}</option>`).join("");
    const picked = row.picked ? `<label class="placement-result-meta" for="step-${escapeHTML(row.chain_id)}">BAIEZTATZEAN ERABILIKO DEN ABIAPUNTUA<select id="step-${escapeHTML(row.chain_id)}" class="placement-step-select" data-override="${escapeHTML(row.chain_id)}">${alternatives}</select></label>` : "";
    const previous = row.previous ? `Aurrekoa: ${escapeHTML(row.previous.text)}` : "Oraindik kokatu gabe";
    const placementText = row.picked ? row.picked.text.replace(libById[progressions.chains[row.chain_id]?.steps.find((step) => step.id === row.picked.step_id)?.exercise]?.name || "\u0000", `${progressions.chains[row.chain_id]?.name || row.chain_name} — hurrengo maila`) : "";
    return `<article class="placement-result-row" data-state="${escapeHTML(row.status)}"><div class="placement-result-top"><strong>${escapeHTML(row.chain_name)}</strong><span class="placement-status ${row.status === "ready" ? "is-done" : ""}">${escapeHTML(statusLabel(row.status))}</span></div><p class="placement-result-meta">${escapeHTML(previous)}${row.measured ? `<br>Neurtutakoa: ${escapeHTML(row.measured)}` : ""}${row.picked ? `<br><strong>Hurrengo entrenamenduetan: ${escapeHTML(placementText)}</strong>` : ""}${row.notes.map((note) => `<br>${escapeHTML(note)}`).join("")}</p>${picked}${row.warnings.map((warning) => `<p class="placement-result-warning">${escapeHTML(warning)}</p>`).join("")}</article>`;
  }).join("");
  const flexibilityResult = Object.entries(flexibilityValues).map(([measure, value]) => `<article class="placement-result-row"><div class="placement-result-top"><strong>${escapeHTML(measure.replaceAll("_", " "))}</strong><span class="placement-status is-done">ERREGISTRATUKO DA</span></div><p class="placement-result-meta">Neurketa: ${value} ${measure.endsWith("_cm") ? "cm" : "s"}</p></article>`).join("");
  const recordOnlyReady = placement.placement_sessions[selectedSession]?.tests?.length > 0
    && placement.placement_sessions[selectedSession].tests.every((cid) => placement.tests[cid]?.record_only && summary.rows.some((row) => row.chain_id === cid && row.status === "ready"));
  const canConfirm = summary.can_confirm || recordOnlyReady || (selectedSession === "test_sunday_mobility" && Object.keys(flexibilityValues).length > 0);
  const totalReady = summary.counts.ready + summary.counts.skipped_condition;
  workspace.innerHTML = `<div class="placement-toolbar"><div><p class="eyebrow">BAIEZTATU BAINO LEHEN</p><h2>${escapeHTML(summary.session_name)} · emaitzen laburpena</h2></div><button class="placement-back" type="button" data-action="edit">← EMAITZAK ALDATU</button></div><p class="placement-muted">Proposamenak ez dira gordetzen baieztatu arte. Maila bakoitza eskuz alda dezakezu.</p>
    <div class="placement-result-counts"><span>${totalReady} MAILA EGUNERATZEKO PREST</span><span>${summary.counts.needs_input} PROBA OSATU GABE</span><span>${summary.counts.blocked} AURREBALDINTZA</span><span>${summary.counts.flagged} MINAGATIK GELDITUTA</span></div>
    <div class="placement-result-list">${rows || `<p class="placement-empty">Saio honek neurketa osagarririk ez du.</p>`}${flexibilityResult}</div>
    <div class="placement-actions"><button class="submit-button" type="button" data-action="confirm" ${canConfirm ? "" : "disabled"}>MAILAK ETA NEURKETAK GORDE <span aria-hidden="true">↗</span></button><button class="placement-secondary-action" type="button" data-action="edit">ITZULI EMAITZETARA</button></div>`;
  workspace.querySelectorAll("[data-action='edit']").forEach((button) => button.addEventListener("click", () => { isReviewing = false; renderSession(); }));
  workspace.querySelectorAll("[data-override]").forEach((select) => select.addEventListener("change", () => { overrides[select.dataset.override] = select.value; renderReview(); }));
  workspace.querySelector("[data-action='confirm']")?.addEventListener("click", confirmResults);
}

function mergePlacementUpdate(update, date) {
  const seed = tracking.seed;
  let state = seed.chain_progress.find((entry) => entry.chain_id === update.chain_id);
  const step = progressions.chains[update.chain_id]?.steps.find((item) => item.id === update.current_step_id);
  if (!step) return;
  if (!state) {
    state = { chain_id: update.chain_id, status: "in_progress", current_step_id: update.current_step_id, counter: {}, best: {}, confirmed: true, history: [] };
    seed.chain_progress.push(state);
  }
  const from = state.current_step_id || null;
  state.current_step_id = update.current_step_id;
  state.status = (progressions.chains[update.chain_id]?.status === "later" || update.chain_id === "straddle_planche") ? "locked" : "in_progress";
  state.confirmed = true;
  state.counter = update.counter || { unit: step.advance_when.unit, required: step.advance_when.consecutive, clean_count: 0 };
  state.counter.clean_count = 0;
  state.best = update.best || state.best || {};
  state.prescription_overrides = update.prescription_overrides ?? null;
  state.history ||= [];
  state.history.push({ date, from_step_id: from, to_step_id: update.current_step_id, event: "placed", note: update.history_event?.note || "Placement test" });
}

function persistAllProgress() {
  tracking.seed.placement_log ||= [];
  tracking.seed.flexibility_log ||= [];
  const legacy = JSON.parse(localStorage.getItem(LEGACY_PROGRESS_KEY) || "{}");
  legacy.steps ||= {};
  for (const row of tracking.seed.chain_progress) if (row.confirmed && row.current_step_id) legacy.steps[row.chain_id] = row.current_step_id;
  try {
    localStorage.setItem(LEGACY_PROGRESS_KEY, JSON.stringify(legacy));
    localStorage.setItem(TRACKING_KEY, JSON.stringify(tracking));
  } catch (error) {
    throw new Error("Ezin izan dira emaitzak gorde. Egiaztatu nabigatzailearen biltegiratze-lekua.");
  }
}

function confirmResults() {
  let summary;
  try {
    summary = summaryForSession();
    const date = dateToday();
    const patch = confirmPlacement({ summary, progressions, chainProgress: currentProgressMap(), date, flexibility: flexibilityValues });
    for (const update of patch.chain_progress_updates) mergePlacementUpdate(update, date);
    // On the first placement run, initialize only the explicitly no-test warm-up and flexibility chains.
    if (!tracking.seed.placement_log.length) {
      const noTest = placeNoTestChains({ placement, chainProgress: currentProgressMap(), date });
      for (const update of noTest) mergePlacementUpdate(update, date);
    }
    tracking.seed.placement_log.push(...patch.placement_log);
    tracking.seed.flexibility_log.push(...patch.flexibility_log);
    if (Object.keys(patch.retest_patch).length) {
      const previous = tracking.seed.retest.at(-1);
      tracking.seed.retest.push({ id: `placement-${globalThis.crypto?.randomUUID?.() || Date.now()}`, date, week_id: null, results: { ...(previous?.results || {}), ...patch.retest_patch }, notes: `Placement test: ${placement.placement_sessions[selectedSession].name}` });
    }
    persistAllProgress();
    const changed = patch.chain_progress_updates.length;
    errorBox.hidden = true;
    successBox.textContent = changed
      ? `${changed} progresio-maila baieztatu eta gorde dira. Hurrengo entrenamendua maila berri hauetara egokituko da. Zure datuak nabigatzaile honetan geratzen dira.`
      : `Neurketak gorde dira. Emaitza hauek ez dute entrenamendu-maila aldatzen. Zure datuak nabigatzaile honetan geratzen dira.`;
    successBox.hidden = false;
    selectedSession = null;
    isReviewing = false;
    workspace.hidden = true;
    picker.hidden = false;
    renderSessions();
    successBox.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (error) { showError(error); }
}

function openReview() {
  isReviewing = true;
  renderReview();
  workspace.scrollIntoView({ behavior: "smooth", block: "start" });
}

function backToSessions() {
  selectedSession = null;
  isReviewing = false;
  workspace.hidden = true;
  picker.hidden = false;
  renderSessions();
}

function showError(error) {
  console.error(error);
  loadingBox.hidden = true;
  picker.hidden = false;
  sessionGrid.innerHTML = "";
  errorBox.textContent = error?.message || "Ezin izan dira kokapen-emaitzak gorde.";
  errorBox.hidden = false;
}

loadData().catch(showError);

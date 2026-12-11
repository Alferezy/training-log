(function () {
// Browser-compatible classic-script build of placement_logic.mjs.
// placement_logic.mjs
// Framework-free logic for the placement results screen.
// No I/O: pass in the parsed JSON files. Works in Node 18+ and modern browsers.
//
// Flow:
//   1. User enters raw results for a placement session.
//   2. buildSummary(...)     -> view-model for the results screen (nothing is saved yet).
//   3. User reviews, optionally overrides a step, then confirms.
//   4. confirmPlacement(...) -> patches to write to chain_progress, placement_log, retest, flexibility_log.

const TIME_METRICS = new Set(["best_time_s"]); // lower is better

// Which test node feeds which field of retest.results.
const RETEST_MAP = {
  "tuck_planche:tuck": "tuck_planche_hold_s",
  "tuck_planche:adv": "adv_tuck_planche_hold_s",
  "planche_lean:lean10": "planche_lean_hold_s_10cm",
  "l_sit_parallettes:lsit": "l_sit_parallettes_hold_s",
  "l_sit_floor_ladder:floor": "l_sit_floor_hold_s",
  "handstand:free": "freestanding_handstand_s",
  "chest_to_bar:ctb": "pullups_chest_to_bar",
  "weighted_pull_up:ramp": "weighted_pullup_kg_x5",
  "weighted_dip:ramp": "weighted_dip_kg_x5",
  "pike_push_up:elev": "elevated_pike_push_up_reps",
};

// ---------- small helpers ----------
function libraryById(library) {
  return Object.fromEntries(library.exercises.map((e) => [e.id, e]));
}

function chainOfStep(stepId) {
  return stepId.slice(0, stepId.lastIndexOf("."));
}

function stepIndex(chains, stepId) {
  const chain = chains[chainOfStep(stepId)];
  const i = chain ? chain.steps.findIndex((s) => s.id === stepId) : -1;
  return i < 0 ? null : i + 1; // 1-based
}

function stepById(chains, stepId) {
  return chains[chainOfStep(stepId)]?.steps.find((s) => s.id === stepId) ?? null;
}

function bestOf(metric, raw) {
  const arr = (Array.isArray(raw) ? raw : [raw]).filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (!arr.length) return null;
  return TIME_METRICS.has(metric) ? Math.min(...arr) : Math.max(...arr);
}

function uuid() {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// ---------- human-readable prescription ----------
function describeStep(step, libById = {}, overrides = null) {
  const p = { ...step.prescription, ...(overrides ?? {}) };
  const name = libById[step.exercise]?.name ?? step.exercise;
  if (p.warmup_min !== undefined) {
    return `${name}: ${p.reps} × ${p.work_min} min at ${p.pace_per_km}/km, ${p.jog_rest_min} min jog rest (${p.warmup_min} min warm-up, ${p.cooldown_min} min cooldown)`;
  }
  if (p.attempts !== undefined) return `${name}: ${p.attempts} attempts, aim for a free hold of ${p.target_free_hold_s} s`;
  if (p.time_min !== undefined && p.sets === undefined) return `${name}: ${p.time_min} min`;
  const side = p.per_side ? " per side" : "";
  let main;
  if (p.hold_s !== undefined) main = `${p.sets} × ${p.hold_s} s${side}`;
  else if (p.distance_m !== undefined) main = `${p.sets} × ${p.distance_m} m`;
  else main = `${p.sets} × ${p.reps}${side}`;
  const extras = [];
  if (p.push_s !== undefined) extras.push(`push ${p.push_s} s`);
  if (p.load_kg !== undefined) extras.push(`+${p.load_kg} kg`);
  if (p.lean_cm !== undefined) extras.push(`lean ${p.lean_cm} cm`);
  if (p.tempo) extras.push(`tempo ${p.tempo}`);
  if (step.rest_s) extras.push(`rest ${step.rest_s} s`);
  let text = `${name}: ${main}${extras.length ? " (" + extras.join(", ") + ")" : ""}`;
  for (const plus of step.plus ?? []) {
    text += ` + ${libById[plus.exercise]?.name ?? plus.exercise}: ${plus.prescription.sets} × ${plus.prescription.hold_s} s`;
  }
  return text;
}

// ---------- decision tree ----------
function evaluateNode(node, value) {
  for (const b of node.branches) if (value >= b.if_at_least) return b; // branches are sorted high to low
  return node.branches[node.branches.length - 1];
}

/**
 * Walk one chain's decision tree.
 * nodeResults: { nodeId: number | number[] }  (arrays are attempts; the best attempt is used)
 * ctx: { conditions, placedIndex(chainId) -> number|null }
 */
function runChainTest(test, nodeResults = {}, ctx = {}) {
  const trace = [];
  const seen = new Set();
  let nodeId = test.root;
  for (;;) {
    if (seen.has(nodeId)) throw new Error(`Loop in test ${test.chain_id} at ${nodeId}`);
    seen.add(nodeId);
    const node = test.nodes[nodeId];
    const cond = (ctx.conditions ?? []).find((c) => c.test === test.chain_id && (c.node === undefined || c.node === nodeId));
    if (cond) {
      const idx = ctx.placedIndex?.(cond.only_if.chain) ?? null;
      if (idx === null) return { status: "blocked", needs_chain: cond.only_if.chain, trace, node_id: nodeId };
      if (idx < cond.only_if.placed_step_index_at_least) {
        return { status: "done", start_step_id: cond.else_start_step_id, skipped_by_condition: true, note: cond.note ?? null, trace };
      }
    }
    const value = bestOf(node.metric, nodeResults[nodeId]);
    if (value === null) return { status: "needs_input", node_id: nodeId, node, trace };
    const branch = evaluateNode(node, value);
    trace.push({
      node_id: nodeId, exercise: node.exercise, metric: node.metric, unit: node.unit, value,
      attempts: Array.isArray(nodeResults[nodeId]) ? nodeResults[nodeId] : [value],
      cap: node.cap ?? null, at_cap: node.cap != null && value >= node.cap, note: branch.note ?? null,
    });
    if (branch.start_step_id) return { status: "done", start_step_id: branch.start_step_id, trace };
    nodeId = branch.goto;
  }
}

// ---------- gating ----------
function applyGating(chains, picks, placedIndex) {
  const warnings = {};
  for (const [cid, pick] of Object.entries(picks)) {
    const gate = chains[cid]?.gating;
    if (!gate || !pick.step_id) continue;
    const reqIdx = stepIndex(chains, gate.requires.min_step_id);
    const have = placedIndex(gate.requires.chain);
    const toIdx = stepIndex(chains, gate.blocks_transition.to);
    if (have !== null && have < reqIdx && stepIndex(chains, pick.step_id) >= toIdx) {
      pick.step_id = gate.blocks_transition.from;
      (warnings[cid] ??= []).push(`Held at step ${stepIndex(chains, pick.step_id)}: ${gate.note}`);
    }
  }
  return warnings;
}

// ---------- summary (the results screen) ----------
/**
 * @param {object} a
 * a.placement   parsed placement_tests.json
 * a.progressions parsed progressions.json
 * a.library     parsed exercise_library.json
 * a.chainProgress array: tracking.seed.chain_progress (or the stored current state)
 * a.sessionId   key of placement.placement_sessions
 * a.results     { [chainId]: { nodes: {nodeId: number|number[]}, load_kg?: number, pain?: boolean } }
 * a.overrides   { [chainId]: stepId }   user changes made on the screen (optional)
 */
function buildSummary({ placement, progressions, library, chainProgress, sessionId, results = {}, overrides = {} }) {
  const chains = progressions.chains;
  const lib = libraryById(library);
  const session = placement.placement_sessions[sessionId];
  if (!session) throw new Error(`Unknown placement session ${sessionId}`);
  const progressByChain = Object.fromEntries(chainProgress.map((c) => [c.chain_id, c]));
  const confirmed = (cid) => progressByChain[cid]?.confirmed === true;

  const chainIds = [...new Set([...(session.tests ?? []), ...(session.skip_if_placed ?? []).filter((c) => !confirmed(c))])];
  const placedNow = {}; // chain -> step_id placed in this run
  const placedIndex = (cid) => {
    if (placedNow[cid]) return stepIndex(chains, placedNow[cid]);
    if (confirmed(cid)) return stepIndex(chains, progressByChain[cid].current_step_id);
    return null;
  };
  const ctx = { conditions: session.conditions ?? [], placedIndex };

  const rows = [];
  const picks = {};
  for (const cid of chainIds) {
    const test = placement.tests[cid];
    const res = results[cid] ?? {};
    const chain = chains[cid];
    const prev = progressByChain[cid] ?? null;
    const row = {
      chain_id: cid, chain_name: chain.name, location: test.location, record_only: test.record_only,
      previous: prev ? { step_id: prev.current_step_id, confirmed: prev.confirmed === true,
                         text: describeStep(stepById(chains, prev.current_step_id), lib, prev.prescription_overrides) } : null,
      optional: !(session.tests ?? []).includes(cid), // true: only tested if still unplaced
      notes: [], warnings: [],
      alternatives: chain.steps.map((s) => ({ step_id: s.id, index: s.index, text: describeStep(s, lib) })),
    };
    if (res.pain === true) {
      Object.assign(row, { status: "flagged", picked: null, trace: [], measured: "Stopped for pain" });
      row.warnings.push("Test stopped for pain: keep the current step and retest after a week without symptoms.");
      rows.push(row);
      continue;
    }
    const out = runChainTest(test, res.nodes ?? {}, ctx);
    row.trace = out.trace;
    row.measured = out.trace.map((t) => `${lib[t.exercise]?.name ?? t.exercise}: ${t.value} ${t.unit}`).join(" → ") || null;
    if (out.status === "needs_input") {
      row.status = "needs_input";
      row.needs = { node_id: out.node_id, exercise: lib[out.node.exercise]?.name ?? out.node.exercise, protocol: out.node.protocol,
                    unit: out.node.unit, attempts: out.node.attempts, rest_s: out.node.rest_s, cap: out.node.cap };
      row.picked = null;
      rows.push(row);
      continue;
    }
    if (out.status === "blocked") {
      row.status = "blocked";
      row.picked = null;
      row.warnings.push(`Test the "${chains[out.needs_chain]?.name ?? out.needs_chain}" chain first; this test depends on it.`);
      rows.push(row);
      continue;
    }
    row.status = out.skipped_by_condition ? "skipped_condition" : "ready";
    if (out.note) row.notes.push(out.note);
    for (const t of out.trace) {
      if (t.note) row.notes.push(t.note);
      if (t.at_cap) row.warnings.push(`${lib[t.exercise]?.name ?? t.exercise} reached the safe cap of ${t.cap} ${t.unit}. Your real level may be higher; the next retest can raise it.`);
    }
    if (typeof res.load_kg === "number") row.prescription_overrides = { load_kg: res.load_kg };
    picks[cid] = { step_id: out.start_step_id };
    placedNow[cid] = out.start_step_id;
    rows.push(row);
  }

  const gateWarnings = applyGating(chains, picks, placedIndex);
  for (const row of rows) {
    const pick = picks[row.chain_id];
    if (!pick) continue;
    row.warnings.push(...(gateWarnings[row.chain_id] ?? []));
    const wanted = overrides[row.chain_id];
    row.user_override = false;
    if (wanted && wanted !== pick.step_id && chainOfStep(wanted) === row.chain_id && stepById(chains, wanted)) {
      pick.step_id = wanted;
      row.user_override = true;
      const again = applyGating(chains, { [row.chain_id]: pick }, placedIndex);
      row.warnings.push(...(again[row.chain_id] ?? []));
    }
    const step = stepById(chains, pick.step_id);
    const idx = stepIndex(chains, pick.step_id);
    const prevIdx = row.previous ? stepIndex(chains, row.previous.step_id) : null;
    row.picked = { step_id: pick.step_id, index: idx, text: describeStep(step, lib, row.prescription_overrides), prescription: step.prescription };
    row.steps_diff = prevIdx === null ? null : idx - prevIdx;
    row.change = prevIdx === null ? "new" : idx > prevIdx ? "up" : idx < prevIdx ? "down" : "same";
    if (row.previous?.confirmed && row.steps_diff <= -2) {
      row.warnings.push("This is two or more steps below your current step. Check fatigue, warm-up and form before confirming.");
    }
    if (row.previous && !row.previous.confirmed) row.notes.push("The previous step was a guess; this result replaces it.");
  }

  const ready = rows.filter((r) => ["ready", "skipped_condition"].includes(r.status));
  return {
    session_id: sessionId, session_name: session.name,
    flexibility_measures: session.flexibility_measures ?? null,
    rows,
    counts: {
      ...Object.fromEntries(["ready", "skipped_condition", "blocked", "flagged"].map((s) => [s, rows.filter((r) => r.status === s).length])),
      needs_input: rows.filter((r) => r.status === "needs_input" && !r.optional).length,
      optional_pending: rows.filter((r) => r.status === "needs_input" && r.optional).length,
    },
    can_confirm: ready.length > 0,
    confirm_label: `Confirm ${ready.length} placement${ready.length === 1 ? "" : "s"}`,
  };
}

// ---------- confirm ----------
/**
 * Produces the patches to store. Pass the summary the user reviewed (with their overrides already applied).
 * flexibility: { measure: value } for the Sunday mobility test.
 */
function confirmPlacement({ summary, progressions, chainProgress, date, flexibility = {} }) {
  const chains = progressions.chains;
  const progressByChain = Object.fromEntries(chainProgress.map((c) => [c.chain_id, c]));
  const updates = [];
  const log = [];
  const retestPatch = {};
  for (const row of summary.rows) {
    if (!["ready", "skipped_condition"].includes(row.status) || !row.picked) continue;
    const prev = progressByChain[row.chain_id];
    const step = stepById(chains, row.picked.step_id);
    const aw = step.advance_when;
    const last = row.trace[row.trace.length - 1];
    const best = { ...(prev?.best ?? { reps: null, hold_s: null, added_load_kg: null }) };
    if (last) {
      const patch = last.metric === "heaviest_load_kg_for_5_reps" ? { added_load_kg: last.value, reps: 5 }
        : last.metric === "max_reps" ? { reps: last.value }
        : ["best_hold_s", "best_free_hold_s"].includes(last.metric) ? { hold_s: last.value } : {};
      for (const [k, v] of Object.entries(patch)) best[k] = best[k] == null ? v : Math.max(best[k], v);
    }
    updates.push({
      chain_id: row.chain_id,
      current_step_id: row.picked.step_id,
      confirmed: true,
      counter: { unit: aw.unit, required: aw.consecutive, clean_count: 0 },
      best,
      prescription_overrides: row.prescription_overrides ?? null,
      history_event: { date, from_step_id: prev?.current_step_id ?? null, to_step_id: row.picked.step_id, event: "placed",
                       note: row.user_override ? "User override" : row.skipped_by_condition ? "Held by condition" : null },
    });
    for (const t of row.trace) {
      log.push({
        id: uuid(), date, placement_session_id: summary.session_id, chain_id: row.chain_id, node_id: t.node_id,
        exercise_id: t.exercise, metric: t.metric, attempt_values: t.attempts, best_value: t.value, unit: t.unit,
        reps_in_reserve: null, derived_step_id: row.picked.step_id, load_kg_override: row.prescription_overrides?.load_kg ?? null,
        pain_flag: false, notes: null,
      });
      const field = RETEST_MAP[`${row.chain_id}:${t.node_id}`];
      if (field) retestPatch[field] = t.value;
    }
  }
  const flexibility_log = Object.entries(flexibility)
    .filter(([, v]) => typeof v === "number")
    .map(([measure, value]) => ({ id: uuid(), date, measure, value, media_ref: null }));
  return { chain_progress_updates: updates, placement_log: log, retest_patch: retestPatch, flexibility_log };
}

// ---------- chains that need no test ----------
function placeNoTestChains({ placement, chainProgress, date }) {
  const progressByChain = Object.fromEntries(chainProgress.map((c) => [c.chain_id, c]));
  return Object.entries(placement.no_test_chains.start_steps)
    .filter(([cid]) => progressByChain[cid] && progressByChain[cid].confirmed !== true)
    .map(([cid, stepId]) => ({
      chain_id: cid, current_step_id: stepId, confirmed: true,
      history_event: { date, from_step_id: progressByChain[cid].current_step_id, to_step_id: stepId, event: "placed", note: "No test needed" },
    }));
}

// ---------- what to run next ----------
const SESSION_ORDER = ["skills_test_home", "skills_test_park", "test_home_a", "test_home_b", "test_home_c",
                       "test_park_a", "test_park_b", "test_saturday_run", "test_sunday_mobility"];

function nextPlacementSession({ placement, chainProgress, doneSessions = [] }) {
  const confirmed = new Set(chainProgress.filter((c) => c.confirmed === true).map((c) => c.chain_id));
  for (const id of SESSION_ORDER) {
    const s = placement.placement_sessions[id];
    if (!s || doneSessions.includes(id)) continue;
    const pending = [...new Set([...(s.tests ?? []), ...(s.skip_if_placed ?? [])])].filter((c) => !confirmed.has(c));
    if (pending.length || s.flexibility_measures) return { session_id: id, name: s.name, pending_chains: pending };
  }
  return null;
}

// Browser build of placement_logic.mjs; keep this list in sync when updating the source module.
globalThis.PlacementLogic = { RETEST_MAP, libraryById, stepIndex, describeStep, evaluateNode, runChainTest, buildSummary, confirmPlacement, placeNoTestChains, nextPlacementSession };

})();

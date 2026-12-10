// Run with: node placement_logic.test.mjs  (from the folder that holds the JSON files)
import fs from "node:fs";
import assert from "node:assert/strict";
import { buildSummary, confirmPlacement, placeNoTestChains, nextPlacementSession } from "./placement_logic.mjs";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf-8"));
const placement = read("placement_tests.json");
const progressions = read("progressions.json");
const library = read("exercise_library.json");
const tracking = read("progress_tracking.json");
const base = tracking.seed.chain_progress;
const ctx = { placement, progressions, library, chainProgress: base };

const pick = (summary, cid) => summary.rows.find((r) => r.chain_id === cid);
let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log(`ok ${n} - ${name}`); };

// 1. Skills test (home) with your known numbers: tuck 8 s, lean a bit weak.
const home = buildSummary({
  ...ctx, sessionId: "skills_test_home",
  results: {
    planche_lean: { nodes: { lean0: [28, 30, 26], lean5: [22, 20, 18] } },
    tuck_planche: { nodes: { tuck: [8, 7, 8] } },
    l_sit_parallettes: { nodes: { lsit: [18, 17, 16] } },
    false_grip: { nodes: { hang: 30 } },
    pike_push_up: { nodes: { elev: 9 } },
    chest_to_bar: { nodes: { ctb: 5 } },
    compression: { nodes: { vsit: 8 } },
  },
});
ok("home skills test places each chain", () => {
  assert.equal(pick(home, "planche_lean").picked.step_id, "planche_lean.3");
  assert.equal(pick(home, "tuck_planche").picked.step_id, "tuck_planche.1");
  assert.equal(pick(home, "l_sit_parallettes").picked.step_id, "l_sit_parallettes.1");
  assert.equal(pick(home, "false_grip").picked.step_id, "false_grip.2");
  assert.equal(pick(home, "pike_push_up").picked.step_id, "pike_push_up.4");
  assert.equal(pick(home, "chest_to_bar").picked.step_id, "chest_to_bar.1");
  assert.equal(pick(home, "compression").picked.step_id, "compression.1");
  assert.equal(home.counts.ready, 7);
  assert.equal(home.counts.needs_input, 0);
});
ok("rows show measured value, previous step and change", () => {
  const lean = pick(home, "planche_lean");
  assert.match(lean.measured, /30 s → .*22 s/);
  assert.equal(lean.previous.step_id, "planche_lean.2");
  assert.equal(lean.change, "up");
  assert.equal(lean.previous.confirmed, false);
});

// 2. Strong lean: advanced tuck test is allowed.
const strong = buildSummary({
  ...ctx, sessionId: "skills_test_home",
  results: { planche_lean: { nodes: { lean0: 35, lean5: 30, lean10: 28, deep: 22 } }, tuck_planche: { nodes: { tuck: 12, adv: 7 } } },
});
ok("strong lean unlocks the advanced tuck test", () => {
  assert.equal(pick(strong, "planche_lean").picked.step_id, "planche_lean.8");
  assert.equal(pick(strong, "tuck_planche").picked.step_id, "tuck_planche.4");
});

// 3. Weak lean: advanced tuck test is skipped by the condition and the tuck stays at step 2.
const weak = buildSummary({
  ...ctx, sessionId: "skills_test_home",
  results: { planche_lean: { nodes: { lean0: 12 } }, tuck_planche: { nodes: { tuck: 12 } } },
});
ok("weak lean holds the tuck planche at step 2", () => {
  assert.equal(pick(weak, "planche_lean").picked.step_id, "planche_lean.1");
  const tuck = pick(weak, "tuck_planche");
  assert.equal(tuck.status, "skipped_condition");
  assert.equal(tuck.picked.step_id, "tuck_planche.2");
});

// 4. Missing data and ordering.
const partial = buildSummary({ ...ctx, sessionId: "skills_test_home", results: { planche_lean: { nodes: { lean0: 30 } } } });
ok("missing input asks for the next node", () => {
  const lean = pick(partial, "planche_lean");
  assert.equal(lean.status, "needs_input");
  assert.equal(lean.needs.node_id, "lean5");
  assert.ok(lean.needs.protocol.length > 0);
});
const parkFirst = buildSummary({ ...ctx, sessionId: "skills_test_park", results: { tuck_planche_floor: { nodes: { floor: 9 } } } });
ok("floor planche waits for the lean placement", () => {
  assert.equal(pick(parkFirst, "tuck_planche_floor").status, "blocked");
});

// 5. Home A test: loaded ramps and a lighter dumbbell row.
const homeA = buildSummary({
  ...ctx, sessionId: "test_home_a",
  results: {
    weighted_pull_up: { nodes: { ramp: 10 } },
    weighted_dip: { nodes: { ramp: 20 } },
    dumbbell_row: { nodes: { row: 12 }, load_kg: 17.5 },
    bulgarian: { nodes: { bss: 11 } },
    single_leg_calf: { nodes: { calf: 27 } },
  },
});
ok("loaded ramps and load overrides", () => {
  assert.equal(pick(homeA, "weighted_pull_up").picked.step_id, "weighted_pull_up.1");
  assert.equal(pick(homeA, "weighted_dip").picked.step_id, "weighted_dip.1");
  const row = pick(homeA, "dumbbell_row");
  assert.equal(row.picked.step_id, "dumbbell_row.1");
  assert.deepEqual(row.prescription_overrides, { load_kg: 17.5 });
  assert.match(row.picked.text, /\+17\.5 kg/);
  assert.equal(pick(homeA, "single_leg_calf").picked.step_id, "single_leg_calf.2");
});

// 6. Safe-cap warning, pain flag and gating on a manual override.
const capped = buildSummary({ ...ctx, sessionId: "skills_test_home", results: { false_grip: { nodes: { hang: 45, pull: 10 } } } });
ok("cap reached produces a warning", () => {
  const fg = pick(capped, "false_grip");
  assert.equal(fg.picked.step_id, "false_grip.5");
  assert.ok(fg.warnings.some((w) => /safe cap/.test(w)));
});
const pain = buildSummary({ ...ctx, sessionId: "skills_test_home", results: { tuck_planche: { pain: true } } });
ok("pain flag stops the placement", () => {
  assert.equal(pick(pain, "tuck_planche").status, "flagged");
  assert.equal(pick(pain, "tuck_planche").picked, null);
});
const overridden = buildSummary({
  ...ctx, sessionId: "skills_test_home",
  results: { planche_lean: { nodes: { lean0: 12 } }, tuck_planche: { nodes: { tuck: 8 } } },
  overrides: { tuck_planche: "tuck_planche.4" },
});
ok("override above the gate is held at step 2", () => {
  const tuck = pick(overridden, "tuck_planche");
  assert.equal(tuck.picked.step_id, "tuck_planche.2");
  assert.ok(tuck.warnings.some((w) => /Held at step 2/.test(w)));
});

// 7. Confirm: patches for chain_progress, placement_log and retest.
const done = confirmPlacement({ summary: home, progressions, chainProgress: base, date: "2026-12-11" });
ok("confirm builds patches", () => {
  const lean = done.chain_progress_updates.find((u) => u.chain_id === "planche_lean");
  assert.equal(lean.current_step_id, "planche_lean.3");
  assert.equal(lean.confirmed, true);
  assert.equal(lean.history_event.event, "placed");
  assert.deepEqual(lean.counter, { unit: "weeks", required: 2, clean_count: 0 });
  assert.equal(done.retest_patch.tuck_planche_hold_s, 8);
  assert.equal(done.retest_patch.pullups_chest_to_bar, 5);
  assert.ok(done.placement_log.length >= 8);
});
const homeAConfirm = confirmPlacement({ summary: homeA, progressions, chainProgress: base, date: "2026-12-12" });
ok("loaded chains advance after 1 session once placed", () => {
  const wpu = homeAConfirm.chain_progress_updates.find((u) => u.chain_id === "weighted_pull_up");
  assert.deepEqual(wpu.counter, { unit: "sessions", required: 1, clean_count: 0 });
  assert.equal(wpu.best.added_load_kg, 10);
  const row = homeAConfirm.chain_progress_updates.find((u) => u.chain_id === "dumbbell_row");
  assert.deepEqual(row.prescription_overrides, { load_kg: 17.5 });
});

// 8. No-test chains and what to run next.
ok("no-test chains and next session", () => {
  const nt = placeNoTestChains({ placement, chainProgress: base, date: "2026-12-11" });
  assert.ok(nt.length > 5 && nt.every((u) => u.confirmed));
  const next = nextPlacementSession({ placement, chainProgress: base });
  assert.equal(next.session_id, "skills_test_home");
});

console.log(`\n${n} checks passed`);
console.log("\nExample screen rows (home skills test):");
for (const r of home.rows) {
  console.log(`- ${r.chain_name}: ${r.measured} -> ${r.picked.text} [${r.change}${r.previous?.confirmed ? "" : ", was a guess"}]`);
}
console.log(home.confirm_label);

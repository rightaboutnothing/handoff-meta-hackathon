// Handoff savings tests. The Savings view renders only from
// data/savings.json through the engine interface, with an "Example data"
// badge whenever the file is marked as an example.
// Run with: node --test tests/savings.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as engine from "../src/engine/engine.mjs";
import { formatSavings } from "../src/savings-view.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const savingsPath = join(root, "data", "savings.json");
// Runtime data, created on first app run and never committed: a source-only
// clone skips the data-driven checks below instead of failing on them.
let fileData = null;
try {
  fileData = JSON.parse(readFileSync(savingsPath, "utf8"));
} catch { /* absent: skipped below */ }
const NEED_SAVINGS = !fileData && "data/savings.json is created on first app run";

test("savings.json is marked as example data", { skip: NEED_SAVINGS }, () => {
  assert.equal(fileData.example, true);
});

test("engine loads savings data through the interface shape", { skip: NEED_SAVINGS }, async () => {
  const res = await engine.loadSavings({ data: fileData });
  assert.equal(res.status, "green");
  assert.ok(res.output !== undefined, "output set");
  assert.ok(res.timings && typeof res.timings.ms === "number", "timings set");
  assert.equal(res.output.example, true);
});

test("engine rejects savings data without counts", async () => {
  const res = await engine.loadSavings({ data: { example: true } });
  assert.equal(res.status, "red");
  assert.ok(res.reason.length > 0, "a reason is always shown");
});

test("savings view derives every figure from the file", { skip: NEED_SAVINGS }, () => {
  const view = formatSavings(fileData);
  assert.equal(view.example, true, "example badge must show");
  assert.equal(view.cards.cloudCallsAvoided, 612 + 17 + 41);
  assert.equal(view.cards.detailsKept, 1214);
  assert.equal(view.cards.promptsStopped, 17 + 41);
  assert.equal(view.cards.costAvoided, 0.04);
  const totalShare = view.breakdown.reduce((n, s) => n + s.share, 0);
  assert.ok(Math.abs(totalShare - 1) < 1e-9, "breakdown shares sum to 1");
  assert.deepEqual(
    view.scale.map((r) => r.volume),
    [1000, 10000, 100000]
  );
  assert.equal(view.scale[0].without, 0.06);
  assert.ok(view.scale[2].withHandoff < view.scale[2].without);
  assert.ok(view.methods.length > 0, "formulas are documented");
});

test("savings view rejects bad data instead of guessing", () => {
  assert.throws(() => formatSavings(null), /missing/);
  assert.throws(() => formatSavings({ counts: {} }), /invalid/);
});

test("savings view copy has no em dashes", () => {
  const text = readFileSync(join(root, "src", "savings-view.mjs"), "utf8");
  assert.ok(!text.includes("—"), "src/savings-view.mjs must not contain em dashes");
});

test("savings data copy has no em dashes", { skip: NEED_SAVINGS }, () => {
  const text = readFileSync(savingsPath, "utf8");
  assert.ok(!text.includes("—"), "data/savings.json must not contain em dashes");
});

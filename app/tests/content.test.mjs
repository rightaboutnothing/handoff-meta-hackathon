// Default-UI copy tests: no business-specific names outside example data,
// and no client-side PIN. Run with: node --test tests/content.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");
// Runtime data (data/savings.json) is created on first app run and never
// committed, so it is checked separately and skips in a source-only clone.
const UI = [
  "index.html",
  "src/app.js",
  "styles.css",
  "src/role.mjs",
  "src/engine/engine.mjs",
  "src/engine/mock-engine.mjs",
  "src/engine/config.mjs",
  "src/savings-view.mjs",
];
const savingsPath = join(root, "data", "savings.json");
const NEED_SAVINGS = !existsSync(savingsPath) && "data/savings.json is created on first app run";

test("no business names anywhere in the app", () => {
  for (const f of UI) {
    assert.ok(!/harbourline/i.test(read(f)), f + " must not name Harbourline");
    assert.ok(!/\bJess\b/.test(read(f)), f + " must not name Jess");
  }
});

test("no business names in runtime data", { skip: NEED_SAVINGS }, () => {
  const text = read("data/savings.json");
  assert.ok(!/harbourline/i.test(text), "data/savings.json must not name Harbourline");
  assert.ok(!/\bJess\b/.test(text), "data/savings.json must not name Jess");
});

test("no leftover rewrite copy", () => {
  for (const f of ["index.html", "src/app.js"]) {
    assert.ok(!read(f).includes("Original wording"), f + " must not say Original wording");
  }
});

test("prompt placeholder is neutral", () => {
  const html = read("index.html");
  assert.ok(
    html.includes("Ask a question or describe a task. Attach a file to analyse it locally."),
    "placeholder must be the neutral copy"
  );
});

test("no hard-coded PIN in the client", () => {
  for (const f of ["index.html", "src/app.js"]) {
    assert.ok(!read(f).includes("1234"), f + " must not contain a hard-coded PIN");
  }
});

test("kill banner follows cloud state instead of sticking", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  assert.ok(html.includes('id="killbanner" hidden'), "banner starts hidden");
  assert.ok(html.includes('id="killbanner" hidden role="status"'), "banner is announced as a status");
  assert.ok(
    js.includes('$("killbanner").hidden = on'),
    "setCloud drives the banner from cloud state"
  );
  assert.ok(
    !js.includes('$("killbanner").hidden = false'),
    "no one-way show call may leave the banner stuck on"
  );
  assert.ok(js.includes("setCloud(false)"), "kill path still cuts cloud calls");
});

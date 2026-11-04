// Boundary-hold note tests: general questions held by the on-device
// question boundary get a factual known-limit note, while PII, safety and
// injection blocks stay unadorned. Static contract checks in the repo's
// usual style. Run with: node --test tests/boundary-note.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");

function boundaryMarkers() {
  const js = read("src/app.js");
  const m = js.match(/const BOUNDARY_HOLD = \[([^\]]*)\]/);
  assert.ok(m, "BOUNDARY_HOLD marker list exists in src/app.js");
  return JSON.parse("[" + m[1].replace(/'/g, '"') + "]");
}

test("markers match the engine's question-boundary strings exactly", () => {
  assert.deepEqual(boundaryMarkers(), [
    "private question boundary",
    "question-only privacy boundary",
  ]);
});

test("safety and inbound blocks are never mistaken for boundary holds", () => {
  const markers = boundaryMarkers();
  for (const s of [
    "The local safety boundary blocked this request.",
    "The incoming guidance was blocked by the local privacy boundary.",
  ]) {
    assert.ok(!markers.some((mk) => s.includes(mk)), "must not match: " + s);
  }
});

test("note renders only for boundary-held live results", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("function isBoundaryHold(res)"), "pure helper exists");
  assert.ok(js.includes('res.route !== "blocked_local"'), "helper requires a blocked_local route");
  assert.ok(js.includes("if (isBoundaryHold(res))"), "finishLive consults the helper");
  assert.ok(js.includes("boundnote"), "note element uses the boundnote style");
});

test("note copy is factual and reassuring, never an error", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("Known limit while the on-device boundary is tuned"), "note copy exists");
  assert.ok(js.includes("File questions and redaction-safe tasks run fully."), "note names what works");
  const css = read("styles.css");
  const rule = css.slice(css.indexOf(".boundnote"), css.indexOf("}", css.indexOf(".boundnote")));
  assert.ok(rule.includes("var(--mut)"), "note is muted, not error colored");
  assert.ok(!rule.includes("var(--red)"), "note never uses the block color");
});

test("settings names the known limit in fine print", () => {
  const html = read("index.html");
  assert.ok(html.includes("Known limit: general questions are held on this PC"), "settings line exists");
});

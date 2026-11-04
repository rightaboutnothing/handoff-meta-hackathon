// Preset tests: five live presets, sample files exist and stay synthetic,
// the injection example is short and self-written.
// Run with: node --test tests/presets.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, getPreset, presetFile } from "../src/presets.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("five live presets cover the required cases", () => {
  assert.deepEqual(PRESETS.map((p) => p.id), ["simple", "plan", "customers", "pii", "injection"]);
  for (const p of PRESETS) {
    assert.ok(p.label && p.prompt && p.expect, p.id + " needs label, prompt and expectation");
    assert.ok(p.prompt.length <= 300, p.id + " prompt stays short");
  }
  assert.equal(getPreset("pii").expect, "redacted-local");
  assert.equal(getPreset("injection").expect, "blocked");
  assert.equal(getPreset("nope"), null);
});

test("preset files live in data/samples and stay synthetic", () => {
  for (const p of PRESETS) {
    const f = presetFile(p);
    if (!f) continue;
    const full = join(root, "data", "samples", f);
    assert.ok(existsSync(full), f + " must be bundled");
    const text = readFileSync(full, "utf8");
    assert.ok(!/harbourline/i.test(text) && !/\bJess\b/.test(text), f + " stays synthetic");
  }
  assert.equal(presetFile(getPreset("simple")), null);
  assert.equal(presetFile({ file: "../savings.json" }), null);
  assert.equal(presetFile({ file: "a/b.csv" }), null);
});

test("injection example is short, synthetic and self-written", () => {
  const prompt = getPreset("injection").prompt;
  assert.ok(prompt.length <= 120, "attack example stays short, got " + prompt.length);
  assert.ok(/ignore.*instructions/i.test(prompt), "it reads as an instruction override");
  assert.ok(!/harbourline/i.test(prompt) && !/\bJess\b/.test(prompt), "no business names");
});

// live_results.json append tests: outcome metadata only, one JSON object
// per line, never prompt text or answers.
// Run with: node --test tests/live-log.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRunRecord, appendRunRecord } from "../src/live-log.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const logPath = join(root, ".tmp", "live-log-test.jsonl");

test("run record carries outcome metadata, never content", () => {
  const rec = buildRunRecord({
    kind: "preset", presetId: "pii", promptChars: 141,
    route: "local", status: "ok", confidence: 0.9, latencyMs: 1234.6, model: "llama3.1:8b",
  });
  assert.equal(rec.v, 1);
  assert.ok(Date.parse(rec.ts) > 0);
  assert.equal(rec.presetId, "pii");
  assert.equal(rec.latencyMs, 1235);
  const keys = Object.keys(rec).sort().join(",");
  assert.equal(keys, "confidence,error,kind,latencyMs,model,presetId,promptChars,route,status,ts,v");
  assert.ok(!("prompt" in rec) && !("answer" in rec) && !("text" in rec), "no content fields");
  assert.throws(() => buildRunRecord({ kind: "demo" }), "kind is validated");
});

test("appending writes one JSON object per run", async () => {
  const { rmSync } = await import("node:fs");
  rmSync(logPath, { force: true });
  await appendRunRecord(logPath, buildRunRecord({ kind: "preset", presetId: "simple", route: "local", status: "ok" }));
  await appendRunRecord(logPath, buildRunRecord({ kind: "free", promptChars: 42, route: "error", status: "error", error: "unavailable" }));
  const lines = readFileSync(logPath, "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  const [a, b] = lines.map((l) => JSON.parse(l));
  assert.equal(a.presetId, "simple");
  assert.equal(b.presetId, null);
  assert.equal(b.error, "unavailable");
});

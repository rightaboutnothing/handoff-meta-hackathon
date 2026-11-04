// Model-check tests: runtime present, model missing, runtime down,
// failed download, pull progress, and setup-row merging. Downloads are
// mocked: no Ollama, Python, or network is touched.
// Run with: node --test tests/models.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OLLAMA_MODELS, PROMPT_GUARD_VARIANTS, checkOllama, reducePullProgress,
  pullPercent, setupRows, allModelsReady,
} from "../src/engine/models.mjs";

function mockFetch({ version = "0.1.0", tags = [], fail = false, tagsStatus = 200 } = {}) {
  return async (url) => {
    if (fail) throw new Error("connect ECONNREFUSED 127.0.0.1:11434");
    if (url.endsWith("/api/version")) {
      return { ok: true, json: async () => ({ version }) };
    }
    if (url.endsWith("/api/tags")) {
      return { ok: tagsStatus === 200, status: tagsStatus, json: async () => ({ models: tags.map((name) => ({ name })) }) };
    }
    throw new Error("unexpected url " + url);
  };
}

const ALL_TAGS = OLLAMA_MODELS.map((m) => m.name);

test("model check passes with runtime and every model present", async () => {
  const res = await checkOllama(mockFetch({ tags: ALL_TAGS }));
  assert.equal(res.present, true);
  assert.equal(res.version, "0.1.0");
  assert.ok(res.models.every((m) => m.present), "every model must be present");
});

test("model check names the missing model", async () => {
  const res = await checkOllama(mockFetch({ tags: ["llama3.1:8b", "nomic-embed-text:v1.5"] }));
  assert.equal(res.present, true);
  const missing = res.models.filter((m) => !m.present).map((m) => m.name);
  assert.deepEqual(missing, ["llama-guard3:8b"]);
});

test("model check fails cleanly when the runtime is down", async () => {
  const res = await checkOllama(mockFetch({ fail: true }));
  assert.equal(res.present, false);
  assert.ok(res.error.includes("ECONNREFUSED"), "error must name the cause, got: " + res.error);
});

test("failed download is reported, not hidden", () => {
  let s = reducePullProgress(null, { status: "pulling 667b0c", total: 100, completed: 40 });
  assert.equal(pullPercent(s), 40);
  s = reducePullProgress(s, { error: "disk full" });
  assert.equal(s.failed, true);
  assert.equal(s.error, "disk full");
});

test("successful pull stream reaches done", () => {
  let s = null;
  for (const ev of [
    { status: "pulling manifest" },
    { status: "pulling 667b0c", total: 100, completed: 50 },
    { status: "pulling 667b0c", total: 100, completed: 100 },
    { status: "success" },
  ]) s = reducePullProgress(s, ev);
  assert.equal(s.done, true);
  assert.equal(pullPercent(s), 100);
});

const PY_READY = {
  python: { present: true, version: "3.14.0" },
  torch: true, transformers: true, safetensors: true,
  promptGuard: { "86m": { present: true }, "22m": { present: true } },
};

test("setup rows merge runtime, models, python and weights", async () => {
  const ollama = await checkOllama(mockFetch({ tags: ALL_TAGS }));
  const rows = setupRows(ollama, PY_READY);
  assert.equal(rows.length, 1 + OLLAMA_MODELS.length + 1 + 3 + PROMPT_GUARD_VARIANTS.length);
  assert.ok(rows.every((r) => r.state === "ready"), "every row must be ready");
  assert.ok(allModelsReady(ollama, PY_READY));
});

test("setup rows mark missing pieces and offer the next action", async () => {
  const ollama = await checkOllama(mockFetch({ fail: true }));
  const rows = setupRows(ollama, null);
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byKey.ollama.state, "missing");
  assert.equal(byKey.ollama.action, "open-link");
  assert.equal(byKey["pg:86m"].state, "unknown");
  const rows2 = setupRows(await checkOllama(mockFetch({ tags: [] })), { ...PY_READY, torch: false });
  const byKey2 = Object.fromEntries(rows2.map((r) => [r.key, r]));
  assert.equal(byKey2["ollama:llama3.1:8b"].action, "pull");
  assert.equal(byKey2["pip:torch"].action, "pip-install");
  assert.equal(allModelsReady(await checkOllama(mockFetch({ tags: [] })), PY_READY), false);
});

test("pip rows disable while python is missing", () => {
  const pyMissing = { python: { present: false }, torch: false, transformers: false, safetensors: false };
  const rows = setupRows(null, pyMissing);
  const pip = rows.filter((r) => r.action === "pip-install");
  assert.equal(pip.length, 3);
  assert.ok(pip.every((r) => r.pythonMissing === true), "every pip row knows python is missing");
  const ready = setupRows(null, { ...PY_READY, torch: false });
  assert.equal(ready.find((r) => r.key === "pip:torch").pythonMissing, false);
});

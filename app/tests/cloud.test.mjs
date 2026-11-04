// Cloud connectivity probe contract (Settings > Cloud model): fixed
// one-word POST, never user content; every outcome mapped; missing key
// never touches the network. All network is mocked except the two
// subprocess checks, which use --help (offline) and a closed loopback
// port (fails before anything leaves the machine).
// Run with: node --test tests/cloud.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  testCloudConnection, CLOUD_BASE_URL, CLOUD_MODEL, CLOUD_PROBE_TEXT,
  CLOUD_TIMEOUT_MS,
} from "../src/engine/cloud.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("missing key never touches the network", async () => {
  let called = 0;
  const r = await testCloudConnection({
    key: "", fetchImpl: () => { called++; throw new Error("must not fetch"); },
  });
  assert.equal(r.ok, false);
  assert.equal(r.error, "No key saved");
  assert.equal(called, 0);
});

test("every status maps to its message", async () => {
  const at = (status, body) => async () => ({ status, json: async () => body || {} });
  assert.deepEqual((await testCloudConnection({ key: "k", fetchImpl: at(401) })).error, "Invalid key");
  assert.deepEqual((await testCloudConnection({ key: "k", fetchImpl: at(403) })).error, "Access restricted");
  assert.deepEqual((await testCloudConnection({ key: "k", fetchImpl: at(429) })).error, "Rate limited");
  assert.deepEqual((await testCloudConnection({ key: "k", fetchImpl: at(500) })).error, "Error 500");
  assert.deepEqual((await testCloudConnection({
    key: "k", fetchImpl: () => { throw new Error("down"); },
  })).error, "Network error: down");
  assert.deepEqual((await testCloudConnection({
    key: "k",
    fetchImpl: () => { const e = new Error("fetch failed"); e.cause = { code: "ECONNREFUSED", message: "connect ECONNREFUSED 127.0.0.1:9" }; throw e; },
  })).error, "Network error: connect ECONNREFUSED 127.0.0.1:9");
});

test("http error bodies and key echoes are scrubbed", async () => {
  const withBody = (status, text) => async () => ({ status, text: async () => text });
  assert.equal(
    (await testCloudConnection({ key: "k", fetchImpl: withBody(500, '{"error":{"message":"engine exploded"}}') })).error,
    "Error 500: engine exploded");
  assert.equal(
    (await testCloudConnection({ key: "k", fetchImpl: withBody(500, "not json") })).error,
    "Error 500");
  const echoed = await testCloudConnection({
    key: "secret-key-123",
    fetchImpl: withBody(400, '{"error":{"message":"bad key secret-key-123 rejected"}}'),
  });
  assert.equal(echoed.error, "Error 400: bad key [key] rejected");
  assert.ok(!echoed.error.includes("secret-key-123"), "key never leaks into errors");
});

test("the probe waits out cold starts, then names the timeout", async () => {
  assert.equal(CLOUD_TIMEOUT_MS, 60000);
  const abortAware = (url, init) => new Promise((_, reject) => {
    const e = new Error("aborted");
    e.name = "AbortError";
    if (init.signal.aborted) reject(e);
    else init.signal.addEventListener("abort", () => reject(e));
  });
  const r = await testCloudConnection({ key: "k", timeoutMs: 40, fetchImpl: abortAware });
  assert.equal(r.ok, false);
  assert.equal(r.error, "Network error: timed out after 40ms");
});

test("success reports the model and latency", async () => {
  const r = await testCloudConnection({
    key: "k",
    fetchImpl: async () => ({ status: 200, json: async () => ({ model: "muse-spark-1.3" }) }),
  });
  assert.equal(r.ok, true);
  assert.equal(r.model, "muse-spark-1.3");
  assert.equal(typeof r.latencyMs, "number");
});

test("the probe carries no user content, ever", async () => {
  let seen = null;
  await testCloudConnection({
    key: "k",
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return { status: 200, json: async () => ({}) };
    },
  });
  assert.equal(seen.url, CLOUD_BASE_URL + "/chat/completions");
  assert.equal(seen.init.method, "POST");
  assert.ok(String(seen.init.headers.Authorization || "").startsWith("Bearer "));
  assert.deepEqual(JSON.parse(seen.init.body), {
    model: CLOUD_MODEL,
    messages: [{ role: "user", content: CLOUD_PROBE_TEXT }],
    max_tokens: 1,
  });
});

test("HANDOFF_CLOUD_URL override is honored", async () => {
  let seen = null;
  await testCloudConnection({
    key: "k",
    env: { HANDOFF_CLOUD_URL: "http://127.0.0.1:9/" },
    fetchImpl: async (url, init) => {
      seen = { url };
      return { status: 200, json: async () => ({}) };
    },
  });
  assert.equal(seen.url, "http://127.0.0.1:9/chat/completions");
});

test("live-run --help works offline", () => {
  const raw = execFileSync("node", [join(root, "tools", "live-run.mjs"), "--help"],
    { encoding: "utf8", timeout: 30000, windowsHide: true });
  assert.ok(raw.includes("--test-cloud"), "help documents the probe");
});

test("live-run --test-cloud keeps MODEL_API_KEY past the scrub", () => {
  // Closed loopback port: connect fails before anything leaves the
  // machine. "Network error" proves the key survived the child-env
  // scrub (a scrubbed key reports "No key saved" instead).
  // A failing probe exits 1 by design; the cloudTest line still prints.
  let raw = "";
  try {
    raw = execFileSync("node", [join(root, "tools", "live-run.mjs"), "--test-cloud"],
      {
        encoding: "utf8", timeout: 60000, windowsHide: true,
        env: {
          // EXAMPLE- prefix: dummy sentinel only (any non-empty key drives
          // the same closed-port path); keeps the value out of the
          // publication credential scanner's quoted-assignment rule.
          ...process.env, MODEL_API_KEY: "EXAMPLE-closed-port-probe",
          HANDOFF_CLOUD_URL: "http://127.0.0.1:9",
        },
      });
  } catch (e) {
    raw = String((e && e.stdout) || "");
  }
  const line = raw.split("\n").find((l) => l.trim().startsWith("{"));
  const r = JSON.parse(line);
  assert.equal(r.type, "cloudTest");
  assert.ok(r.error.startsWith("Network error: "), "names the cause: " + r.error);
  assert.ok(/ECONNREFUSED|connect|bad port/.test(r.error), "closed port fails locally: " + r.error);
});

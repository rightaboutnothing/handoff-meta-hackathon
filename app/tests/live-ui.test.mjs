// Live-engine UI tests: Ask-box gating, preset row wiring, step display
// and the cloud-disabled handoff line. Static contract checks in the repo's
// usual style: live behavior itself is covered by --livecheck smoke runs.
// Run with: node --test tests/live-ui.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");

test("Ask box is gated on model readiness", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("liveReady"), "gate flag exists");
  assert.ok(js.includes("Set up local models first (Setup screen)."), "gated notice copy exists");
  assert.ok(js.includes('startLiveRun({'), "composer submits a live run");
  assert.ok(js.includes('cmd: "engineRun"'), "runs go through the desktop host");
  assert.ok(js.includes("encodeURIComponent(text)"), "prompts travel encoded");
  assert.ok(js.includes('cmd: "engineCancel"'), "runs can be cancelled");
});

test("three suggestions fill the box and never run", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  assert.ok(!html.includes("Try an example"), "no example rows remain");
  assert.ok(!html.includes('data-chip='), "no chip buttons remain");
  assert.ok(!html.includes('data-demo='), "no demo buttons remain");
  const labels = [...html.matchAll(/data-exprompt="[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.equal(labels.length, 3);
  for (const label of labels) {
    assert.ok(!/test|pii|injection|attack|guard|block/i.test(label), "suggestion reads as a plain task: " + label);
  }
  assert.ok(html.includes('data-sample="customers.csv"'), "top-customers suggestion stages the sample");
  assert.ok(html.includes("Ask anything, or attach a file. Private details stay on this PC."), "subtitle copy exists");
  const handler = js.slice(js.indexOf('"[data-exprompt]"'), js.indexOf("function doSend()"));
  assert.ok(handler.includes("fillLiveBox"), "suggestion click fills the box");
  assert.ok(!handler.includes("doSend"), "suggestion click never sends");
  assert.ok(!handler.includes("hostSend"), "suggestion click never calls the host");
  assert.ok(!handler.includes("startLiveRun"), "suggestion click never runs");
});

test("suggestion input and typed input share one engine call", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("function fillLiveBox(p)"), "suggestions fill through one function");
  const doSend = js.slice(js.indexOf("function doSend()"), js.indexOf("function doSend()") + 1200);
  assert.ok(doSend.includes("startLiveRun({"), "typed submit runs through startLiveRun");
  assert.equal(js.split('cmd: "engineRun"').length - 1, 1, "exactly one engine call site");
});

test("live steps render stage, actor and outcome", () => {
  const js = read("src/app.js");
  for (const token of ["LIVE_STAGE", "appendLiveStep", "finishLive", "routeChip", "lsteps"]) {
    assert.ok(js.includes(token), "step display needs " + token);
  }
  assert.ok(js.includes("Handoff would go to cloud (cloud disabled)"), "deferred handoff says the exact line");
  assert.ok(js.includes("Kept local") && js.includes("Blocked, kept local"), "route chips exist");
  assert.ok(js.includes("details redacted on this PC"), "redaction counts are shown");
  assert.ok(js.includes("Nothing left this PC"), "failures reassure locally");
});

test("livecheck reports the model check and honors the missing-model flag", () => {
  const runner = read("tools/live-run.mjs");
  assert.ok(runner.includes('type: "modelcheck"'), "livecheck prints the model check first");
  assert.ok(runner.includes("HANDOFF_MODELS_TEST"), "missing-model test flag is honored");
  assert.ok(runner.includes("livecheck-done"), "livecheck prints a summary");
  assert.ok(runner.includes("ingest.lock"), "stale ingest locks from crashed runs are cleared");
});

test("setup screen is real: check, licences, token, downloads", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  for (const id of ["setup-status", "setup-rows", "licence-rows", "hf-token", "hf-save", "hf-tag", "setup-recheck", "check-models"]) {
    assert.ok(html.includes('id="' + id + '"'), "setup needs #" + id);
  }
  for (const cmd of ["modelCheck", "pgHealth", "modelPull", "pipInstall", "saveHfToken", "fetchWeights", "pickFile", "saveCloudKey", "clearCloudKey", "getCloudState", "testCloud"]) {
    assert.ok(js.includes('"cmd": "' + cmd + '"') || js.includes('cmd: "' + cmd + '"'), "page sends " + cmd);
  }
  assert.ok(!html.includes("Downloads are mocked"), "mock setup copy is gone");
  assert.ok(html.includes("stored only in this PC"), "token copy states the storage rule");
});

test("cloud key input is masked, saved locally, never echoed", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  const host = read("host/MainForm.cs");
  assert.ok(html.includes('type="password" id="cloudkey"'), "key entry is masked");
  for (const id of ["cloudkey", "keysave", "keyclear", "keybox"]) {
    assert.ok(html.includes('id="' + id + '"'), "cloud card needs #" + id);
  }
  assert.ok(!html.includes("No key saved - mock mode"), "fake key copy is gone");
  assert.ok(js.includes("Key saved ••••"), "saved state shows last4 only");
  assert.ok(host.includes("PostCloudState"), "host reports saved/last4, never the key");
  assert.ok(host.includes("--test-cloud"), "test runs one probe through the engine");
  assert.ok(read("host/EngineBridge.cs").includes('"cloud key saved to local config"'), "save log is a constant, key-free line");
});

test("test connection always shows exactly one outcome", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  const css = read("styles.css");
  assert.ok(html.includes('id="conn"'), "cloud card needs #conn");
  const defs = js.match(/function setConn\(/g) || [];
  assert.equal(defs.length, 1, "result tag writer is defined exactly once");
  for (const cls of ["t-green", "t-red", "t-grey"]) {
    assert.ok(css.includes("." + cls), "result state renders: " + cls);
  }
  for (const reason of ["Kill switch is on", "Cloud access is off", "Admin only", "Testing..."]) {
    assert.ok(js.includes(reason), "blocked test says why on screen: " + reason);
  }
  assert.ok(js.includes('hostSend({ cmd: "testCloud" })'), "an allowed test still probes");
});

test("package install is gated on python and reports failures honestly", () => {
  const js = read("src/app.js");
  const host = read("host/MainForm.cs");
  assert.ok(js.includes("Install Python 3.12 first"), "disabled label names the missing piece");
  assert.ok(js.includes("py -3.12 -m pip install torch transformers safetensors"), "manual fallback is shown");
  assert.ok(js.includes('r.key === "python"'), "python row does not repeat its link");
  assert.ok(host.includes("-m pip install --upgrade torch transformers safetensors huggingface_hub"), "one pip install for all packages");
  assert.ok(!host.includes("download.pytorch.org"), "no split CPU-index install remains");
  assert.ok(host.includes("pip.Code != 0"), "nonzero pip exit is a failure");
  assert.ok(host.includes("pip exited with code"), "failure shows the exact pip output");
});

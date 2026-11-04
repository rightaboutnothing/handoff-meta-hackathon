// Live-engine UI tests: Ask-box gating, preset row wiring, step display
// and the cloud-disabled handoff line. Static contract checks in the repo's
// usual style: live behavior itself is covered by --livecheck smoke runs.
// Run with: node --test tests/live-ui.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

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

test("host-read probe lines flush before exit", () => {
  // Regression: console.log to a pipe is async; process.exit() after out()
  // dropped a 4 KB health line, and the Setup screen showed eternal
  // Missing rows with exit code 0. Host-read paths must exit via bye().
  const runner = read("tools/live-run.mjs");
  assert.ok(runner.includes("() => process.exit(code)"), "bye exits after the flush callback");
  const code = runner.replace(/\/\/.*$/gm, "");
  const exits = [...code.matchAll(/process\.exit\(/g)].length;
  assert.equal(exits, 2, "only bye() and --help exit directly, got " + exits);
  for (const call of ["bye({ type: \"cloudTest\"", "bye({ type: \"health\"", "bye({ type: \"livecheck-done\""]) {
    assert.ok(runner.includes(call), "host-read path flushes: " + call);
  }
  assert.ok(runner.includes("if (!finished) await finishRun"), "probe paths never fall through to an engine run");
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

test("check again shows progress and refuses overlap", () => {
  const html = read("index.html");
  const js = read("src/app.js");
  assert.ok(html.includes('id="check-state"'), "status slot sits next to Check again");
  for (const s of ["Checking…", "Check already running…", "Checked in ", "Check failed: ", "no interpreter found", "/3 pkgs, PG "]) {
    assert.ok(js.includes(s), "check state says: " + s);
  }
  assert.ok(js.match(/noteCheckReply\(\)/g).length >= 2, "both replies advance the check");
});

test("a failed python check says why instead of sitting at checking", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("state.pyError"), "health failure is remembered");
  assert.ok(js.includes("Python check failed: "), "failure reason reaches the status line");
  assert.ok(js.includes("Click Check again."), "recovery action is named");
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

test("live runs animate the top strip as stages progress", () => {
  // The strip used to move only in demo flows: the live path appended list
  // items but never touched a strip node. Engine events must drive it.
  const js = read("src/app.js");
  const start = js.slice(js.indexOf("function startLiveRun("), js.indexOf("const LIVE_STAGE"));
  assert.ok(start.includes('pipeReset("prompt")'), "run resets the strip");
  assert.ok(start.includes('pset("prompt", "check")'), "prompt node spins at start");
  assert.ok(js.includes("STRIP_BY_STAGE"), "engine stages map to strip nodes");
  const step = js.slice(js.indexOf("function appendLiveStep("), js.indexOf("function routeChip("));
  assert.ok(step.includes("stripAdvance(run, node)"), "each event advances the strip");
  assert.ok(step.includes("run.stripCloud = true"), "cloud observed only on handed_off");
  assert.ok(step.includes("run.stripBlocked = true"), "blocked paints red at the current node");
  assert.ok(js.includes("stripFinish(run, res)"), "the verdict finalizes the strip");
  assert.ok(js.includes("if (run.stripCloud)"), "cloud node needs an observed handoff");
});

test("engine citations render as numbered chips, not raw hashes", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("function citeHtml(text)"), "citation renderer exists");
  assert.ok(js.includes("citeHtml(res.answer)"), "answers render through it");
  assert.ok(js.includes('<sup class="cite"'), "chips are superscript");
  assert.ok(js.includes("seen.indexOf(ref)"), "repeats reuse their number");
  const css = read("styles.css");
  assert.ok(css.includes(".cite{"), "chip style exists");
});

test("cloud toggle stays honest while the kill switch is engaged", () => {
  // The kill switch is one-way per session (restart clears it). Flipping
  // the toggle on afterwards must not claim cloud is allowed: Test refuses
  // while the switch is engaged, so the toggle must say so too.
  const js = read("src/app.js");
  const fn = js.slice(js.indexOf("function setCloud(on)"), js.indexOf("function setCheckState("));
  assert.ok(fn.includes('$("killbtn")') && fn.includes(".disabled"), "toggle sees the kill switch");
  assert.ok(fn.includes("restart the app to allow cloud calls again"), "recovery path is named on screen");
  const handler = js.slice(js.indexOf('$("testbtn").addEventListener'), js.indexOf("function setCloud(on)"));
  assert.ok(handler.includes("Kill switch is on"), "Test names the kill switch instead of probing");
});

test("page scripts parse as real modules", () => {
  // Regression: node --check on a .js file containing import statements
  // passes vacuously, which once hid an unclosed function that broke the
  // whole page (blank nav, dead composer, SyntaxError at EOF). Parse every
  // page module for real through stdin with an explicit module goal, so no
  // file extension or package scope can void the check.
  const checkModule = (source) =>
    execFileSync(process.execPath,
      ["--input-type=module", "--check", "-"],
      { input: source, stdio: ["pipe", "pipe", "pipe"] });
  for (const f of [
    "src/app.js", "src/role.mjs", "src/savings-view.mjs",
    "src/presets.mjs", "src/live-log.mjs", "src/engine/cloud.mjs",
    "src/engine/config.mjs", "src/engine/engine.mjs",
    "src/engine/mock-engine.mjs", "src/engine/models.mjs",
  ]) {
    checkModule(read(f));
  }
});

test("pgHealth unwraps the health envelope before normalizing", () => {
  // Regression: the host embeds live-run's whole envelope
  // ({type:"health",health:{...}}) in m.health, so normalizing the envelope
  // itself read every row Missing. The handler must unwrap one level.
  const js = read("src/app.js");
  assert.ok(js.includes("(m.health && m.health.health) || m.health"), "envelope is unwrapped with a bare-object fallback");
  const handler = js.slice(js.indexOf('} else if (m.type === "pgHealth")'), js.indexOf('} else if (m.type === "hfTokenSaved")'));
  assert.ok(handler.includes("normalizeHealth(rawHealth)"), "normalized input is the unwrapped object");
  assert.ok(!handler.includes("normalizeHealth(m.health)"), "envelope is never normalized directly");
});

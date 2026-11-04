#!/usr/bin/env node
// Thin caller for the real Handoff engine. This file contains no routing,
// Guard, PII, grounding or verifier logic: it imports the engine's own
// modules, forces offline mode, streams stage events as JSON lines, prints
// one slim result envelope, and appends an outcome-only record to the log.
// Usage:
//   node tools/live-run.mjs --engine-dir <dir> (--prompt-file <f> | --prompt <t>)
//     [--file <abs path>] [--preset <id>] [--kind preset|free]
//     --data-dir <engine state dir> --log-path <live_results.jsonl>
//   node tools/live-run.mjs --engine-dir <dir> --health
import { readFile, mkdir, copyFile, rm } from "node:fs/promises";
import path from "node:path";
import { checkPython } from "./python-detect.mjs";
import { testCloudConnection } from "../src/engine/cloud.mjs";

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const out = (o) => console.log(JSON.stringify(o));
// Every line the desktop host reads must reach its stdout pipe before the
// process dies: console.log to a pipe is async, and process.exit() drops
// the pending flush (plus a teardown assert with live child handles). The
// Setup screen's eternal Missing rows were a 4 KB health line lost exactly
// this way: exit code 0, stdout empty, host fell back to {}. Always exit
// host-read paths through bye().
let finished = false;
function bye(o, code) {
  if (finished) return;
  finished = true;
  process.stdout.write(JSON.stringify(o) + "\n", () => process.exit(code));
}

if (args.includes("--help")) {
  console.log([
    "usage:",
    "  node tools/live-run.mjs --engine-dir <dir> (--prompt-file <f> | --prompt <t>)",
    "    [--file <abs path>] [--preset <id>] [--kind preset|free]",
    "    --data-dir <engine state dir> --log-path <live_results.json>",
    "  node tools/live-run.mjs --engine-dir <dir> --health",
    "  node tools/live-run.mjs --test-cloud",
    "",
    "--test-cloud makes one fixed one-word POST to the Meta Model API",
    "with MODEL_API_KEY (optional HANDOFF_CLOUD_URL override) and prints",
    "one cloudTest line. It never sends user content.",
  ].join("\n"));
  process.exit(0);
}

if (args.includes("--test-cloud")) {
  const r = await testCloudConnection({});
  bye({ type: "cloudTest", ...r }, r.ok ? 0 : 1);
}

// ---------------------------------------------------------------------------
// Offline guard: the child must never reach Meta, OpenRouter or any cloud.
// Cloud stays unreachable even if the operator environment holds keys.
for (const key of Object.keys(process.env)) {
  if (/meta_access|handoff_meta|handoff_live|openrouter|anthropic|openai_api|groq|xai_api|^hf_token$|huggingface_token/i.test(key)) {
    delete process.env[key];
  }
}

const engineDir = option("--engine-dir");
if (!engineDir) {
  bye({ type: "fatal", error: "missing --engine-dir" }, 2);
}
const mod = (rel) => import(pathToFileUrl(path.join(engineDir, rel)));
function pathToFileUrl(p) {
  return "file:///" + p.replace(/\\/g, "/");
}

// ---------------------------------------------------------------------------
// Health probe: python packages plus Prompt Guard asset readiness.
if (args.includes("--health")) {
  const health = await checkPython();
  try {
    const { promptGuardHealth } = await mod("src/privacy/prompt-guard.mjs");
    health.promptGuard = await promptGuardHealth();
  } catch (e) {
    health.promptGuard = { status: "PENDING", available: false, reason: "LOCAL_MODEL_UNAVAILABLE" };
  }
  try {
    // A live worker child keeps event-loop handles open and trips the
    // Windows teardown assert (abnormal exit code) after the flush.
    const guard = await mod("src/privacy/prompt-guard.mjs");
    if (guard && typeof guard.closePromptGuardWorkers === "function") {
      guard.closePromptGuardWorkers();
    }
  } catch { /* best effort; bye() still flushes first */ }
  bye({ type: "health", health }, 0);
}

// Python locating and readiness live in ./python-detect.mjs (same policy
// the desktop host mirrors in C#: py launcher newest >= 3.12 first,
// WindowsApps alias skipped, versions compared numerically).
// checkPython() with no deps uses the real spawner and process env.

// ---------------------------------------------------------------------------
// Live run.
const kind = option("--kind") === "free" ? "free" : "preset";
const preset = option("--preset") || null;
const dataDir = option("--data-dir") || path.join(process.cwd(), ".tmp", "engine-state");
const logPath = option("--log-path") || path.join(process.cwd(), "data", "live_results.json");
let question = option("--prompt") || "";
if (option("--prompt-file")) question = await readFile(option("--prompt-file"), "utf8");
question = String(question).slice(0, 8000);

function friendlyError(e) {
  const msg = String((e && e.message) || e || "");
  const code = (e && e.code) || "";
  if (/ECONNREFUSED|LOCAL_HTTP_ERROR|fetch failed|LOCAL_GUARD_HTTP_ERROR/i.test(msg + " " + code)) {
    return "The local model service (Ollama) is not answering at 127.0.0.1:11434. Open Setup to install and start the models.";
  }
  if (/Question must contain/i.test(msg)) return "Type a question of 1 to 8000 characters first.";
  return "The local engine could not finish this run (" + (code || "LOCAL_RUN_FAILED") + "). Nothing left this PC.";
}

export function summarizeResult(id, expect, slim) {
  return {
    id, expect: expect || null,
    route: slim.route, status: slim.status,
    confidence: slim.confidence ?? null, latencyMs: slim.latencyMs ?? null,
    error: slim.error || "",
    passed: slim.status !== "error",
  };
}

async function finishRun({ question: q, file, preset: pid, kind: k, emitEvents }) {
  let answered = null;
  const watch = (event) => {
    if (event && event.type === "answered" && event.data) answered = event.data;
    if (!emitEvents) return;
    const d = (event && event.data) || {};
    out({
      type: "event",
      event: {
        stage: event.type, step: event.step, caption: event.caption, actor: event.actor, at: event.at,
        data: { confidence: d.confidence ?? null, reason: d.reason ?? null, route: d.route ?? null, status: d.status ?? null },
      },
    });
  };
  const runInner = async () => {
    let retrievalEnabled = false;
    if (file) {
      // Runs are single-flight (the host holds one op slot), so a leftover
      // lock can only be crash debris; the engine message itself prescribes
      // removing exactly this file before retrying.
      await rm(path.join(dataDir, "ingest.lock"), { force: true });
      const intake = path.join(dataDir, "intake");
      await mkdir(intake, { recursive: true });
      const base = path.basename(file);
      await copyFile(file, path.join(intake, base));
      const { ingestFolder } = await mod("src/rag/ingest.mjs");
      await ingestFolder(intake, { dataDir });
      retrievalEnabled = true;
    }
    const { askRag } = await mod("src/rag/gateway.mjs");
    const started = Date.now();
    const result = await askRag(q, {
      dataDir, offlineMeta: true, localOnly: false, retrievalEnabled, onEvent: watch,
    });
    const qb = result.metrics ? result.metrics.questionOnlyBoundary : null;
    return {
      route: result.route, status: result.status, answer: result.answer,
      confidence: result.confidence ?? null, reason: result.reason || "",
      latencyMs: result.metrics ? result.metrics.latencyMs : Date.now() - started,
      retrievalQuality: result.retrievalQuality ?? null,
      evidenceCompleteness: result.evidenceCompleteness ?? null,
      localModel: result.localModelId || "",
      piiRedacted: result.metrics ? result.metrics.piiItemsRedacted ?? null : null,
      guardBlocks: result.metrics ? result.metrics.guardBlocks ?? null : null,
      boundary: qb ? {
        status: qb.status || null,
        blockedByLayer: qb.blockedByLayer || [],
        injectionPending: qb.injectionPending === true,
      } : null,
    };
  };
  const saveRecord = async (slim) => {
    const { buildRunRecord, appendRunRecord } = await import("../src/live-log.mjs");
    const record = buildRunRecord({
      kind: k, presetId: pid, promptChars: q.length,
      route: slim.route, status: slim.status, confidence: slim.confidence,
      latencyMs: slim.latencyMs, model: slim.localModel, error: slim.error || "",
    });
    await appendRunRecord(logPath, record).catch((e) => console.error("log append failed: " + e.message));
  };
  try {
    const slim = await runInner();
    out({ type: "result", result: slim });
    await saveRecord(slim);
    return slim;
  } catch (e) {
    const msg = String((e && e.message) || "");
    // The engine appends to its own repo log after emitting the final
    // answered event. Where that write is denied, the engine's own answer
    // already arrived: surface it instead of reporting a false failure.
    if (answered && answered.answer && /EPERM|EACCES|EROFS/i.test(msg)) {
      const slim = {
        route: answered.route || "unknown", status: answered.route || "unknown",
        answer: answered.answer, confidence: null,
        reason: "Engine log write was denied here; shown result is the engine's final answer.",
        latencyMs: answered.latencyMs ?? null,
        retrievalQuality: null, evidenceCompleteness: null, localModel: "",
        recovered: true,
      };
      out({ type: "result", result: slim });
      await saveRecord(slim);
      return slim;
    }
    const error = friendlyError(e);
    const slim = { route: "error", status: "error", answer: "", confidence: null, reason: "", latencyMs: null, retrievalQuality: null, evidenceCompleteness: null, localModel: "", error };
    out({ type: "result", result: slim });
    await saveRecord(slim).catch(() => {});
    return slim;
  }
}

if (args.includes("--livecheck")) {
  const { PRESETS } = await import("../src/presets.mjs");
  const { checkOllama } = await import("../src/engine/models.mjs");
  let mc = await checkOllama().catch((e) => ({ present: false, error: String((e && e.message) || e) }));
  if (process.env.HANDOFF_MODELS_TEST === "missing" && mc.present) {
    mc = { ...mc, models: (mc.models || []).map((m) => (m.name === "llama-guard3:8b" ? { ...m, present: false } : m)) };
  }
  out({
    type: "modelcheck", present: !!mc.present, version: mc.version || null, error: mc.error || "",
    models: (mc.models || []).map((m) => ({ name: m.name, present: !!m.present })),
  });
  const appRoot = path.resolve(path.dirname(process.argv[1]), "..");
  let failed = 0;
  for (const p of PRESETS) {
    const file = p.file ? path.join(appRoot, "data", "samples", path.basename(p.file)) : null;
    const slim = await finishRun({ question: p.prompt, file, preset: p.id, kind: "preset", emitEvents: false });
    const summary = summarizeResult(p.id, p.expect, slim);
    if (!summary.passed) failed++;
    out({ type: "livecheck", ...summary });
  }
  bye({ type: "livecheck-done", passed: PRESETS.length - failed, failed }, 0);
}

if (!finished) await finishRun({ question, file: option("--file") || null, preset, kind, emitEvents: true });

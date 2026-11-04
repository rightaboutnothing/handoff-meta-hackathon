// Handoff engine interface (Meta version).
// All pipeline logic sits behind this ONE interface. The app only imports
// from this file, never from a concrete engine directly.
//
// Swap the implementation with one config switch:
//   ENGINE in ./config.mjs: "mock" (default) or "real".
// The real engine (local Ollama models + cloud call to Muse Spark 1.3)
// must implement the same function signatures and result shape.
//
// Every function returns:
//   { status: "green" | "amber" | "red", reason, output, timings }
//   status:  green = pass, amber = passed with changes (redaction),
//            red = blocked or failed
//   reason:  short human readable explanation, always set on amber/red
//   output:  the value passed to the next stage
//   timings: { startedAt, endedAt, ms }

import { ENGINE } from "./config.mjs";
import * as mock from "./mock-engine.mjs";

function active() {
  if (ENGINE === "mock") return mock;
  // Real engine not implemented yet. Fail loudly instead of silently
  // falling back, so a bad config switch can never leak data.
  throw new Error(
    'Unknown ENGINE "' + ENGINE + '". Set ENGINE to "mock" in src/engine/config.mjs.'
  );
}

export function engineName() {
  return active().engineName();
}

export function checkInjection(input, opts) {
  return active().checkInjection(input, opts);
}

export function checkSafety(input, opts) {
  return active().checkSafety(input, opts);
}

export function rewritePrivacy(input, opts) {
  return active().rewritePrivacy(input, opts);
}

export function finalCheck(input, opts) {
  return active().finalCheck(input, opts);
}

export function sendToCloud(input, opts) {
  return active().sendToCloud(input, opts);
}

export function inboundCheck(input, opts) {
  return active().inboundCheck(input, opts);
}

export function restore(input, opts) {
  return active().restore(input, opts);
}

export function runPipeline(input, opts) {
  return active().runPipeline(input, opts);
}

export function loadSavings(opts) {
  return active().loadSavings(opts);
}

// Admin override policy. Only the app shell uses this, never the engine.
// Returns { allowed, reason }.
// A PII block is a hard no with no override, and so is a safety block. An
// admin may override ONLY a non-PII, non-safety false block (for example
// an injection false positive).
export function canOverride(blockResult, user) {
  return active().canOverride(blockResult, user);
}

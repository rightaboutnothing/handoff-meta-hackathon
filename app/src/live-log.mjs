// Live-run outcome log. The record carries outcome metadata only: route,
// status, confidence, latency, and sizes. Prompt text, answers, file names
// and file contents are never stored, so user input and synthetic PII in
// free-text runs cannot leak through this file. Pure module plus one small
// node append helper shared by the desktop runner and the tests.
export function buildRunRecord({ kind, presetId = null, promptChars = 0, route = "unknown", status = "unknown", confidence = null, latencyMs = null, error = "", model = "" }) {
  if (kind !== "preset" && kind !== "free") throw new Error("kind must be preset or free");
  return {
    v: 1,
    ts: new Date().toISOString(),
    kind,
    presetId: kind === "preset" ? presetId : null,
    promptChars: Number(promptChars) || 0,
    route: String(route || "unknown"),
    status: String(status || "unknown"),
    confidence: confidence === null || confidence === undefined ? null : Number(confidence),
    latencyMs: latencyMs === null || latencyMs === undefined ? null : Math.round(Number(latencyMs)),
    error: String(error || ""),
    model: String(model || ""),
  };
}

export async function appendRunRecord(logPath, record) {
  const { appendFile, mkdir } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  await mkdir(dirname(logPath), { recursive: true });
  await appendFile(logPath, JSON.stringify(record) + "\n", "utf8");
  return true;
}

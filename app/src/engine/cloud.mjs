// Minimal Muse Spark connectivity probe for the Settings cloud card.
// One fixed POST to {baseURL}/chat/completions (OpenAI-compatible, the
// same shape the engine's Meta route uses) with a one-word prompt that
// is NOT user content: no chat text, files, or prompts from the app are
// ever attached. A models-list GET cannot prove the key (that endpoint
// answers without auth), so the probe spends exactly one completion.
// Key comes from the explicit argument or process.env.MODEL_API_KEY
// (injected by the desktop host from local storage, or set manually as
// a fallback). Pure except for the injected fetch, so tests drive it.
export const CLOUD_BASE_URL = "https://api.meta.ai/v1";
export const CLOUD_MODEL = "muse-spark-1.3";
export const CLOUD_PROBE_TEXT = "ok";
// Cold TLS plus API latency cleared 11s on a good day: 20s aborted real
// retries. Single shot, never retried (a timed-out POST may still have
// executed server-side, so retrying could double-spend the probe).
export const CLOUD_TIMEOUT_MS = 60000;

function baseUrlOf(env) {
  const over = env && env.HANDOFF_CLOUD_URL;
  return (typeof over === "string" && over ? over : CLOUD_BASE_URL).replace(/\/+$/, "");
}

// Error text must never carry the key: some APIs echo a rejected key in
// their message, so every outward string is scrubbed and truncated.
function clean(text, key) {
  let s = String(text == null ? "" : text);
  if (key) s = s.split(key).join("[key]");
  s = s.replace(/\s+/g, " ").trim();
  return s.length > 160 ? s.slice(0, 160) + "..." : s;
}

function networkError(e, key, timeoutMs) {
  if (e && e.name === "AbortError") return "Network error: timed out after " + timeoutMs + "ms";
  const cause = e && e.cause;
  const detail = (cause && (cause.message || cause.code)) || (e && e.message) || "fetch failed";
  return "Network error: " + clean(detail, key);
}

export async function testCloudConnection(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const key = (o.key !== undefined ? o.key : env.MODEL_API_KEY) || "";
  if (!key) return { ok: false, error: "No key saved" };
  const run = o.fetchImpl || fetch;
  const timeoutMs = o.timeoutMs || CLOUD_TIMEOUT_MS;
  const started = Date.now();
  let res;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      res = await run(baseUrlOf(env) + "/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: CLOUD_MODEL,
          messages: [{ role: "user", content: CLOUD_PROBE_TEXT }],
          max_tokens: 1,
        }),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: networkError(e, key, timeoutMs) };
  }
  const latencyMs = Date.now() - started;
  if (res && res.status === 200) {
    let model = CLOUD_MODEL;
    try {
      const body = await res.json();
      const id = body && body.model;
      if (typeof id === "string" && id) model = id;
    } catch { /* keep configured name */ }
    return { ok: true, model, latencyMs };
  }
  if (res && res.status === 401) return { ok: false, error: "Invalid key" };
  if (res && res.status === 403) return { ok: false, error: "Access restricted" };
  if (res && res.status === 429) return { ok: false, error: "Rate limited" };
  let detail = "Error " + ((res && res.status) || "unknown");
  try {
    const parsed = JSON.parse(await res.text());
    const msg = parsed && parsed.error && (parsed.error.message || parsed.error.code);
    if (msg) detail += ": " + msg;
  } catch { /* status only */ }
  return { ok: false, error: clean(detail, key) };
}

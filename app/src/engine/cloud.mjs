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

function baseUrlOf(env) {
  const over = env && env.HANDOFF_CLOUD_URL;
  return (typeof over === "string" && over ? over : CLOUD_BASE_URL).replace(/\/+$/, "");
}

export async function testCloudConnection(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const key = (o.key !== undefined ? o.key : env.MODEL_API_KEY) || "";
  if (!key) return { ok: false, error: "No key saved" };
  const run = o.fetchImpl || fetch;
  const started = Date.now();
  let res;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs || 20000);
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
    return { ok: false, error: "Network error" };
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
  return { ok: false, error: "Error " + ((res && res.status) || "unknown") };
}

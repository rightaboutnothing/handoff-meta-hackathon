// Handoff local-model requirements and check logic (Meta-only stack).
// Pure module: network access is injected, so node tests pass a mock fetch
// and the page passes window.fetch. Nothing here imports engine internals.

export const OLLAMA_HOST = "http://127.0.0.1:11434";
export const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download";
export const PYTHON_DOWNLOAD_URL = "https://www.python.org/downloads/";
export const LLAMA_LICENCE_URL = "https://www.llama.com/license";
export const PROMPT_GUARD_REPO = "meta-llama/Llama-Prompt-Guard-2-86M";

// Exact model names the engine was tested with (config/rag.json).
export const OLLAMA_MODELS = [
  { name: "llama3.1:8b", use: "Local answers", size: "4.9 GB", licence: "Llama 3.1 Community Licence", gated: true },
  { name: "llama-guard3:8b", use: "Safety screening", size: "4.9 GB", licence: "Llama 3.1 Community Licence", gated: true },
  { name: "nomic-embed-text:v1.5", use: "Retrieval embeddings", size: "274 MB", licence: "Apache 2.0", gated: false },
];

export const PROMPT_GUARD_VARIANTS = [
  { id: "86m", modelId: "meta-llama/Llama-Prompt-Guard-2-86M", use: "Injection screening (primary)", size: "about 1.2 GB", gated: true },
  { id: "22m", modelId: "meta-llama/Llama-Prompt-Guard-2-22M", use: "Injection screening (comparison)", size: "about 300 MB", gated: true },
];

export const PYTHON_PACKAGES = ["torch", "transformers", "safetensors"];

// Check the Ollama runtime and the three required models.
// Returns { present, version, models:[{...spec, present}], error }.
export async function checkOllama(fetchImpl) {
  const get = fetchImpl || fetch;
  try {
    const v = await get(OLLAMA_HOST + "/api/version");
    if (!v.ok) return { present: false, version: null, models: [], error: "HTTP " + v.status };
    const version = (await v.json().catch(() => ({}))).version || "unknown";
    const t = await get(OLLAMA_HOST + "/api/tags");
    if (!t.ok) return { present: true, version, models: [], error: "HTTP " + t.status };
    const body = await t.json().catch(() => ({}));
    const names = (body.models || []).map((m) => m.name || m.model || "");
    return {
      present: true,
      version,
      error: "",
      models: OLLAMA_MODELS.map((m) => ({
        ...m,
        present: names.some((n) => n === m.name || n.endsWith("/" + m.name)),
      })),
    };
  } catch (e) {
    return { present: false, version: null, models: [], error: String((e && e.message) || e) };
  }
}

// Fold one Ollama /api/pull stream event into progress state.
// State: { total, completed, detail, done, failed, error }.
export function reducePullProgress(state, event) {
  const s = { total: 0, completed: 0, detail: "", done: false, failed: false, error: "", ...(state || {}) };
  if (!event || typeof event !== "object") return s;
  if (event.error) return { ...s, failed: true, error: String(event.error) };
  if (event.status === "success") return { ...s, done: true, completed: Math.max(s.completed, s.total), detail: "done" };
  const total = Number(event.total) || 0;
  const completed = Number(event.completed) || 0;
  if (total > 0) {
    return { ...s, total: Math.max(s.total, total), completed: Math.max(s.completed, completed), detail: String(event.status || s.detail) };
  }
  if (event.status) return { ...s, detail: String(event.status) };
  return s;
}

export function pullPercent(s) {
  if (!s || !(s.total > 0)) return 0;
  return Math.min(100, Math.round((s.completed / s.total) * 100));
}

// Merge an Ollama check with a host-reported Python/Prompt Guard health
// object into uniform setup-screen rows. py is null before the host check.
// py shape: { python:{present,version}, torch, transformers, safetensors,
//   promptGuard:{ "86m":{present}, "22m":{present} } } (package entries are
//   booleans, promptGuard entries are {present}).
// Row: { key, label, detail, size, licence, gated, state, action }.
// state: ready | missing | unknown. action: open-link | pull | pip-install |
// fetch-weights | none.
export function setupRows(ollama, py) {
  const rows = [];
  rows.push({
    key: "ollama", label: "Ollama runtime", detail: OLLAMA_DOWNLOAD_URL,
    size: "", licence: "", gated: false,
    state: !ollama ? "unknown" : ollama.present ? "ready" : "missing",
    action: ollama && !ollama.present ? "open-link" : "none",
  });
  for (const m of OLLAMA_MODELS) {
    const found = ollama && ollama.present
      ? (ollama.models || []).find((r) => r.name === m.name)
      : null;
    rows.push({
      key: "ollama:" + m.name, label: m.name + " (" + m.use + ")",
      detail: m.use, size: m.size, licence: m.licence, gated: m.gated,
      state: !ollama ? "unknown" : !ollama.present ? "missing" : found && found.present ? "ready" : "missing",
      action: ollama && ollama.present && !(found && found.present) ? "pull" : "none",
    });
  }
  const pkg = (n) => !py ? "unknown" : py[n] === true ? "ready" : "missing";
  rows.push({
    key: "python", label: "Python 3.12+",
    detail: py && py.python && py.python.version ? "v" + py.python.version : PYTHON_DOWNLOAD_URL,
    size: "", licence: "", gated: false,
    state: !py ? "unknown" : py.python && py.python.present ? "ready" : "missing",
    action: py && !(py.python && py.python.present) ? "open-link" : "none",
  });
  const pythonMissing = !!py && !(py.python && py.python.present);
  for (const n of PYTHON_PACKAGES) {
    rows.push({
      key: "pip:" + n, label: "Python package " + n, detail: "via pip (PyPI)",
      size: "", licence: "", gated: false, state: pkg(n),
      action: py && pkg(n) === "missing" ? "pip-install" : "none",
      pythonMissing,
    });
  }
  for (const v of PROMPT_GUARD_VARIANTS) {
    const present = py && py.promptGuard && py.promptGuard[v.id] && py.promptGuard[v.id].present;
    rows.push({
      key: "pg:" + v.id, label: v.modelId + " (" + v.use + ")",
      detail: v.use, size: v.size, licence: "Gated Hugging Face repo", gated: true,
      state: !py ? "unknown" : present ? "ready" : "missing",
      action: py && !present ? "fetch-weights" : "none",
    });
  }
  return rows;
}

export function allModelsReady(ollama, py) {
  if (!ollama || !ollama.present) return false;
  if (!(ollama.models || []).every((m) => m.present)) return false;
  if (!py || !(py.python && py.python.present)) return false;
  if (!PYTHON_PACKAGES.every((n) => py[n] === true)) return false;
  return PROMPT_GUARD_VARIANTS.every((v) => py.promptGuard && py.promptGuard[v.id] && py.promptGuard[v.id].present);
}

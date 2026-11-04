// Handoff Python locator (Meta-only stack): find one interpreter >= 3.12.
// Policy, newest first: HANDOFF_PYTHON override, the py launcher's newest
// 3.12+ install (`py -0p`), PATH pythons with the WindowsApps alias
// skipped, then conventional C:\Python3xx installs. Versions compare as
// major/minor NUMBERS (3.14 > 3.12); string comparison must never decide.
// Pure except for the injected spawner, so node tests drive it with fakes.
import { spawnSync as realSpawn } from "node:child_process";

export function parsePythonVersion(text) {
  const m = /Python\s+(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text || ""));
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: m[3] === undefined ? 0 : Number(m[3]) };
}

export function meetsMinimum(v) {
  return !!v && (v.major > 3 || (v.major === 3 && v.minor >= 12));
}

export function isAliasPath(p) {
  return /windowsapps/i.test(String(p || ""));
}

// Parse `py -0p` output into candidate exe paths. Real lines look like
// ` -V:3.14-64        C:\Python314\python.exe *`; parsing stays liberal
// (any absolute path token) so odd launcher layouts still resolve.
export function parsePyLauncherList(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    let m = /([A-Za-z]:\\[^\s"']*?\.exe)/i.exec(line);
    let p = m ? m[1] : null;
    if (!p) {
      const tok = (line.trim().split(/\s+/).pop() || "").replace(/\*$/, "");
      if (/^[A-Za-z]:\\/.test(tok)) p = tok;
    } else {
      p = p.replace(/\*$/, "");
    }
    if (p && !isAliasPath(p) && !out.includes(p)) out.push(p);
  }
  return out;
}

const newer = (a, b) => a.major !== b.major ? a.major > b.major : a.minor > b.minor;

export function findPython(deps, notes) {
  const spawn = (deps && deps.spawnSync) || realSpawn;
  const env = (deps && deps.env) || process.env;
  // Optional diagnostics: when every stage misses, the caller reports
  // these tokens on screen instead of a bare "not found". Stage names and
  // spawn codes only, never values, keys or full user paths.
  const note = (s) => { if (Array.isArray(notes)) notes.push(s); };
  const run = (label, exe, args) => {
    try {
      // Wrapper scripts (.bat/.cmd) need a shell; everything else spawns
      // directly. Args here are fixed safe tokens, never user text.
      const shell = /\.(?:bat|cmd)$/i.test(exe || "");
      const r = spawn(exe, args, shell
        ? { timeout: 15000, encoding: "utf8", windowsHide: true, shell: true }
        : { timeout: 15000, encoding: "utf8", windowsHide: true });
      if (r && r.status === 0) return String(r.stdout || "") + String(r.stderr || "");
      note(label + ":status-" + (r ? r.status : "null"));
    } catch (e) { note(label + ":" + (e && e.code ? e.code : "spawn-fail")); }
    return null;
  };
  // One probe: --version must succeed AND parse to >= 3.12 numerically.
  const probe = (label, exe) => {
    const t = run(label, exe, ["--version"]);
    if (t == null) return null;
    const v = parsePythonVersion(t);
    return meetsMinimum(v) ? { exe, version: v } : null;
  };
  if (env.HANDOFF_PYTHON && !isAliasPath(env.HANDOFF_PYTHON)) {
    const hit = probe("handoff-python", env.HANDOFF_PYTHON);
    note("handoff-python:" + (hit ? "hit" : "miss"));
    if (hit) return hit.exe;
  }
  const list = run("py-launcher", "py", ["-0p"]);
  if (list != null) {
    const cands = parsePyLauncherList(list);
    note("py-launcher:" + cands.length + "-cands");
    let best = null, usable = 0;
    for (const c of cands) {
      const hit = probe("py-cand", c);
      if (hit && (!best || newer(hit.version, best.version))) best = hit;
      if (hit) usable += 1;
    }
    note("py-launcher:" + usable + "-usable");
    if (best) return best.exe;
  }
  for (const name of ["python", "python3"]) {
    // Resolve through `where` so a live WindowsApps alias is skipped by
    // path instead of being executed; a dead alias fails the probe below.
    let paths = null;
    const w = run("where-" + name, "where", [name]);
    if (w != null) {
      paths = w.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !isAliasPath(s));
      note("where-" + name + ":" + paths.length + "-paths");
    } else {
      paths = [name];
    }
    for (const c of paths) {
      const hit = probe("path-cand", c);
      if (hit) return hit.exe;
    }
  }
  let conventional = 0;
  for (const c of ["C:\\Python312\\python.exe", "C:\\Python313\\python.exe", "C:\\Python314\\python.exe"]) {
    const hit = probe("conventional", c);
    if (hit) return hit.exe;
    conventional += 1;
  }
  note("conventional:" + conventional + "-missed");
  return null;
}

// Full readiness probe for the Setup screen: the interpreter version plus
// the three package imports, all through the ONE located interpreter.
// The version comes from a bare --version call (no imports), so a slow or
// missing torch never hides an installed Python. Each package imports in
// isolation with its own failure line, stdout is unbuffered and flushed per
// line, and hub/GPU side-channels are off, so even a timeout kill leaves
// every completed row parsed instead of reporting the machine bare.
const PACKAGE_PROBE_TIMEOUT_MS = 120000;
const PACKAGE_PROBE_NAMES = ["transformers", "safetensors", "torch"];

export function checkPython(deps) {
  const spawn = (deps && deps.spawnSync) || realSpawn;
  const baseEnv = (deps && deps.env) || process.env;
  const notes = [];
  const exe = findPython(deps, notes);
  if (!exe) {
    return {
      python: { present: false, debug: notes.slice(0, 8).join(", ") },
      torch: false, transformers: false, safetensors: false,
    };
  }
  const shell = /\.(?:bat|cmd)$/i.test(exe || "");
  let version = "";
  try {
    const v = spawn(exe, ["--version"], shell
      ? { timeout: 15000, encoding: "utf8", windowsHide: true, shell: true }
      : { timeout: 15000, encoding: "utf8", windowsHide: true });
    const parsed = parsePythonVersion(String((v && v.stdout) || "") + String((v && v.stderr) || ""));
    if (parsed) version = parsed.major + "." + parsed.minor + "." + parsed.patch;
  } catch { /* presence already proven; version stays empty */ }
  const script =
    "import sys, importlib\n" +
    "print('py:'+sys.version.split()[0], flush=True)\n" +
    PACKAGE_PROBE_NAMES.map((n) =>
      "try:\n" +
      "    print('" + n + ":'+importlib.import_module('" + n + "').__version__, flush=True)\n" +
      "except Exception:\n" +
      "    print('" + n + ":missing', flush=True)\n").join("");
  let lines = [];
  try {
    const probe = spawn(exe, ["-u", "-c", script], shell
      ? { timeout: PACKAGE_PROBE_TIMEOUT_MS, encoding: "utf8", windowsHide: true, shell: true,
          env: { ...baseEnv, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1",
            HF_HUB_DISABLE_TELEMETRY: "1", CUDA_VISIBLE_DEVICES: "" } }
      : { timeout: PACKAGE_PROBE_TIMEOUT_MS, encoding: "utf8", windowsHide: true,
          env: { ...baseEnv, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1",
            HF_HUB_DISABLE_TELEMETRY: "1", CUDA_VISIBLE_DEVICES: "" } });
    lines = String((probe && probe.stdout) || "").split("\n");
  } catch { /* killed or failed: parse whatever completed above */ }
  const val = (k) => {
    const l = lines.find((x) => x.startsWith(k + ":"));
    return l ? l.slice(k.length + 1).trim() : null;
  };
  const pyLine = val("py");
  if (pyLine) version = pyLine;
  const pkg = (n) => {
    const v = val(n);
    return v && v !== "missing" ? v : false;
  };
  return {
    python: { present: true, version, exe },
    torch: pkg("torch"),
    transformers: pkg("transformers"),
    safetensors: pkg("safetensors"),
  };
}

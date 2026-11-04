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

export function findPython(deps) {
  const spawn = (deps && deps.spawnSync) || realSpawn;
  const env = (deps && deps.env) || process.env;
  const run = (exe, args) => {
    try {
      // Wrapper scripts (.bat/.cmd) need a shell; everything else spawns
      // directly. Args here are fixed safe tokens, never user text.
      const shell = /\.(?:bat|cmd)$/i.test(exe || "");
      const r = spawn(exe, args, shell
        ? { timeout: 15000, encoding: "utf8", windowsHide: true, shell: true }
        : { timeout: 15000, encoding: "utf8", windowsHide: true });
      if (r && r.status === 0) return String(r.stdout || "") + String(r.stderr || "");
    } catch { /* next candidate */ }
    return null;
  };
  // One probe: --version must succeed AND parse to >= 3.12 numerically.
  const probe = (exe) => {
    const t = run(exe, ["--version"]);
    if (t == null) return null;
    const v = parsePythonVersion(t);
    return meetsMinimum(v) ? { exe, version: v } : null;
  };
  if (env.HANDOFF_PYTHON && !isAliasPath(env.HANDOFF_PYTHON)) {
    const hit = probe(env.HANDOFF_PYTHON);
    if (hit) return hit.exe;
  }
  const list = run("py", ["-0p"]);
  if (list != null) {
    let best = null;
    for (const c of parsePyLauncherList(list)) {
      const hit = probe(c);
      if (hit && (!best || newer(hit.version, best.version))) best = hit;
    }
    if (best) return best.exe;
  }
  for (const name of ["python", "python3"]) {
    // Resolve through `where` so a live WindowsApps alias is skipped by
    // path instead of being executed; a dead alias fails the probe below.
    let paths = null;
    const w = run("where", [name]);
    if (w != null) {
      paths = w.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !isAliasPath(s));
    } else {
      paths = [name];
    }
    for (const c of paths) {
      const hit = probe(c);
      if (hit) return hit.exe;
    }
  }
  for (const c of ["C:\\Python312\\python.exe", "C:\\Python313\\python.exe", "C:\\Python314\\python.exe"]) {
    const hit = probe(c);
    if (hit) return hit.exe;
  }
  return null;
}

// Full readiness probe for the Setup screen: version plus the three
// package imports, all through the ONE located interpreter.
export function checkPython(deps) {
  const spawn = (deps && deps.spawnSync) || realSpawn;
  const exe = findPython(deps);
  if (!exe) return { python: { present: false }, torch: false, transformers: false, safetensors: false };
  const shell = /\.(?:bat|cmd)$/i.test(exe || "");
  const probe = spawn(exe, ["-c",
    "import sys, importlib;" +
    "print('py:'+sys.version.split()[0]);" +
    "print('torch:'+importlib.import_module('torch').__version__);" +
    "print('transformers:'+importlib.import_module('transformers').__version__);" +
    "print('safetensors:'+importlib.import_module('safetensors').__version__);",
  ], shell
    ? { timeout: 60000, encoding: "utf8", windowsHide: true, shell: true }
    : { timeout: 60000, encoding: "utf8", windowsHide: true });
  const lines = String((probe && probe.stdout) || "").split("\n");
  const val = (k) => {
    const l = lines.find((x) => x.startsWith(k + ":"));
    return l ? l.slice(k.length + 1).trim() : null;
  };
  const version = val("py");
  if (!version) return { python: { present: false }, torch: false, transformers: false, safetensors: false };
  return {
    python: { present: true, version, exe },
    torch: val("torch") || false,
    transformers: val("transformers") || false,
    safetensors: val("safetensors") || false,
  };
}

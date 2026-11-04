// Python locator contract: numeric >= 3.12 gating, py-launcher newest
// wins, WindowsApps alias skipped. Pure units use a stub spawner;
// one subprocess proves live-run --health honors HANDOFF_PYTHON.
// Run with: node --test tests/python-detect.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePythonVersion, meetsMinimum, isAliasPath, parsePyLauncherList,
  findPython, checkPython,
} from "../tools/python-detect.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("versions parse and compare numerically (3.14 beats 3.12)", () => {
  assert.deepEqual(parsePythonVersion("Python 3.14.6"), { major: 3, minor: 14, patch: 6 });
  assert.deepEqual(parsePythonVersion("Python 3.12.0\r\n"), { major: 3, minor: 12, patch: 0 });
  assert.equal(parsePythonVersion("no python here"), null);
  assert.ok(meetsMinimum({ major: 3, minor: 14 }));
  assert.ok(meetsMinimum({ major: 3, minor: 12 }));
  assert.ok(!meetsMinimum({ major: 3, minor: 11 }));
  assert.ok(!meetsMinimum({ major: 2, minor: 7 }));
  assert.ok(meetsMinimum({ major: 4, minor: 0 }));
});

test("windows store alias paths are recognized", () => {
  assert.ok(isAliasPath("C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe"));
  assert.ok(!isAliasPath("C:\\Python314\\python.exe"));
  assert.ok(!isAliasPath("C:\\Python312\\python.exe"));
});

test("py launcher list parses and newest supported wins", () => {
  const list = [
    "Installed Pythons found by py Launcher for Windows",
    " -V:3.11-64        C:\\Python311\\python.exe",
    " -V:3.14-64        C:\\Python314\\python.exe *",
    " -V:3.12-64        C:\\Python312\\python.exe",
  ].join("\r\n");
  assert.deepEqual(parsePyLauncherList(list), [
    "C:\\Python311\\python.exe",
    "C:\\Python314\\python.exe",
    "C:\\Python312\\python.exe",
  ]);
  const versions = {
    "C:\\Python311\\python.exe": "Python 3.11.9",
    "C:\\Python314\\python.exe": "Python 3.14.6",
    "C:\\Python312\\python.exe": "Python 3.12.10",
  };
  const stub = (exe, args) => {
    if (exe === "py" && args[0] === "-0p") return { status: 0, stdout: list, stderr: "" };
    if (args[0] === "--version" && versions[exe]) return { status: 0, stdout: versions[exe], stderr: "" };
    return { status: 1, stdout: "", stderr: "" };
  };
  assert.equal(findPython({ spawnSync: stub, env: {} }), "C:\\Python314\\python.exe");
});

test("alias entries and sub-3.12 installs never win", () => {
  const list = [
    " -V:3.13-64        C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe *",
    " -V:3.11-64        C:\\Python311\\python.exe",
  ].join("\r\n");
  const stub = (exe, args) => {
    if (exe === "py" && args[0] === "-0p") return { status: 0, stdout: list, stderr: "" };
    if (exe === "where") return { status: 1, stdout: "", stderr: "" };
    if (args[0] === "--version" && exe === "C:\\Python311\\python.exe") {
      return { status: 0, stdout: "Python 3.11.9", stderr: "" };
    }
    return { status: 1, stdout: "", stderr: "" };
  };
  // Nothing qualifies: alias skipped, 3.11 rejected, PATH/conventional absent.
  assert.equal(findPython({ spawnSync: stub, env: {} }), null);
});

test("HANDOFF_PYTHON override wins when it reports 3.12+", () => {
  const stub = (exe, args) => {
    if (exe === "C:\\Custom\\python.exe" && args[0] === "--version") {
      return { status: 0, stdout: "Python 3.12.3", stderr: "" };
    }
    throw new Error("should not probe anything else: " + exe);
  };
  assert.equal(
    findPython({ spawnSync: stub, env: { HANDOFF_PYTHON: "C:\\Custom\\python.exe" } }),
    "C:\\Custom\\python.exe");
});

test("a killed package probe still reports the interpreter", () => {
  // Slow first import (cold torch + Defender) killed at timeout: today's
  // bug reported every row Missing although Python exists.
  const stub = (exe, args) => {
    if (args.includes("-c")) return { status: null, signal: "SIGTERM", stdout: "", stderr: "" };
    if (exe === "py") return { status: 0, stdout: " -V:3.14-64        C:\\Py314\\python.exe *", stderr: "" };
    if (exe === "where") return { status: 1, stdout: "", stderr: "" };
    return { status: 0, stdout: "Python 3.14.6\n", stderr: "" };
  };
  const r = checkPython({ spawnSync: stub, env: {} });
  assert.equal(r.python.present, true);
  assert.equal(r.python.version, "3.14.6");
  assert.equal(r.torch, false);
  assert.equal(r.transformers, false);
  assert.equal(r.safetensors, false);
});

test("a total miss reports stage tokens, never paths", () => {
  const stub = () => { const e = new Error("nope"); e.code = "ENOENT"; throw e; };
  const r = checkPython({ spawnSync: stub, env: {} });
  assert.equal(r.python.present, false);
  const d = r.python.debug;
  assert.ok(d.includes("py-launcher:ENOENT"), "launcher failure named: " + d);
  assert.ok(d.includes("conventional:ENOENT"), "conventional sweep named: " + d);
  assert.ok(!d.includes("C:\\"), "no paths leak into diagnostics");
});

test("one missing package does not hide the rest", () => {
  // Fast ImportError AFTER the version line: torch absent, rest present.
  const stub = (exe, args) => {
    if (args.includes("-c") && !args.includes("--version")) {
      return {
        status: 1, stdout: "py:3.14.6\ntransformers:5.22.1\nsafetensors:0.8.0\n",
        stderr: "ModuleNotFoundError: No module named 'torch'\n",
      };
    }
    if (exe === "py") return { status: 0, stdout: " -V:3.14-64        C:\\Py314\\python.exe *", stderr: "" };
    if (exe === "where") return { status: 1, stdout: "", stderr: "" };
    return { status: 0, stdout: "Python 3.14.6\n", stderr: "" };
  };
  const r = checkPython({ spawnSync: stub, env: {} });
  assert.equal(r.python.present, true);
  assert.equal(r.python.version, "3.14.6");
  assert.equal(r.torch, false);
  assert.equal(r.transformers, "5.22.1");
  assert.equal(r.safetensors, "0.8.0");
});

test("live-run --health honors HANDOFF_PYTHON end to end", () => {
  // Repo scratch, not os.tmpdir: the sandbox user cannot always write
  // another account's temp (mirrors the C# WorkRoot fallback). The scratch
  // root may not exist on a fresh clone, so create it first.
  mkdirSync(join(root, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(root, ".tmp", "pydetect-"));
  try {
    const bat = join(dir, "fakepy.bat");
    writeFileSync(bat, [
      "@echo off",
      "echo %* | findstr /C:\"-c\" >nul",
      "if %errorlevel%==0 (",
      "  echo py:%FAKE_PY_VERSION%",
      "  echo torch:9.9.9+fake",
      "  echo transformers:9.9.9",
      "  echo safetensors:9.9.9",
      ") else (",
      "  echo Python %FAKE_PY_VERSION%",
      ")",
      "",
    ].join("\r\n"));
    const emptyEngine = mkdtempSync(join(root, ".tmp", "pyeng-"));
    try {
      const raw = execFileSync("node", [join(root, "tools", "live-run.mjs"),
        "--engine-dir", emptyEngine, "--health"],
        {
          encoding: "utf8", timeout: 90000, windowsHide: true,
          env: { ...process.env, HANDOFF_PYTHON: bat, FAKE_PY_VERSION: "3.14.0" },
        });
      const envelope = JSON.parse(raw.split("\n").find((l) => l.trim().startsWith("{")));
      assert.equal(envelope.type, "health");
      const health = envelope.health;
      assert.equal(health.python.present, true);
      assert.equal(health.python.version, "3.14.0");
      assert.equal(health.python.exe, bat);
    } finally {
      rmSync(emptyEngine, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

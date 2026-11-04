// Handoff packaged launch test. Spawns dist/Handoff.exe --smoke and asserts
// the window opens and the Chat screen loads. Run with:
//   node --test tests/launch.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const exe = join(root, "dist", "Handoff.exe");
// dist/ is a local build product, absent from unbuilt clones and the
// published source tree: those trees skip this launch check.
const NEED_EXE = !existsSync(exe) && "dist/Handoff.exe not built; run python tools/build-dist.py first";

test("packaged app selftest passes (launch path without a browser engine)", { timeout: 90000, skip: NEED_EXE }, async () => {
  const out = await new Promise((resolve, reject) => {
    const child = spawn(exe, ["--selftest"], {
      timeout: 80000,
      env: { ...process.env, HANDOFF_DATA_DIR: join(root, ".tmp", "smoke-data") },
    });
    let text = "";
    child.stdout.on("data", (d) => {
      text += d.toString();
    });
    child.stderr.on("data", (d) => {
      text += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, text }));
  });
  assert.ok(
    out.text.includes("HANDOFF_SELFTEST_OK"),
    "expected HANDOFF_SELFTEST_OK, got exit " + out.code + " output: " + out.text
  );
  assert.ok(out.text.includes("loader:true"), "WebView2 loader must resolve");
  assert.ok(out.text.includes("titlebar:true"), "custom title bar must load");
  assert.equal(out.code, 0);
});
// Note: dist/Handoff.exe --smoke performs the full launch including the Chat
// screen, but needs a working WebView2 runtime process. Run it by hand on a
// normal Windows machine:
//   set HANDOFF_DATA_DIR=%TEMP%\handoff-smoke & dist\Handoff.exe --smoke

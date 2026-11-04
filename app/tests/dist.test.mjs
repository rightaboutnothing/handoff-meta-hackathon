// Handoff dist completeness test. Fails when any file the packaged app
// needs is missing from dist, so a broken mirror can never ship quietly.
// Keep REQUIRED in sync with host/AppPaths.cs and tools/build-dist.py.
// AppPaths.Required is the startup gate (window-critical files only);
// the runner, weight fetcher and sample files below ship in dist and are
// verified here, with clear runtime errors if one is missing later.
// Run with: node --test tests/dist.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
// dist/ is a local build product, absent from unbuilt clones and the
// published source tree: those trees skip these packaging checks.
const NEED_DIST = !existsSync(dist) && "dist/ not built; run python tools/build-dist.py first";

const REQUIRED = [
  "Handoff.exe",
  "Microsoft.Web.WebView2.Core.dll",
  "Microsoft.Web.WebView2.WinForms.dll",
  "WebView2Loader.dll",
  "app/index.html",
  "app/styles.css",
  "app/src/app.js",
  "app/src/role.mjs",
  "app/src/engine/engine.mjs",
  "app/src/engine/config.mjs",
  "app/src/engine/mock-engine.mjs",
  "app/src/engine/models.mjs",
  "app/src/engine/cloud.mjs",
  "app/src/presets.mjs",
  "app/src/live-log.mjs",
  "app/src/savings-view.mjs",
  "app/tools/live-run.mjs",
  "app/tools/python-detect.mjs",
  "app/tools/fetch-prompt-guard.py",
  "app/data/savings.json",
  "app/data/samples/customers.csv",
  "app/data/samples/delivery-notes.txt",
  "app/assets/handoff-mark.svg",
  "app/assets/handoff-logo.svg",
  "app/assets/handoff-logo-dark.svg",
  "app/assets/logo.png",
];

test("dist ships every file the window needs", { skip: NEED_DIST }, () => {
  const missing = REQUIRED.filter((rel) => !existsSync(join(dist, rel)));
  assert.deepEqual(missing, [], "missing from dist: " + missing.join(", "));
});

test("dist UI files are non-empty and savings data is example-marked", { skip: NEED_DIST }, async () => {
  for (const rel of REQUIRED) {
    if (rel === "Handoff.exe") continue;
    const st = statSync(join(dist, rel));
    assert.ok(st.size > 0, rel + " must not be empty");
  }
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(join(dist, "app/index.html"), "utf8");
  assert.ok(html.includes("screen-chat"), "index.html must contain the Chat screen");
  assert.ok(html.includes("brand-logo"), "index.html must contain the brand logo");
  const savings = JSON.parse(readFileSync(join(dist, "app/data/savings.json"), "utf8"));
  assert.equal(savings.example, true, "shipped savings.json must stay example-marked");
});

test("every static import in shipped modules resolves to a shipped file", { skip: NEED_DIST }, async () => {
  // Regression: tools/python-detect.mjs and src/engine/cloud.mjs were once
  // imported by live-run.mjs but missing from dist, so every --health and
  // --test-cloud run died on import with no stdout. This walks the import
  // closure of the shipped UI tree (not dist, which may lag the sources).
  const { readFileSync } = await import("node:fs");
  const shipped = new Set(REQUIRED.filter((r) => r.endsWith(".mjs") || r.endsWith(".js"))
    .map((r) => r.replace(/^app\//, "")));
  const seen = new Set();
  const queue = [...shipped].filter((r) => r.startsWith("src/") || r.startsWith("tools/"));
  const missing = [];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    let text = "";
    try { text = readFileSync(join(root, rel), "utf8"); } catch { continue; }
    for (const m of text.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      const target = posixNormalize(posixDir(rel) + "/" + m[1]);
      if (target.startsWith("node:")) continue;
      if (!shipped.has(target)) missing.push(rel + " imports " + m[1]);
      else if (!seen.has(target)) queue.push(target);
    }
  }
  assert.deepEqual(missing, [], "unshipped imports: " + missing.join("; "));

  function posixDir(p) { return p.split("/").slice(0, -1).join("/"); }
  function posixNormalize(p) {
    const parts = [];
    for (const seg of p.split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return parts.join("/");
  }
});

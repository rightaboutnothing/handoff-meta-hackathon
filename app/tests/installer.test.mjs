// Installer regression tests: dist/HandoffSetup.exe is a real offline-built
// setup that installs per-user, registers an uninstaller, checks official
// prerequisites only, bundles no model weights, and keeps data removal
// opt-in. Static contract checks in the repo's usual style; the live
// install/uninstall run happens on a real desktop. Run with:
//   node --test tests/installer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");

const cs = read("setup/SetupForm.cs") + read("setup/Program.cs") +
  read("setup/SetupWizard.cs") + read("setup/SetupControls.cs") + read("setup/Prereqs.cs");
const build = read("tools/build-installer.py");
// dist/ is a local build product and the app README stays out of the
// published tree: unbuilt clones skip the checks that need them.
const NEED_SETUP_EXE = !existsSync(join(root, "dist", "HandoffSetup.exe")) &&
  "dist/HandoffSetup.exe not built; run python tools/build-installer.py first";
const NEED_DIST = !existsSync(join(root, "dist")) &&
  "dist/ not built; run python tools/build-dist.py first";
const NEED_APP_README = !existsSync(join(root, "README.md")) &&
  "app README is not published; install docs live in the repo root README";

test("setup sources and build script exist", () => {
  for (const f of ["setup/HandoffSetup.csproj", "setup/Program.cs",
    "setup/SetupForm.cs", "tools/build-installer.py"]) {
    assert.ok(existsSync(join(root, f)), f + " exists");
  }
  assert.ok(read("setup/HandoffSetup.csproj").includes("payload.zip"), "payload is embedded");
});

test("installer exe is a real freshly built binary", { skip: NEED_SETUP_EXE }, () => {
  const p = join(root, "dist/HandoffSetup.exe");
  assert.ok(existsSync(p), "dist/HandoffSetup.exe exists");
  const head = readFileSync(p).subarray(0, 2).toString("binary");
  assert.equal(head, "MZ", "exe has a PE header");
  const size = statSync(p).size;
  assert.ok(size > 200000 && size < 50 * 1024 * 1024, "plausible setup size, got " + size);
});

test("payload is the dist folder only, never model weights", { skip: NEED_DIST }, () => {
  assert.ok(build.includes('DIST / "Handoff.exe"'), "payload requires a fresh dist build");
  assert.ok(build.includes("relative_to(DIST)"), "payload mirrors dist paths");
  const banned = [".gguf", ".safetensors", ".onnx", ".pt"];
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const full = join(d, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
  for (const f of walk(join(root, "dist"))) {
    assert.ok(!banned.some((ext) => f.endsWith(ext)), "no weights shipped: " + f);
  }
});

test("install is per-user with no admin paths", () => {
  assert.ok(cs.includes("LocalApplicationData"), "default root is the user profile");
  assert.ok(cs.includes('"Programs", "Handoff"'), "default folder is LocalAppData Programs Handoff");
  assert.ok(!cs.includes("Program Files"), "never Program Files, so no admin rights are needed");
  assert.ok(cs.includes("CurrentUser"), "uninstaller registers per-user");
  assert.ok(cs.includes("Uninstall\\Handoff"), "apps and features key name is Handoff");
});

test("shortcuts and launch-at-end exist", () => {
  assert.ok(cs.includes("Handoff.lnk"), "start menu shortcut is created");
  assert.ok(cs.includes("DesktopLink"), "optional desktop shortcut exists");
  assert.ok(cs.includes("Launch Handoff"), "finish page offers to launch");
});

test("data removal is opt-in and defaults to keep", () => {
  assert.ok(cs.includes("data.Checked = false"), "uninstall keeps data unless ticked");
  assert.ok(cs.includes("/removedata"), "silent data removal needs an explicit flag");
  assert.ok(cs.includes("ModelNames"), "only our own models are ever removed");
  for (const m of ["llama3.1:8b", "llama-guard3:8b", "nomic-embed-text:v1.5"]) {
    assert.ok(cs.includes(m), "known model listed: " + m);
  }
});

test("prerequisite links are official domains only", () => {
  const urls = [...cs.matchAll(/https:\/\/[A-Za-z0-9./_-]+/g)].map((m) => m[0]);
  assert.ok(urls.length >= 4, "prerequisite pages are linked, got " + urls.length);
  const hosts = ["developer.microsoft.com", "go.microsoft.com", "www.python.org", "ollama.com", "nodejs.org"];
  for (const u of urls) {
    assert.ok(hosts.some((h) => u.includes(h)), "official link only: " + u);
  }
  for (const exe of ["WebView2", "Node", "Python", "Ollama"]) {
    assert.ok(cs.includes(exe), "prerequisite is checked: " + exe);
  }
});

test("disk gate and download size are stated", () => {
  assert.ok(cs.includes("15L * 1024 * 1024 * 1024"), "install needs about 15 GB free");
  assert.ok(cs.includes("11.5 GB"), "first-run download size is shown");
});

test("installed app launches live, never mock", () => {
  assert.ok(!cs.includes("--mock") && !cs.includes("mock=1"), "setup never enables mock mode");
  assert.ok(cs.includes("InstalledExe(dir)"), "finish launches the installed exe");
});

test("silent and uninstall flags exist", () => {
  for (const flag of ["/silent", "/uninstall", "/dir", "/nodesktop", "/removedata"]) {
    assert.ok(cs.includes('"' + flag + '"'), "flag exists: " + flag);
  }
});

test("README documents install, SmartScreen and uninstall", { skip: NEED_APP_README }, () => {
  const md = read("README.md");
  assert.ok(md.includes("## Install (Windows)"), "INSTALL section exists");
  assert.ok(md.includes("dist\\HandoffSetup.exe"), "installer path is named");
  assert.ok(md.includes("More info"), "SmartScreen path is documented");
  assert.ok(md.includes("Run anyway"), "SmartScreen path is documented");
  assert.ok(md.includes("Apps and Features"), "uninstall path is documented");
  assert.ok(md.includes("defaults to keep"), "keep-by-default is documented");
});

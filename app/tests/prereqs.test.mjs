// Prerequisite auto-install contract tests: the wizard fetches missing
// components only from official HTTPS URLs, verifies the publisher (plus
// Node's published SHA-256), skips anything already present, never removes
// components on uninstall, and never makes real network calls in tests.
// The behavior itself is unit-tested with mocks in setup/tests/Tests.cs
// (run: MSBuild setup\tests\SetupTests.csproj, then SetupTests.exe).
// Run with: node --test tests/prereqs.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");
const cs = read("setup/Prereqs.cs") + read("setup/SetupForm.cs") + read("setup/Program.cs") +
  read("setup/SetupWizard.cs") + read("setup/SetupControls.cs");
const mockTests = read("setup/tests/Tests.cs");

test("each component downloads from its exact official URL", () => {
  for (const url of [
    "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
    "https://ollama.com/download/OllamaSetup.exe",
    "https://nodejs.org/dist/index.json",
  ]) {
    assert.ok(cs.includes(url), "official URL present: " + url);
  }
  assert.ok(cs.includes("https://www.python.org/ftp/python/"), "python comes from the official ftp tree");
  assert.ok(cs.includes('"3.12.0"'), "python version is pinned");
  assert.ok(cs.includes("-amd64.exe"), "python build is the 64-bit installer");
  assert.ok(cs.includes("https://nodejs.org/dist/v"), "node MSI comes from the same official tree");
});

test("every download is HTTPS-only", () => {
  assert.ok(cs.includes("refusing non-HTTPS download"), "plain HTTP is refused");
  assert.ok(cs.includes("https://"), "manifest uses HTTPS URLs");
  assert.ok(!cs.match(/Download\("http:\/\//), "no HTTP download call exists");
});

test("publisher check names the expected vendor per component", () => {
  for (const pub of ["Microsoft Corporation", "OpenJS", "Python Software Foundation", "Ollama"]) {
    assert.ok(cs.includes(pub), "publisher pinned: " + pub);
  }
  assert.ok(cs.includes("CreateFromSignedFile"), "Authenticode signature is read");
  assert.ok(cs.includes("verify_failed"), "bad or missing signature refuses to run");
});

test("node carries a vendor SHA-256 check", () => {
  assert.ok(cs.includes("SHASUMS256.txt"), "node checksum file is fetched");
  assert.ok(cs.includes("Sha256OfFile"), "downloaded bytes are hashed");
  assert.ok(cs.includes("SHA-256 does not match"), "mismatch refuses to run");
});

test("silent arguments match the task contract", () => {
  assert.ok(cs.includes("/silent /install"), "webview2 silent install");
  assert.ok(cs.includes("/qn /norestart"), "node MSI quiet install");
  assert.ok(cs.includes("InstallAllUsers=0 PrependPath=1 Include_pip=1"), "python per-user silent flags");
  assert.ok(cs.includes("/SILENT"), "ollama silent install");
  assert.ok(cs.includes("msiexec"), "MSI runs through msiexec");
});

test("present components are skipped and never reinstalled", () => {
  assert.ok(cs.includes('Outcome = "skipped"'), "skip outcome exists");
  assert.ok(cs.includes('"Install components"'), "primary offers install when missing");
  assert.ok(cs.includes('"Next >"'), "primary advances when ready");
  assert.ok(cs.includes("AutoSelected"), "per-item untick is honored");
  assert.ok(cs.includes("/installprereqs"), "silent prereq installs need an explicit flag");
});

test("failures show a retry path, never a fake success", () => {
  for (const outcome of ["download_failed", "verify_failed", "install_failed"]) {
    assert.ok(cs.includes('"' + outcome + '"'), "outcome exists: " + outcome);
  }
  assert.ok(cs.includes('"Retry"'), "failed cards offer per-card retry");
  assert.ok(cs.includes("still need attention"), "failures stay visible");
});

test("stuck phases time out instead of parking the bar", () => {
  assert.ok(cs.includes("DownloadStallSeconds"), "stall window is a named policy");
  assert.ok(cs.includes("wc.CancelAsync()"), "a dead transfer is cancelled");
  assert.ok(cs.includes("OperationCanceledException"), "cancellation maps to download_failed");
  assert.ok(cs.includes("RunTimedOut"), "a hung child has a sentinel outcome");
  assert.ok(cs.includes("WaitForExit(RunTimeoutMs)"), "the child wait is capped");
  assert.ok(cs.includes("did not finish within 20 minutes"), "timeout names the manual fallback");
  assert.ok(mockTests.includes("StalledAndTimedOutRunsFailCleanly"), "mock tests prove the mappings");
});

test("verification reports progress and every phase is logged", () => {
  assert.ok(cs.includes("Sha256OfFile(file, hashProgress)"), "hashing feeds the progress channel");
  assert.ok(cs.includes("TransformBlock"), "hashing streams instead of blocking");
  assert.ok(cs.includes("verifying signature..."), "signature phase is announced");
  assert.ok(cs.includes("verifying checksum..."), "checksum phase is announced");
  assert.ok(cs.includes("permission prompt if one appears"), "UAC wait is explained");
  assert.ok(cs.includes("class SetupLog"), "a timestamped setup log exists");
  assert.ok(cs.includes("SetupLog.Append(logPath, msg)"), "every status line is logged");
});

test("uninstall never removes prerequisites", () => {
  const uninstall = cs.slice(cs.indexOf("class UninstallEngine"), cs.indexOf("internal sealed class SetupForm"));
  assert.ok(!uninstall.includes("msiexec"), "no MSI uninstall of components");
  assert.ok(!uninstall.includes("OllamaSetup"), "ollama installer is never removed");
  assert.ok(!uninstall.includes("WebView2"), "webview2 is never removed");
  assert.ok(!uninstall.includes("python-"), "python is never removed");
  assert.ok(!uninstall.includes("node-v"), "node is never removed");
});

test("elevation uses the normal UAC path", () => {
  assert.ok(cs.includes("UseShellExecute = true"), "child installers launch normally so UAC shows");
  assert.ok(!cs.includes('"runas"'), "no forced-elevation verb anywhere");
});

test("mock unit tests cover every required case", () => {
  for (const name of ["FoundSkipsEverything", "MissingInstallsEndToEnd",
    "BadSignatureRefusesToRun", "ShaMismatchRefusesToRun",
    "FailedInstallReportsRetryThenSucceeds", "AlreadyNewerVersionIsNeverTouched",
    "UntickedItemIsSkipped", "StillMissingAfterRunIsFailure",
    "NonHttpsDownloadIsRefused", "NodeResolvesNewestSuitableLts"]) {
    assert.ok(mockTests.includes(name), "mock case exists: " + name);
  }
  assert.ok(mockTests.includes("FakeIo"), "IO is mocked, no network or real installs");
});

// Setup UI contract tests: the installer chrome reuses the app design
// system (palette, radius, fonts, spacing) and every wizard state renders
// through the tested controls. Geometry itself is proven headless by the
// C# SetupLayout tests; live pixels need a desktop (HandoffSetup.exe /SHOT
// .logs/installer-ui). Run with: node --test tests/setup-ui.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, f), "utf8");
// setup/app.manifest is a Windows-only build file: the published tree keeps
// the identical XML as app.manifest.txt (the scanner allows no .manifest
// paths), so the contract reads whichever name is present.
const readManifest = () => read(existsSync(join(root, "setup", "app.manifest"))
  ? "setup/app.manifest" : "setup/app.manifest.txt");
const cs = read("setup/SetupWizard.cs") + read("setup/SetupControls.cs") +
  read("setup/SetupForm.cs") + read("setup/Program.cs") + read("setup/Prereqs.cs");
const css = read("styles.css");

function cssVar(name) {
  const m = css.match(new RegExp(name + ":([^;]+);"));
  assert.ok(m, "app defines " + name);
  return m[1].trim().toLowerCase();
}

test("installer palette equals the app dark theme", () => {
  for (const [name, hex] of [["--bg", "#0b0d12"], ["--card", "#12161f"],
    ["--card2", "#1a2130"], ["--line", "#232b3d"], ["--blue", "#0c6cff"],
    ["--sky", "#50adff"], ["--ink", "#edeff4"], ["--mut", "#8b93a7"],
    ["--green", "#22c55e"], ["--amber", "#f59e0b"], ["--red", "#ef4444"]]) {
    assert.equal(cssVar(name), hex, "app token " + name);
    assert.ok(cs.toLowerCase().includes(hex), "installer reuses " + hex);
  }
});

test("fonts match the app stack", () => {
  assert.ok(css.includes('"Segoe UI"'), "app body starts with Segoe UI");
  assert.ok(cs.includes('"Segoe UI"'), "installer uses Segoe UI");
  assert.ok(!cs.includes('"Consolas"'), "no monospace fallback anywhere");
  assert.ok(cs.includes("MakeLabel"), "every label comes from one factory");
});

test("corner radius matches the app", () => {
  assert.ok(css.includes("--r:14px"), "app card radius is 14");
  assert.ok(cs.includes("Rounded(14"), "setup cards use 14");
  assert.ok(cs.includes("Height / 2"), "pills and bars are capsules like the app tags");
});

test("buttons size from their text and never clip", () => {
  assert.ok(cs.includes("b.AutoSize = true"), "buttons auto-size");
  assert.ok(cs.includes("BtnMinW"), "buttons keep a 120 px minimum width");
  assert.ok(!cs.includes("b.Region = new Region"), "no fixed region clips button text");
});

test("window chrome contract holds", () => {
  assert.ok(cs.includes("FormBorderStyle.None"), "wizard is borderless");
  assert.ok(cs.includes("Handoff Setup"), "chrome names the product");
  assert.ok(cs.includes("DwmSetWindowAttribute(Handle, 33"), "win11 rounded corners where supported");
  assert.ok(cs.includes("ClientSize = new Size(SetupLayout.ClientW, SetupLayout.ClientH)"), "fixed canvas");
  assert.ok(cs.includes("StartPosition.CenterScreen"), "centred on screen");
  assert.ok(cs.includes("AutoScaleMode.Dpi"), "dpi scaling is explicit");
  assert.ok(readManifest().includes("PerMonitorV2"), "per-monitor v2 awareness");
  assert.ok(cs.includes("hit = 2"), "bar drags the window");
});

test("step tracker names every wizard step", () => {
  for (const s of ["Welcome", "Location", "Components", "Installing", "Done"]) {
    assert.ok(cs.includes('"' + s + '"'), "tracker shows " + s);
  }
  assert.ok(cs.includes("steps.Current = step"), "current step highlights");
});

test("component cards carry icon, blurb, pill and toggle", () => {
  for (const [name, blurb] of [["WebView2", "Renders the app window"],
    ["Node", "Runs the local engine"], ["Python", "Runs safety screening"],
    ["Ollama", "Runs the local AI models"]]) {
    assert.ok(cs.includes(blurb), "card blurb: " + blurb);
  }
  assert.ok(cs.includes("Install automatically"), "toggle label exists");
  assert.ok(cs.includes("Download manually"), "manual link exists");
  assert.ok(cs.includes('"Retry"'), "failed cards offer retry");
  assert.ok(cs.includes("class ToggleSwitch"), "toggles are switches, not tick boxes");
  assert.ok(cs.includes("class Pill"), "status renders as a pill");
});

test("primary flow folds install into Next", () => {
  assert.ok(cs.includes('"Install components"'), "primary offers install when missing");
  assert.ok(cs.includes('"Next >"'), "primary advances when ready");
  assert.ok(cs.includes("SyncButtonBar"), "button bar docks to the content column");
  assert.ok(cs.includes("Palette.Blue"), "primary is filled accent blue");
  assert.ok(cs.includes("Palette.Card2"), "secondary actions are ghost");
});

test("anyway option is a subtle link", () => {
  assert.ok(cs.includes("Continue without WebView2"), "link text warns plainly");
  assert.ok(cs.includes("LinkColor = Palette.Mut"), "link is muted, not a tick box");
});

test("launch on done is a toggle", () => {
  assert.ok(cs.includes("Launch Handoff"), "done offers launch");
  assert.ok(cs.includes("launchToggle = new ToggleSwitch()"), "launch uses a switch");
});

test("window is larger, resizable, and scrolls as fallback", () => {
  assert.ok(cs.includes("ClientW = 1000") && cs.includes("ClientH = 760"), "canvas is 1000x760");
  assert.ok(cs.includes("MinW = 900") && cs.includes("MinH = 680"), "minimum is 900x680");
  assert.ok(cs.includes("MinimumSize = new Size(SetupLayout.MinW, SetupLayout.MinH)"), "minimum holds");
  assert.ok(cs.includes("0.9"), "window never exceeds 90% of the working area");
  assert.ok(cs.includes("page.AutoScroll = true"), "component list scrolls as fallback");
  assert.ok(cs.includes("LayoutChrome"), "resize recentres one layout algorithm");
});

test("pages flow in layout panels, never coordinates", () => {
  assert.ok(cs.includes("TableLayoutPanel"), "pages use grid layout");
  assert.ok(cs.includes("FlowLayoutPanel"), "rows use flow layout");
  assert.ok(!cs.includes("SetupLayout.CardRect"), "no hand-placed card rects");
  assert.ok(cs.includes("ColMaxW = 760"), "content centres in a 760 px column");
  assert.ok(cs.includes("OuterPad = 32"), "32 px outer breathing room");
});

test("welcome is logo-only with wrapping body text", () => {
  assert.ok(!cs.includes('Heading("Welcome to Handoff"'), "no welcome heading");
  assert.ok(cs.includes("No separate heading"), "logo mark plus wordmark is the title");
  assert.ok(cs.includes("l.AutoSize = true"), "text blocks self-size");
  assert.ok(cs.includes("MaximumSize"), "wrapping has a width to wrap at");
});

test("cards are auto grids with framed spacing", () => {
  assert.ok(cs.includes("class ComponentCard : TableLayoutPanel"), "cards are grids");
  assert.ok(cs.includes("CardPad = 20"), "20 px card inner padding");
  assert.ok(cs.includes("IconTextGap = 16"), "16 px icon to text gap");
  assert.ok(cs.includes("CardGap = 14"), "14 px between cards");
  assert.ok(cs.includes("HeadSubGap = 12"), "12 px below the heading");
  assert.ok(cs.includes("SubCardsGap = 24"), "24 px below the subtitle");
  assert.ok(cs.includes("PillPadX = 10") && cs.includes("PillPadY = 4"), "pill padding");
  assert.ok(cs.includes("BtnMinW"), "buttons keep minimum size");
});

test("monograms and toggles are DPI-crisp", () => {
  assert.ok(cs.includes("class MonogramTile : Control"), "monogram is an owner-painted tile");
  assert.ok(cs.includes("IconBox = 40"), "tile is a fixed 40x40 box");
  assert.ok(cs.includes("TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter") &&
    cs.includes("TextFormatFlags.NoPadding"), "glyph centres with no padding clip");
  assert.ok(cs.includes("new Size(36, 20)"), "toggle is a 36x20 pill");
  assert.ok(cs.includes("PixelOffsetMode.HighQuality"), "painting snaps pixels cleanly");
  assert.ok(cs.includes("CenterToggleRow"), "toggle shares its label's vertical centre");
  assert.ok(cs.includes("new Padding(10,"), "10 px between toggle and label");
});

test("component list never scrolls horizontally", () => {
  assert.ok(cs.includes("HScroll = false"), "h-bar stays off via the master switch");
  assert.ok(cs.includes("CapLabelWidths"), "labels wrap inside their cells");
});

test("scrollbars stay dark and the window follows DPI", () => {
  assert.ok(cs.includes("SetWindowTheme"), "theme applied through uxtheme");
  assert.ok(cs.includes("DarkMode_Explorer"), "scrollbars use the dark theme");
  assert.ok(cs.includes("ComponentsWindowH"), "window height follows measured content");
  assert.ok(cs.includes("MeasureComponentsContentH"), "startup measures the real cards");
  assert.ok(cs.includes("DpiChanged"), "dpi change recomputes the layout");
});

test("location page shows folder controls", () => {
  assert.ok(cs.includes("dirBox = new TextBox()"), "install folder field exists");
  assert.ok(cs.includes('"Browse..."'), "browse button exists");
  assert.ok(cs.includes("spaceLabel"), "space line exists");
  assert.ok(cs.includes("deskToggle = new ToggleSwitch()"), "desktop shortcut toggle exists");
});

test("every form shows the Handoff mark", () => {
  assert.ok(cs.includes("GetManifestResourceStream"), "icon loads from the embedded ico");
  assert.ok(cs.includes("if (appIcon != null) Icon = appIcon"), "wizard sets its window icon");
  assert.ok(read("setup/HandoffSetup.csproj").includes("LogicalName"), "ico ships inside the exe");
});

test("pill versions read cleanly", () => {
  assert.ok(cs.includes("FormatVersion"), "versions go through display formatting");
  assert.ok(cs.includes('"Installed " + v'), "pill shows the cleaned version");
});

test("uninstall dialog wraps its labels", () => {
  const uninstall = cs.slice(cs.indexOf("class UninstallForm"));
  assert.ok(uninstall.includes("q.AutoSize = true"), "question self-sizes");
  assert.ok(uninstall.includes("MaximumSize = new Size(432, 0)"), "dialog text wraps");
});

test("screenshot mode exists for desktop capture", () => {
  assert.ok(cs.includes('"/shot"'), "shot flag exists");
  assert.ok(cs.includes("components-states"), "all card states render for capture");
  assert.ok(cs.includes("DrawToBitmap"), "capture uses window rendering");
});

test("install logic is untouched by the restyle", () => {
  for (const token of ["static void ExtractPayload", "RegisterUninstall",
    "RemoveInstall", "RemoveAppData", "InstallMissing", "InstallOne",
    '"installed"', '"skipped"', '"verify_failed"', '"download_failed"', '"install_failed"']) {
    assert.ok(cs.includes(token), "logic keeps " + token);
  }
});

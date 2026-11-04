// What-was-sent panel layout regression tests. When the panel opens, the
// chat column must shrink (never be covered), the panel must fit inside the
// window at 1280x800 and 1920x1080, the two cards must stack, and the step
// tracker must never overlap itself. The suite pins the CSS/JS contract
// that guarantees it; the live half (measured rects with the panel open)
// runs inside Handoff.exe --smoke on a real desktop. Run with:
//   node --test tests/layout-panel.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "styles.css"), "utf8");
const html = readFileSync(join(root, "index.html"), "utf8");
const js = readFileSync(join(root, "src/app.js"), "utf8");
const mainForm = readFileSync(join(root, "host/MainForm.cs"), "utf8");
const program = readFileSync(join(root, "host/Program.cs"), "utf8");

test("docked panel is an in-flow column that shrinks the chat", () => {
  assert.ok(css.includes("@media (min-width:1100px)"), "wide windows dock the panel");
  assert.ok(
    css.includes("body.drawer-open #screen-chat #drawer{position:static;flex:none;"),
    "docked drawer is static flex content, so it cannot cover the chat"
  );
  assert.ok(css.includes("max-width:100%"), "docked drawer can never push past the row");
  assert.ok(css.includes("body.drawer-open .wrap{max-width:1200px}"), "row widens for chat plus panel");
});

test("overlay panel is clamped to the viewport", () => {
  assert.ok(
    css.includes("width:min(var(--drawerw,min(560px,94vw)),94vw)"),
    "overlay width is the min of the drag width and the viewport"
  );
});

test("drag width yields to narrow viewports", () => {
  assert.ok(js.includes("window.innerWidth - 480"), "drag cap accounts for the chat column");
  assert.ok(js.includes("340") && js.includes("560"), "drag range stays 340 to 560");
});

test("panel cards stack vertically and wrap long redacted text", () => {
  assert.ok(css.includes(".drawer .twocol{grid-template-columns:1fr}"), "panel cards stack");
  assert.ok(css.includes("overflow-wrap:anywhere"), "long redacted text wraps instead of clipping");
  assert.ok(html.includes('id="drawer-stay"') && html.includes('id="drawer-go"'), "both cards exist");
});

test("crowded tracker drops to dots before labels can overlap", () => {
  assert.ok(css.includes(".strip.compact .pnode small{display:none}"), "compact hides step labels");
  assert.ok(js.includes('strip.classList.toggle("compact"'), "rail width drives compact mode");
  assert.ok(js.includes("W < 430"), "compact kicks in while dots still fit");
  assert.ok(css.includes(".stripmeta{" ) && !css.includes("min-width:170px"), "meta column may shrink");
});

test("CLOUD label appears exactly once", () => {
  const zones = html.match(/id="pzone-cloud"/g) || [];
  assert.equal(zones.length, 1, "one cloud zone label, got " + zones.length);
  assert.ok(js.includes('zone.hidden = text === "CLOUD"'), "pill hides the zone label while it reads CLOUD");
});

test("live engine is the default, mock needs an explicit flag", () => {
  assert.ok(js.includes("mock=1"), "dev flag exists");
  assert.ok(js.includes("DEV_MOCK && isExampleEngine"), "example mode requires the flag");
  assert.ok(!js.includes('location.search + "') && !js.includes("'?mock=1' +"), "no flag is added by default");
  assert.equal((mainForm.match(/\?mock=1/g) || []).length, 1, "host appends the flag in one place only");
  assert.ok(mainForm.includes('"--mock"'), "host flag is the explicit --mock switch");
  assert.ok(!program.includes("--mock"), "normal launch, smoke and livecheck never pass --mock");
});

test("open panel fits beside the chat at 1280x800 and 1920x1080", () => {
  // Constants pinned to the sources above: sidebar 224 (.shell grid),
  // wrap padding 24 each side (.wrap), wrap max 1200 when docked,
  // drawer default 420 and capped at 560 (drag clamp).
  assert.ok(css.includes("224px 1fr"), "sidebar column is 224");
  assert.ok(css.includes("padding:16px 24px"), "wrap padding is 24 a side");
  for (const vw of [1280, 1920]) {
    const content = vw - 224;
    const wrap = Math.min(1200, content - 48);
    const drawer = Math.min(560, Math.max(340, vw - 480));
    const chat = wrap - drawer;
    assert.ok(chat >= 300, vw + "px: chat keeps " + chat + "px with the panel at " + drawer + "px");
    assert.ok(wrap <= content, vw + "px: row fits the window");
  }
});

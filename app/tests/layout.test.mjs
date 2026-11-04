// Scroll-layout regression tests. The title bar and sidebar must stay
// fixed while only the content area scrolls, so the suite pins the CSS
// contract that guarantees it: document never scrolls, shell is a fixed
// grid, each view owns its scroll container, scrollbars live only on inner
// containers. The live half of this check (measured rects after scrolling)
// runs inside Handoff.exe --smoke on a real desktop. Run with:
//   node --test tests/layout.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "styles.css"), "utf8");
const html = readFileSync(join(root, "index.html"), "utf8");

function blocks(selector) {
  const out = [];
  let from = 0;
  for (;;) {
    const i = css.indexOf(selector + "{", from);
    if (i === -1) break;
    const prev = i === 0 ? "" : css[i - 1];
    if (!/[A-Za-z0-9_.,#:-]/.test(prev)) {
      out.push(css.slice(i, css.indexOf("}", i)));
    }
    from = i + 1;
  }
  assert.ok(out.length > 0, "missing rule " + selector);
  return out;
}

function needs(selector, props) {
  const found = blocks(selector);
  for (const p of props) {
    assert.ok(found.some((b) => b.includes(p)), selector + " must declare " + p);
  }
}

test("document element never scrolls", () => {
  needs("html,body", ["height:100%", "overflow:hidden", "margin:0"]);
});

test("root shell is a fixed sidebar plus content grid", () => {
  needs("body", ["height:100vh"]);
  needs(".shell", ["display:grid", "224px 1fr", "min-height:0", "overflow:hidden"]);
});

test("sidebar is fixed with its own scroll and pinned footer", () => {
  needs(".sidebar", ["display:flex", "flex-direction:column", "min-height:0", "overflow-y:auto", "overscroll-behavior:contain"]);
  needs(".sidebot", ["margin-top:auto"]);
});

test("main area clips and each view owns its scrolling", () => {
  needs(".wrap", ["min-height:0", "overflow:hidden", "display:flex", "flex-direction:column"]);
  needs(".screen", ["min-height:0"]);
  needs(".screen.scroll.active", ["overflow-y:auto", "min-height:0"]);
});

test("chat pins strip and input while only the thread scrolls", () => {
  needs("#screen-chat.active", ["display:flex", "flex-direction:column", "overflow:hidden"]);
  needs(".strip", ["flex:none"]);
  needs(".threadwrap", ["display:flex", "position:relative", "overflow:hidden", "min-height:0"]);
  needs(".thread", ["flex:1", "min-height:0", "overflow-y:auto", "overscroll-behavior:contain"]);
  needs(".examples", ["flex:none"]);
  needs(".composer", ["flex:none"]);
  needs(".jump[hidden]", ["display:none"]);
});

test("scrollbars live only on inner containers", () => {
  assert.ok(!css.includes("body::-webkit-scrollbar"), "no page scrollbar");
  assert.ok(!css.includes("html::-webkit-scrollbar"), "no page scrollbar");
  for (const s of [".thread::", ".sidebar::", ".screen.scroll::"]) {
    assert.ok(css.includes(s + "-webkit-scrollbar"), s + " keeps its own scrollbar");
  }
});

test("what-was-sent docks beside chat instead of overlaying it", () => {
  assert.ok(html.includes('class="chatcol"'), "chat column wraps the fixed regions");
  needs(".chatcol", ["flex:1", "min-width:0", "display:flex", "flex-direction:column", "overflow:hidden"]);
  const at = html.indexOf('id="drawer"');
  assert.ok(at > html.indexOf("chatcol"), "drawer lives inside the chat view, below the title bar");
  assert.ok(css.includes("body.drawer-open #drawer"), "open state drives the panel");
  assert.ok(css.includes("width:var(--drawerw,420px)"), "docked panel takes its own column");
  assert.ok(css.includes("body.drawer-open #drawer .scrim"), "docked mode drops the backdrop");
  assert.ok(css.includes("@media (min-width:1100px)"), "wide windows dock the panel");
  needs("#screen-chat .drawer.open", ["position:fixed", "z-index:40"]);
});

test("drawer resize handle clamps to its range", () => {
  const js = readFileSync(join(root, "src/app.js"), "utf8");
  assert.ok(js.includes("dhandle"), "drag handle is wired");
  assert.ok(js.includes("340") && js.includes("560"), "handle clamps 340 to 560");
});

test("strip labels survive narrow widths", () => {
  assert.ok(css.includes(".pnode small"), "labels exist");
  const js = readFileSync(join(root, "src/app.js"), "utf8");
  assert.ok(js.includes("d.title = label") || js.includes('d.title=label'), "dots carry tooltips");
});

test("narrow windows collapse to an icon rail", () => {
  assert.ok(css.includes("@media(max-width:720px)"), "icon rail breakpoint exists");
  const at = css.indexOf("@media(max-width:720px)");
  const rail = css.slice(at, at + 600);
  assert.ok(rail.includes("64px 1fr"), "rail keeps a 64px sidebar column");
  assert.ok(rail.includes(".navbtn span:not(.count)"), "labels hide but the blocked badge stays");
  assert.ok(rail.includes(".sidelogo"), "lockup hides in the rail");
  assert.ok(css.includes(".shell") && css.includes("224px 1fr"), "desktop grid contract is untouched");
});

test("overlay drawer shares the docked resize handle", () => {
  assert.ok(css.includes("#screen-chat .drawer.open .dhandle"), "handle shows in overlay mode");
  assert.ok(css.includes("width:min(var(--drawerw,min(560px,94vw)),94vw)"), "overlay panel never exceeds the viewport");
});

test("chat markup keeps the fixed regions", () => {
  assert.ok(html.includes('class="strip"'), "index.html needs the strip");
  for (const id of ["thread", "jump", "prompt", "send", "empty"]) {
    assert.ok(html.includes('id="' + id + '"'), "index.html needs #" + id);
  }
  assert.ok(html.includes('class="threadwrap"'), "thread needs its positioned wrapper");
  assert.ok(!html.includes("<footer"), "no footer outside the grid");
  for (const v of ["rewrite", "blocked", "savings", "setup", "settings"]) {
    assert.ok(html.includes('class="screen scroll" id="screen-' + v + '"'), v + " scrolls inside");
  }
  assert.ok(html.includes('id="sidebar"'), "sidebar keeps its id for measurement");
});

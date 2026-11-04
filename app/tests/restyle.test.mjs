// Refined-desktop restyle regression tests. The shell keeps exactly one
// logo lockup (sidebar), a bare drag-area title bar, icon-only nav buttons,
// a simplified pipeline strip, message cards with timestamps and actions,
// and a small example badge instead of a header strip. Run with:
//   node --test tests/restyle.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");
const css = readFileSync(join(root, "styles.css"), "utf8");
const js = readFileSync(join(root, "src/app.js"), "utf8");
const host = readFileSync(join(root, "host/MainForm.cs"), "utf8");

test("exactly one logo lockup in the shell, at the top of the sidebar", () => {
  const locks = html.match(/sidelogo/g) || [];
  assert.equal(locks.length, 1, "one sidebar lockup, got " + locks.length);
  assert.ok(html.includes('alt="Handoff"'), "sidebar lockup carries the name");
  assert.ok(html.match(/id="brand-logo"/g).length === 1, "one brand logo element, in the sidebar");
  assert.ok(!html.includes("topbar"), "no header strip above the sidebar");
  assert.ok(!html.includes("mock engine"), "no mock engine header strip");
});

test("sidebar nav buttons carry icons and role gating", () => {
  for (const view of ["chat", "rewrite", "blocked", "savings", "setup", "settings"]) {
    assert.ok(html.includes('data-view="' + view + '"'), "nav needs " + view);
  }
  for (const view of ["rewrite", "blocked", "setup"]) {
    assert.ok(html.includes('data-view="' + view + '" data-admin'), view + " is admin only");
  }
  for (const view of ["chat", "savings", "settings"]) {
    assert.ok(!html.includes('data-view="' + view + '" data-admin'), view + " stays visible to users");
  }
  const navIcons = [...html.matchAll(/data-icon="([a-z]+)"/g)].map((m) => m[1]);
  for (const icon of ["chat", "doc", "blocked", "chart", "gear", "sliders"]) {
    assert.ok(navIcons.includes(icon), "nav needs the " + icon + " icon");
  }
});

test("icon set is limited to the allowed list", () => {
  const allowed = new Set([
    "chat", "doc", "blocked", "chart", "gear", "sliders",
    "lock", "paperclip", "send", "copy", "up", "down",
  ]);
  const inHtml = [...html.matchAll(/data-icon="([a-z]+)"/g)].map((m) => m[1]);
  const inJs = [...js.matchAll(/^\s{2}(copy|up|down):/gm)].map((m) => m[1]);
  for (const icon of [...inHtml, ...inJs]) {
    assert.ok(allowed.has(icon), "unexpected icon: " + icon);
  }
  assert.ok(html.includes('width="18"'), "nav icons render at 18px");
  assert.ok(html.includes("1.75"), "outline icons use a 1.75 stroke");
});

test("chat page header has the title and new chat, no badges", () => {
  assert.ok(html.includes("<h1>Chat"), "chat keeps its page title");
  assert.ok(!html.includes('id="engine-badge"'), "example badge is gone from the title");
  assert.ok(!html.includes('id="role-badge"'), "role badge is gone from the sidebar");
  assert.ok(html.includes('id="engine-mode"'), "engine mode lives in Settings");
  assert.ok(html.includes('id="newchat"'), "new chat button exists");
  assert.ok(html.includes('id="toast"'), "undo toast exists");
  assert.ok(js.includes('stageGroup("checks"'), "checks share one strip node");
  assert.ok(js.includes("newchat"), "new chat is wired");
});

test("strip is the simplified five step summary", () => {
  for (const label of ["Prompt received", "Checks passed", "Private details removed", "Cloud", "Answer"]) {
    assert.ok(js.includes('"' + label + '"'), "strip needs: " + label);
  }
  const nodes = js.slice(js.indexOf("const NODES = ["), js.indexOf("];", js.indexOf("const NODES = [")));
  for (const id of ['"prompt"', '"checks"', '"privacy"', '"cloud"', '"answer"']) {
    assert.ok(nodes.includes("[" + id), "strip needs node " + id);
  }
  for (const id of ['"injection"', '"safety"', '"final"', '"back"']) {
    assert.ok(!nodes.includes("[" + id), "no separate " + id + " strip node");
  }
  assert.ok(js.includes("BLOCK_NODE"), "engine stages map onto summary nodes");
  assert.ok(html.includes('id="badge"'), "route chip stays in the strip");
  assert.ok(html.includes("Only redacted text leaves this PC"), "right summary stays");
});

test("message cards carry timestamps, footers and reply actions", () => {
  assert.ok(js.includes("<time>"), "cards show a timestamp");
  assert.ok(js.includes("View sent text"), "user cards link to the sent text panel");
  assert.ok(js.includes("protected on this PC"), "user cards count protected details");
  for (const act of ['data-act="copy"', 'data-act="up"', 'data-act="down"']) {
    assert.ok(js.includes(act), "replies need " + act);
  }
  assert.ok(js.includes("extag"), "example replies keep their badge");
});

test("native title bar is a bare drag area", () => {
  for (const token of ["logoBox", "nameLabel", "LoadBarLogo", "SetBarLogo", "SaveTitlebarLogo", "titlebar-logo"]) {
    assert.ok(!host.includes(token), "host must not reference " + token);
  }
  assert.ok(!js.includes("exportTitlebarLogo"), "page no longer exports bar art");
  assert.ok(!js.includes("titlebar-logo"), "no bar art bridge messages");
});

test("sidebar stays fixed outside the scrolling content", () => {
  const shellAt = html.indexOf('class="shell"');
  const sideAt = html.indexOf('id="sidebar"');
  const wrapAt = html.indexOf('class="wrap"');
  assert.ok(shellAt !== -1 && shellAt < sideAt && sideAt < wrapAt, "sidebar sits beside the content");
  assert.ok(css.includes(".navbtn"), "nav buttons are styled full width pills");
});

// Role gating and override tests. The PII and safety blocks must stay
// non-overridable in BOTH roles. Run with: node --test tests/role.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleViews, isAdminView, offerOverride, isExampleEngine } from "../src/role.mjs";
import { engineName } from "../src/engine/engine.mjs";

const PII_BLOCK = { status: "red", reason: "PII found", output: { category: "pii", pii: true } };
const SAFETY_BLOCK = { status: "red", reason: "Unsafe", output: { category: "safety", pii: false } };

test("user mode shows only Chat, Savings and Settings", () => {
  assert.deepEqual(visibleViews("user"), ["chat", "savings", "settings"]);
});

test("admin mode shows every view", () => {
  assert.deepEqual(visibleViews("admin"), ["chat", "rewrite", "blocked", "savings", "setup", "settings"]);
});

test("rewrite, blocked and setup are the admin views", () => {
  assert.ok(isAdminView("rewrite") && isAdminView("blocked") && isAdminView("setup"));
  assert.ok(!isAdminView("chat") && !isAdminView("savings") && !isAdminView("settings"));
});

test("PII blocks cannot be overridden in either role", () => {
  assert.equal(offerOverride(PII_BLOCK, "user").allowed, false);
  assert.equal(offerOverride(PII_BLOCK, "admin").allowed, false);
});

test("safety blocks cannot be overridden in either role", () => {
  assert.equal(offerOverride(SAFETY_BLOCK, "user").allowed, false);
  assert.equal(offerOverride(SAFETY_BLOCK, "admin").allowed, false);
});

test("only admins are offered non-PII overrides", () => {
  const falseBlock = { status: "red", reason: "Flagged", output: { category: "injection", pii: false } };
  assert.equal(offerOverride(falseBlock, "user").allowed, false);
  assert.equal(offerOverride(falseBlock, "admin").allowed, true);
});

test("mock build runs in example mode", () => {
  assert.equal(isExampleEngine(engineName()), true);
  assert.equal(isExampleEngine("real"), false);
});

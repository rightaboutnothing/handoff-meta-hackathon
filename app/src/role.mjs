// Role gating and override helpers. Pure functions with no DOM access, so
// node tests can exercise them. The engine stays the single source of truth
// for overrides: PII and safety blocks are never overridable, in either
// role. No network calls.
import { canOverride } from "./engine/engine.mjs";

export const ADMIN_VIEWS = ["rewrite", "blocked", "setup"];
export const ALL_VIEWS = ["chat", "rewrite", "blocked", "savings", "setup", "settings"];

// Views a role may open. User mode shows Chat, Savings and simple Settings.
// Admin mode adds Rewrite, Blocked, Setup and full Settings.
export function visibleViews(role) {
  if (role === "admin") {
    return [...ALL_VIEWS];
  }
  return ALL_VIEWS.filter((v) => !ADMIN_VIEWS.includes(v));
}

export function isAdminView(view) {
  return ADMIN_VIEWS.includes(view);
}

// Whether the UI may offer a one-time override for a block. Delegates to
// the engine policy, adding only the role. Never true for PII or safety
// blocks, in either role.
export function offerOverride(blockResult, role) {
  return canOverride(blockResult, { isAdmin: role === "admin" });
}

// Demo copy, example chips and "Example response" labels show while no real
// engine is connected.
export function isExampleEngine(name) {
  return name !== "real";
}

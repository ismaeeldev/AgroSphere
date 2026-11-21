// The marketing navbar behaves like the storefront one: transparent at the top, floating capsule once scrolled, full bar while a menu is open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const m = readFileSync(new URL("../components/marketing/layout/MarketingNavbar.tsx", import.meta.url), "utf8");
test("marketing navbar uses the shared capsule layers and state", () => {
  assert.ok(m.includes("sf-nav-pill") && m.includes("sf-nav-bar") && m.includes('data-capsule={scrolled && !openId && !sheetOpen ? "true" : undefined}'));
  assert.ok(/className="sf-nav fixed inset-x-0 top-0 z-50 h-20/.test(m), "constant-height fixed header");
});

// F-1651: a per-tenant aggregate API budget exists on top of the per-IP limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { countsAgainstTenantBudget, TENANT_API_BUDGET_PER_MIN } = await import("../../lib/rate-limit/edge-proxy");
const { limit } = await import("../../lib/rate-limit/limit");
const { processMemoryStore } = await import("../../lib/rate-limit/store");
test("which paths count", () => {
  for (const p of ["/api/storefront/cart", "/api/storefront/checkout/create-session", "/api/diagnose", "/api/chat"]) assert.equal(countsAgainstTenantBudget(p), true, p);
  for (const p of ["/api/dashboard/orders", "/api/inngest", "/api/webhooks/stripe", "/api/auth/session", "/products", "/_next/static/x.js"]) assert.equal(countsAgainstTenantBudget(p), false, p);
});
test("aggregate budget: many visitors share one tenant counter and the next tenant is unaffected", async () => {
  const hit = (tenant: string) => limit({ prefix: "ratelimit:tenant-budget-test", key: tenant, limit: 5, windowSec: 60, store: processMemoryStore });
  const results = [];
  for (let i = 0; i < 7; i++) results.push((await hit("a.example")).success);
  assert.deepEqual(results, [true, true, true, true, true, false, false]);
  assert.equal((await hit("b.example")).success, true);
  assert.ok(TENANT_API_BUDGET_PER_MIN >= 100);
});
test("proxy adapter applies it after the per-IP decision and fails open", () => {
  const s = readFileSync(new URL("../../lib/rate-limit/edge-proxy.ts", import.meta.url), "utf8");
  assert.ok(s.includes('prefix: "ratelimit:tenant-budget"') && s.includes('onError: "open"') && s.indexOf("decideEdgeLimit") < s.indexOf("tenant-budget"));
});

// F-2423: customer signup has a per-IP budget (10 per hour per store and IP) enforced through the shared limit() primitive.
// Behavioural: the 11th attempt from one IP in one store is refused, another IP or another store is not affected.
// Pure (no database): uses the in-process store, so it runs in the fast suite.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { limit } from "../../lib/rate-limit/limit";

const run = Date.now().toString(36);

describe("F-2423 signup per-IP budget", () => {
  it("allows 10 signups from one IP in one store, refuses the 11th", async () => {
    const key = `t-${run}-store-a:203.0.113.7`;
    const args = { prefix: "ratelimit:customer-signup-ip", key, limit: 10, windowSec: 3600, onError: "memory" as const };
    for (let i = 1; i <= 10; i++) {
      const r = await limit(args);
      assert.equal(r.success, true, `attempt ${i} should pass`);
    }
    const eleventh = await limit(args);
    assert.equal(eleventh.success, false);
    assert.ok(eleventh.retryAfterSeconds > 0);
  });

  it("a different IP or a different store has its own budget", async () => {
    const otherIp = await limit({ prefix: "ratelimit:customer-signup-ip", key: `t-${run}-store-a:198.51.100.9`, limit: 10, windowSec: 3600, onError: "memory" });
    const otherStore = await limit({ prefix: "ratelimit:customer-signup-ip", key: `t-${run}-store-b:203.0.113.7`, limit: 10, windowSec: 3600, onError: "memory" });
    assert.equal(otherIp.success, true);
    assert.equal(otherStore.success, true);
  });

  it("the signup route runs the budget before any hashing or write, and the key prefix is documented", () => {
    const route = readFileSync(join(process.cwd(), "app/api/customer/signup/route.ts"), "utf8").replace(/\r\n/g, "\n");
    const budgetAt = route.indexOf("ratelimit:customer-signup-ip");
    const hashAt = route.indexOf("bcrypt.hash(");
    assert.ok(budgetAt > 0, "budget call present");
    assert.ok(hashAt < 0 || budgetAt < hashAt, "budget checked before hashing");
    const doc = readFileSync(join(process.cwd(), "..", "docs", "REDIS-KEY-NAMESPACE.md"), "utf8");
    assert.ok(doc.includes("ratelimit:customer-signup-ip"), "key listed in REDIS-KEY-NAMESPACE.md");
  });
});

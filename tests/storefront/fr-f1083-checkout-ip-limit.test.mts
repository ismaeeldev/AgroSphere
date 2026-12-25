// F-1083: many different customers behind one IP (an office or internet cafe) can all check out; one customer is still throttled.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCheckoutRateLimit, CHECKOUT_LIMITS } from "../../lib/checkout/rate-limit";
import { createMemoryStore } from "../../lib/rate-limit/store";
test("shared IP", async () => {
  const store = createMemoryStore();
  for (let i = 0; i < 60; i++) assert.equal((await checkCheckoutRateLimit("t1", `cust${i}`, "203.0.113.9", store)).allowed, true, `customer ${i}`);
  assert.ok(CHECKOUT_LIMITS.ip.limit >= 200);
});
test("one customer is still throttled", async () => {
  const store = createMemoryStore();
  let blocked = 0;
  for (let i = 0; i < 14; i++) if (!(await checkCheckoutRateLimit("t2", "same", `198.51.100.${i}`, store)).allowed) blocked++;
  assert.ok(blocked >= 4, `blocked=${blocked}`);
});

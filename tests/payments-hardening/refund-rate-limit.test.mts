// Coverage for lib/payments/refund-rate-limit.ts (inventory gap): 10 refunds / 15 min per staff account, isolated per tenant and per user,
// and the window really resets. Memory store with an injected clock; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRefundRateLimit, REFUND_LIMIT } from "../../lib/payments/refund-rate-limit";
import { createMemoryStore } from "../../lib/rate-limit/store";

test("the 11th refund within the window by the same staff account is refused with a retry-after", async () => {
  let t = 1_000_000;
  const store = createMemoryStore(() => t, REFUND_LIMIT.windowSec);
  for (let i = 0; i < REFUND_LIMIT.limit; i++) assert.equal((await checkRefundRateLimit("T1", "U1", store)).allowed, true, `refund ${i + 1}`);
  const blocked = await checkRefundRateLimit("T1", "U1", store);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= REFUND_LIMIT.windowSec);
});

test("another staff user and another tenant are not throttled by someone else's refunds", async () => {
  const store = createMemoryStore(() => 5_000_000, REFUND_LIMIT.windowSec);
  for (let i = 0; i < REFUND_LIMIT.limit + 3; i++) await checkRefundRateLimit("T1", "U1", store);
  assert.equal((await checkRefundRateLimit("T1", "U2", store)).allowed, true);
  assert.equal((await checkRefundRateLimit("T2", "U1", store)).allowed, true);
});

test("after the window passes the staff account can refund again", async () => {
  let t = 9_000_000;
  const store = createMemoryStore(() => t, REFUND_LIMIT.windowSec);
  for (let i = 0; i < REFUND_LIMIT.limit; i++) await checkRefundRateLimit("T1", "U1", store);
  assert.equal((await checkRefundRateLimit("T1", "U1", store)).allowed, false);
  t += (REFUND_LIMIT.windowSec + 1) * 1000;
  assert.equal((await checkRefundRateLimit("T1", "U1", store)).allowed, true);
});

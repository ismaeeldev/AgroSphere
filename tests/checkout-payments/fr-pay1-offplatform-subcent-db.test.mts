// PAY-1 (payment audit 2026-12): record-payment must refuse a sub-cent amount like the refund route does (A-009) instead of
// silently rounding 10.005 to 10.00 or 10.01 depending on float representation. Validation runs before any DB access.
import { test } from "node:test";
import assert from "node:assert/strict";

const { recordOffPlatformPayment } = await import("../../lib/orders/off-platform-payment");
const actor = { id: "u_x", nameSnapshot: "x" };

for (const bad of [10.005, 33.335, 0.001, 1.0000001]) {
  test(`rejects sub-cent amount ${bad}`, async () => {
    const r = await recordOffPlatformPayment("t_none", "o_none", bad, "cash", actor);
    assert.equal(r.ok, false);
    assert.equal((r as { code: string }).code, "invalid_amount");
  });
}
test("still rejects zero, negative, NaN, Infinity and blank note", async () => {
  for (const a of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const r = await recordOffPlatformPayment("t_none", "o_none", a, "cash", actor);
    assert.equal((r as { code: string }).code, "invalid_amount", String(a));
  }
  const r = await recordOffPlatformPayment("t_none", "o_none", 5, "   ", actor);
  assert.equal((r as { code: string }).code, "invalid_amount");
});

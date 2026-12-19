import { test } from "node:test";
import assert from "node:assert/strict";
import { returnEligibility, MAX_REJECTED_RETURNS_PER_ORDER } from "../../lib/store-policies/shared";
const base = { status: "delivered", createdAt: new Date("2026-11-01T00:00:00Z"), deliveredAt: new Date("2026-11-02T00:00:00Z"), now: new Date("2026-11-05T00:00:00Z"), windowDays: 30, hasPolicy: true, hasOpenRequest: false };
test("F-223: resubmitting after rejections is capped", () => {
  assert.equal(returnEligibility({ ...base, rejectedCount: MAX_REJECTED_RETURNS_PER_ORDER - 1 }).ok, true);
  const r = returnEligibility({ ...base, rejectedCount: MAX_REJECTED_RETURNS_PER_ORDER });
  assert.deepEqual(r, { ok: false, reason: "rejected_limit" });
  assert.equal(returnEligibility(base).ok, true);
});

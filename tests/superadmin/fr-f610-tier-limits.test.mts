// F-610: one resolver for seat/storage limits; no second hard-coded copy in the downgrade guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overQuotaFor, STATIC_SEAT_CAP } from "../../lib/billing/tier-limits";
test("pure over-quota maths follows the limits it is given", () => {
  assert.deepEqual(overQuotaFor({ seats: 8, storageGb: 10 }, 7, 1024 ** 3), []);
  assert.deepEqual(overQuotaFor({ seats: 6, storageGb: 10 }, 7, 1024 ** 3), ["staff seats 7/6"]);
  assert.deepEqual(overQuotaFor({ seats: null, storageGb: null }, 999, 1e15), []);
  assert.equal(overQuotaFor({ seats: 3, storageGb: 2 }, 1, 3 * 1024 ** 3).length, 1);
  assert.equal(STATIC_SEAT_CAP.standard, 6);
});
test("downgrade guards use the shared resolver", () => {
  for (const f of ["../../lib/billing/self-service.ts", "../../app/api/super-admin/tenants/[id]/update/route.ts"]) {
    const s = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(s.includes("getTierLimits") && !/standard: 6|storage_cap|\{ startup: 2, standard: 10/.test(s), f);
  }
});

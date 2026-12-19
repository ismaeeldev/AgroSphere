// DB: the one-scan claim is atomic and per customer (throwaway tenant, never the real demo tenant).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { seedTenant, purgeTenant } from "../helpers/audit-a.mts";

const fx = await seedTenant("business");
after(async () => { await purgeTenant(fx.T); });

test("4 simultaneous claims by one customer: exactly one wins; then refused; other customer unaffected", async () => {
  const { claimDemoScan, getDemoGate, releaseDemoScan, attachDemoScanResult } = await import("../../lib/diagnosis/demo-limit.ts");
  const results = await Promise.all(Array.from({ length: 4 }, () => claimDemoScan(fx.T, fx.c1)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await claimDemoScan(fx.T, fx.c1), false);
  assert.equal((await getDemoGate(fx.T, fx.c1)).kind, "used");
  assert.equal((await getDemoGate(fx.T, fx.c2)).kind, "open");
  assert.equal((await getDemoGate(fx.T, null)).kind, "sign_in_required");
  assert.equal(await claimDemoScan(fx.T, fx.c2), true);
  // a failed run gives the scan back; a completed one (result attached) cannot be released
  await releaseDemoScan(fx.T, fx.c2);
  assert.equal(await claimDemoScan(fx.T, fx.c2), true);
  const { withTenantContext } = await import("../../lib/auth-db.ts");
  const id = await withTenantContext(fx.T, async (tx) => (await tx.diagnosisRequest.create({ data: { tenantId: fx.T, userId: fx.c2, kindwiseResponse: {}, status: "complete", detectedDisease: "Leaf rust" }, select: { id: true } })).id);
  await attachDemoScanResult(fx.T, fx.c2, id);
  await releaseDemoScan(fx.T, fx.c2);
  const g = await getDemoGate(fx.T, fx.c2);
  assert.equal(g.kind, "used");
  assert.equal(g.kind === "used" && g.disease, "Leaf rust");
});

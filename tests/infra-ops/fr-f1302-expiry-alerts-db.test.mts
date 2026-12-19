// F-1302 (real Neon, THROWAWAY tenant, purged; email faked): near-expiry and expired products are alerted once per stage; a failed send is retried; far dates are ignored.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { runExpiryAlertsForTenant, expiryAlertStageFor, listExpiryTenantIds } = await import("../../lib/products/expiry-alerts");
const fx = await H.seedTenant("business", [10, 20, 30], [50, 50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const day = (o: number) => new Date(Date.now() + o * 86_400_000);
const setExp = (i: number, d: Date | null) => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[i].id }, data: { stockExpiryDate: d, expiryAlertStage: 0 } }));
describe("F-1302 expiry alerts", () => {
  it("pure stage rule", () => {
    const now = new Date("2026-11-22T00:00:00Z");
    assert.equal(expiryAlertStageFor("2026-11-21", now), 2);
    assert.equal(expiryAlertStageFor("2026-12-22", now), 1);
    assert.equal(expiryAlertStageFor("2026-12-23", now), 0);
    assert.equal(expiryAlertStageFor(null, now), 0);
  });
  it("alerts once per stage, retries after a failed send, ignores far dates", async () => {
    await setExp(0, day(10)); await setExp(1, day(-2)); await setExp(2, day(200));
    assert.ok((await listExpiryTenantIds()).includes(fx.T));
    const sent: { to: string[]; subject: string; html: string }[] = [];
    const ok = async (p: { to: string[]; subject: string; html: string }) => { sent.push(p); };
    await assert.rejects(() => runExpiryAlertsForTenant(fx.T, async () => { throw new Error("mail down"); }));
    const r1 = await runExpiryAlertsForTenant(fx.T, ok);
    assert.deepEqual(r1, { sent: true, productCount: 2, recipients: sent[0].to.length });
    assert.ok(sent[0].html.includes("passed their best-before") && sent[0].html.includes("within 30 days"));
    const r2 = await runExpiryAlertsForTenant(fx.T, ok);
    assert.deepEqual(r2, { sent: false, reason: "nothing_new" }, "second run sends nothing");
    // the soon-product passes its date -> one more alert (stage 2)
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stockExpiryDate: day(-1) } }));
    const r3 = await runExpiryAlertsForTenant(fx.T, ok);
    assert.equal(r3.sent && r3.productCount, 1);
  });
});

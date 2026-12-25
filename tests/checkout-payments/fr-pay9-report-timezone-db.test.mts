// PAY-9 (payment audit 2026-12), real Neon THROWAWAY tenant, purged: the tax and margin reports bucket months and range edges in the TENANT
// time zone (like Finance, Analytics and the order CSV). They used the UTC calendar, so an order placed 02:00 on 1 March in Karachi (21:00Z on
// 28 Feb) landed in February here but in March everywhere else, and a bookkeeper's monthly tax total did not reconcile with Finance.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { readTaxReport } = await import("../../lib/finance/tax-report");
const { readMarginReport } = await import("../../lib/finance/margin-report");
const { zonedMidnightUtc } = await import("../../lib/tz");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const TZ = "Asia/Karachi";
describe("PAY-9 report time zone", () => {
  it("tax + margin: an order at 21:00Z on 28 Feb belongs to MARCH for a UTC+5 store, and stays Feb for UTC", async () => {
    await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10, createdAt: new Date("2026-02-28T21:00:00Z") });
    const fromL = zonedMidnightUtc(2026, 2, 1, TZ), toL = zonedMidnightUtc(2026, 4, 1, TZ);
    const taxL = await readTaxReport(fx.T, fromL, toL, TZ);
    assert.deepEqual(taxL.map((r) => [r.month, r.orders]), [["2026-03", 1]]);
    const marL = await readMarginReport(fx.T, fromL, toL, TZ);
    assert.deepEqual(marL.map((r) => r.month), ["2026-03"]);
    // default / UTC behaviour is unchanged
    const taxU = await readTaxReport(fx.T, new Date("2026-02-01T00:00:00Z"), new Date("2026-04-01T00:00:00Z"));
    assert.deepEqual(taxU.map((r) => [r.month, r.orders]), [["2026-02", 1]]);
  });
  it("a local-day range edge: 'to' = 28 Feb local excludes an order made 21:00Z 28 Feb (it is 1 March local)", async () => {
    const fromL = zonedMidnightUtc(2026, 2, 1, TZ), toL = zonedMidnightUtc(2026, 3, 1, TZ); // [1 Feb local, 1 Mar local)
    const tax = await readTaxReport(fx.T, fromL, toL, TZ);
    assert.equal(tax.reduce((s, r) => s + r.orders, 0), 0);
  });
});

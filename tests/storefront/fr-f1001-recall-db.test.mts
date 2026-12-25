// F-1001 (real Neon, THROWAWAY tenant, purged): lots are snapshotted onto order lines; the recall query for a lot returns exactly the orders
// that received it (case-insensitive), not pending orders or other lots; the invoice route/UI/static wiring exists.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/storefront/fr-f1001-recall-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { snapshotLots } = await import("../../lib/orders/snapshot-lot");
const { readRecall, recallCsv, LOT_PATTERN } = await import("../../lib/orders/recall-report");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1001 recall", () => {
  it("snapshot copies the lot to lines without one; recall finds exactly those orders", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { lotNumber: "LOT-A" } }));
    const a = await H.mkOrder(fx, fx.c1, [[0, 2], [1, 1]], { status: "shipped", total: 40 });
    const pending = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending", total: 10 });
    await withTenantContext(fx.T, async (tx) => { await snapshotLots(tx, a.id); await snapshotLots(tx, pending.id); });
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { lotNumber: "LOT-B" } }));
    const b = await H.mkOrder(fx, fx.c1, [[0, 3]], { status: "delivered", total: 30 });
    await withTenantContext(fx.T, (tx) => snapshotLots(tx, b.id));
    const ra = await readRecall(fx.T, "lot-a");
    assert.deepEqual(ra.rows.map((r) => [r.orderId, r.quantity]), [[a.id, 2]], "only the shipped order with lot A (pending excluded, other product line has no lot)");
    const rb = await readRecall(fx.T, "LOT-B");
    assert.deepEqual(rb.rows.map((r) => r.orderId), [b.id]);
    assert.equal((await readRecall(fx.T, "NOPE")).rows.length, 0);
    const csv = recallCsv(ra.rows, "UTC");
    assert.ok(csv.includes("LOT-A") && csv.includes(a.id));
  });
  it("lot input is validated; routes and wiring exist", () => {
    assert.ok(LOT_PATTERN.test("AB-123/7") && !LOT_PATTERN.test("") && !LOT_PATTERN.test("x;DROP"));
    const r = readFileSync(new URL("../../app/api/dashboard/orders/recall/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("guardOrdersRoute") && r.includes("writeTenantAudit") && r.includes("LOT_PATTERN"));
    assert.ok(readFileSync(new URL("../../lib/checkout/stripe-session.ts", import.meta.url), "utf8").includes("snapshotLots(tx"));
    assert.ok(readFileSync(new URL("../../lib/orders/manual-order.ts", import.meta.url), "utf8").includes("snapshotLots(tx"));
    assert.ok(readFileSync(new URL("../../lib/orders/line-trace-detail.ts", import.meta.url), "utf8").includes("Lot: "));
  });
});

// F-1306/F-1307 (real Neon, THROWAWAY tenant, purged): every stock change writes one ledger row with the right delta, balance and reason; manual reasons are validated.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { decrementStock, restoreStock, logStockMovement, MANUAL_STOCK_REASONS } = await import("../../lib/stock");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const moves = () => withTenantContext(fx.T, (tx) => tx.stockMovement.findMany({ where: { productId: fx.products[0].id }, orderBy: { createdAt: "asc" } }));
describe("F-1306 stock ledger", () => {
  it("decrement, restore and a manual damage entry are all recorded", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_confirmed", total: 10 });
    await withTenantContext(fx.T, async (tx) => {
      assert.deepEqual(await decrementStock(tx, fx.products[0].id, 3, { orderId: o.id }), { success: true });
      assert.deepEqual(await decrementStock(tx, fx.products[0].id, 1000), { success: false });
      await restoreStock(tx, fx.products[0].id, 1, { orderId: o.id });
      await tx.$executeRaw`UPDATE "Product" SET stock = 40 WHERE id = ${fx.products[0].id}`;
      await logStockMovement(tx, { tenantId: fx.T, productId: fx.products[0].id, delta: -8, balanceAfter: 40, reason: "damage", note: "forklift", actorName: "Tester" });
    });
    const m = await moves();
    assert.deepEqual(m.map((x) => [x.reason, x.delta, x.balanceAfter]), [["sale", -3, 47], ["order_restored", 1, 48], ["damage", -8, 40]]);
    assert.equal(m[0].orderId, o.id);
    assert.equal(m[2].note, "forklift");
  });
  it("the database refuses an unknown reason and the ledger is immutable (no UPDATE) for the app role", async () => {
    await assert.rejects(() => withTenantContext(fx.T, (tx) => logStockMovement(tx, { tenantId: fx.T, productId: fx.products[0].id, delta: 1, balanceAfter: 1, reason: "bogus" as never })));
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.$executeRaw`UPDATE "StockMovement" SET "delta" = 0 WHERE "tenantId" = ${fx.T}`));
  });
  it("manual reasons, route and UI wiring", () => {
    assert.ok(["restock", "count", "correction", "damage", "theft", "expired", "returned", "other"].every((r) => (MANUAL_STOCK_REASONS as readonly string[]).includes(r)));
    const r = readFileSync(new URL("../../app/api/dashboard/products/[id]/restock/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("MANUAL_STOCK_REASONS") && r.includes("logStockMovement(tx"));
    assert.ok(readFileSync(new URL("../../app/api/dashboard/products/[id]/stock-history/route.ts", import.meta.url), "utf8").includes("stockMovement.findMany"));
  });
});

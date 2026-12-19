import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { expireStaleStockWatches } = await import("../../lib/stock-watch/notify");
const fx = await H.seedTenant("standard", [10, 20], [0, 0]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

describe("F-1086 stock watches expire after 90 days", () => {
  it("removes only old un-notified watches", async () => {
    const day = 24 * 3600 * 1000;
    const mk = (productId: string, ageDays: number, notified: boolean) =>
      withTenantContext(fx.T, (tx) => tx.stockWatch.create({ data: { tenantId: fx.T, customerId: fx.c1, productId, createdAt: new Date(Date.now() - ageDays * day), notifiedAt: notified ? new Date() : null } }));
    const old = await mk(fx.products[0].id, 100, false);
    const fresh = await mk(fx.products[1].id, 10, false);
    assert.equal(await expireStaleStockWatches(fx.T), 1);
    const left = await withTenantContext(fx.T, (tx) => tx.stockWatch.findMany({ where: { tenantId: fx.T }, select: { id: true } }));
    assert.deepEqual(left.map((l) => l.id), [fresh.id]);
    assert.ok(!left.some((l) => l.id === old.id));
  });
});

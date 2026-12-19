import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { buildOrderListWhere } = await import("../../lib/orders/list-filters");
const fx = await H.seedTenant("standard", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

describe("F-1353 staff order search", () => {
  it("finds orders by tracking number, phone, licence reference and SKU", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { sku: "SKU-ZZ9" } }));
    const a = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "shipped", extra: { trackingNumber: "TRK998877", applicatorCredentialRef: "LIC-55512" } });
    const b = await H.mkOrder(fx, fx.c2, [[1, 1]], { status: "shipped" });
    const find = async (q: string) => {
      const r = buildOrderListWhere(fx.T, new URLSearchParams({ view: "all", q }));
      assert.ok(r.ok);
      return (await withTenantContext(fx.T, (tx) => tx.order.findMany({ where: r.where, select: { id: true } }))).map((o) => o.id).sort();
    };
    assert.deepEqual(await find("TRK9988"), [a.id]);
    assert.deepEqual(await find("lic-555"), [a.id]);
    assert.deepEqual(await find("+10000000000"), [a.id, b.id].sort()); // helper ADDR phone is on both
    assert.deepEqual(await find("sku-zz9"), [b.id]);
    assert.deepEqual(await find("nomatchxyz"), []);
  });
});

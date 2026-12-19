// F-1012/F-1734: the checkout cart read carries the dangerous-goods flag so the checkout page can show its note.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readCheckoutCart } = await import("../../lib/checkout/cart");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1012 checkout dangerous-goods note", () => {
  it("flagged line reports dangerousGoods, plain line does not; the view renders the note", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { dangerousGoods: true } }));
    await H.fillCart(fx, fx.c1, [[0, 1], [1, 1]]);
    const c = await readCheckoutCart(fx.T, fx.c1);
    assert.deepEqual(c!.lines.map((l) => [l.productId, l.dangerousGoods]), [[fx.products[0].id, true], [fx.products[1].id, false]]);
    assert.match(readFileSync(new URL("../../components/storefront/checkout/CheckoutView.tsx", import.meta.url), "utf8"), /hazard-heading/);
  });
});

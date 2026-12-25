// F-2174: wishlist rows for archived products do not count toward the 200-item cap. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("a full wishlist with 50 archived items still accepts a new save", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { toggleWishlist, WISHLIST_CAP } = await import("../../lib/wishlist");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const products = Array.from({ length: WISHLIST_CAP + 1 }, (_, i) => ({
      tenantId: fx.T, name: `Wish ${i} ${fx.T.slice(-6)}`, description: "word ".repeat(25), categoryId: fx.cat, price: 10, currency: "USD", images: [], stock: 5, regulatoryClass: "general_use", isActive: true,
    }));
    await withTenantContext(fx.T, (tx) => tx.product.createMany({ data: products as never }));
    const ids = await withTenantContext(fx.T, (tx) => tx.product.findMany({ where: { tenantId: fx.T, name: { endsWith: fx.T.slice(-6) }, NOT: { id: fx.products[0].id } }, select: { id: true }, orderBy: { id: "asc" } }));
    const [saved, extra] = [ids.slice(0, WISHLIST_CAP), ids[WISHLIST_CAP]];
    await withTenantContext(fx.T, (tx) => tx.wishlist.createMany({ data: saved.map((p) => ({ tenantId: fx.T, customerId: fx.c1, productId: p.id })) as never }));
    // archive 50 of the saved products
    await withTenantContext(fx.T, (tx) => tx.product.updateMany({ where: { id: { in: saved.slice(0, 50).map((p) => p.id) } }, data: { archivedAt: new Date() } }));

    const full = await toggleWishlist(fx.T, fx.c1, extra.id, true);
    assert.equal(full.ok, true, JSON.stringify(full));
  } finally {
    await purgeTenant(fx.T);
  }
});

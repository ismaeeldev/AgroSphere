// F-2132: cart recommendations skip products already in the cart or inside a bundle, and never suggest a licence-only product. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("recommendations exclude the given ids and licence-only products", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getCartRecommendations } = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10, 20, 30], [100, 100, 100]);
  try {
    const [p0, p1, p2] = fx.products;
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    const base = await getCartRecommendations(fx.T, [p0.id], 10);
    assert.ok(!ids(base).includes(p0.id), "excluded id not suggested");
    assert.ok(ids(base).includes(p1.id) && ids(base).includes(p2.id));

    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p1.id }, data: { requiresApplicatorCredential: true } }));
    const after = await getCartRecommendations(fx.T, [p0.id], 10);
    assert.ok(!ids(after).includes(p1.id), "licence-only product not suggested");
    assert.ok(ids(after).includes(p2.id));
  } finally {
    await purgeTenant(fx.T);
  }
});

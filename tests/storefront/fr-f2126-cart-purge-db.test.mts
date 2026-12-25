// F-2126: idle carts are purged (guest 30 days, customer 90 days); fresher carts stay. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("purgeIdleCarts removes only carts past their idle window", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { purgeIdleCarts } = await import("../../lib/cart/cart-purge");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const day = 86_400_000;
    const ago = (d: number) => new Date(Date.now() - d * day);
    const T = fx.T;
    const guestOld = `old-${T.slice(-8)}`;
    const guestNew = `new-${T.slice(-8)}`;
    await withTenantContext(T, async (tx) => {
      await tx.cart.create({ data: { tenantId: T, anonymousId: guestOld, updatedAt: ago(31) } as never });
      await tx.cart.create({ data: { tenantId: T, anonymousId: guestNew, updatedAt: ago(2) } as never });
      await tx.cart.create({ data: { tenantId: T, customerId: fx.c1, updatedAt: ago(91) } as never });
      await tx.cart.create({ data: { tenantId: T, customerId: fx.c2, updatedAt: ago(31) } as never });
    });
    const r = await purgeIdleCarts(new Date(), { tenantId: T });
    assert.deepEqual(r, { guest: 1, customer: 1 });
    const left = await withTenantContext(T, (tx) => tx.cart.findMany({ where: { tenantId: T }, select: { anonymousId: true, customerId: true } }));
    assert.equal(left.length, 2);
    assert.ok(left.some((c) => c.anonymousId === guestNew), "recent guest cart kept");
    assert.ok(left.some((c) => c.customerId === fx.c2), "customer cart within 90 days kept");
  } finally {
    await purgeTenant(fx.T);
  }
});

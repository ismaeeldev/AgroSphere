// F-2401: the "Back to store" return releases the owner's pending order (no Stripe Session to expire here: the session-less path is exercised).
// Only the owning customer can release it. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkOrder, seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("releaseCancelledCheckout cancels the owner's pending order and ignores other customers", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { releaseCancelledCheckout } = await import("../../lib/checkout/stripe-session");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const o = await mkOrder(fx, fx.c1, [[0, 1]]);
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { stripeCheckoutSessionId: null } }));
    assert.equal(await releaseCancelledCheckout(fx.T, fx.c2, o.id), "none", "another customer cannot release it");
    assert.equal(await releaseCancelledCheckout(fx.T, fx.c1, o.id), "cancelled");
    const row = await withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { status: true } }));
    assert.equal(row.status, "cancelled");
    assert.equal(await releaseCancelledCheckout(fx.T, fx.c1, o.id), "kept", "already cancelled: nothing more to do");
  } finally {
    await purgeTenant(fx.T);
  }
});

// F-2404: a retry of a Session the webhook parked (amount mismatch) is recognised from the alert row, so it is not answered with the success page.
// Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkOrder, seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("hasAmountMismatchAlert matches only the parked Session of that order", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { hasAmountMismatchAlert } = await import("../../lib/checkout/stripe-session");
  const { WEBHOOK_ALERT_ACTIONS } = await import("../../lib/stripe/webhook-guards");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const o = await mkOrder(fx, fx.c1, [[0, 1]]);
    assert.equal(await hasAmountMismatchAlert(fx.T, o.id, o.session), false, "no alert yet");
    await withTenantContext(fx.T, (tx) =>
      tx.auditLog.create({
        data: { actorNameSnapshot: "system", tenantId: fx.T, action: WEBHOOK_ALERT_ACTIONS.AMOUNT_MISMATCH, targetType: "Order", targetId: o.id, metadata: { sessionId: o.session, reason: "test" } } as never,
      })
    );
    assert.equal(await hasAmountMismatchAlert(fx.T, o.id, o.session), true, "parked Session recognised");
    assert.equal(await hasAmountMismatchAlert(fx.T, o.id, "cs_other"), false, "another Session is not");
  } finally {
    await purgeTenant(fx.T);
  }
});

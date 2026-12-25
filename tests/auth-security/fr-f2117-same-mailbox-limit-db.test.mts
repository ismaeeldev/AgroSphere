// F-2117: a per-customer coupon limit also counts a second account on the same normalised mailbox (me+2@gmail.com = me@gmail.com).
// Real DB, throwaway tenant. Pure key rules are in fr-f2117-email-key.test.mts.
import { test } from "node:test";
import assert from "node:assert/strict";

test("a second account on the same mailbox cannot reuse a one-per-customer code", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const H = await import("../helpers/audit-a.mts");
  const { validateDiscountCode } = await import("../../lib/discounts/validate");
  const { redeemDiscountCode } = await import("../../lib/discounts/redemption");
  const fx = await H.seedTenant("standard", [10], [100]);
  try {
    await withTenantContext(fx.T, async (tx) => {
      await tx.user.update({ where: { id: fx.c1 }, data: { email: "buyer@gmail.com" } });
      await tx.user.update({ where: { id: fx.c2 }, data: { email: "buy.er+welcome@googlemail.com" } });
      await tx.discount.create({ data: { tenantId: fx.T, code: "WELCOME20", type: "percentage", value: 20, usageLimitPerCustomer: 1 } as never });
    });
    const d = await withTenantContext(fx.T, (tx) => tx.discount.findFirstOrThrow({ where: { tenantId: fx.T, code: "WELCOME20" }, select: { id: true } }));
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { discountId: d.id, discountAmount: 2 });
    const first = await withTenantContext(fx.T, (tx) => redeemDiscountCode(d.id, fx.c1, o.id, tx));
    assert.deepEqual(first, { success: true });

    const second = await validateDiscountCode(fx.T, "WELCOME20", 50, fx.c2);
    assert.ok(!second.valid && second.reason === "customer_limit_reached", JSON.stringify(second));
    const o2 = await H.mkOrder(fx, fx.c2, [[0, 1]], { discountId: d.id, discountAmount: 2 });
    const redeemed = await withTenantContext(fx.T, (tx) => redeemDiscountCode(d.id, fx.c2, o2.id, tx));
    assert.deepEqual(redeemed, { success: false, reason: "customer_limit_reached" });

    // the original account is still limited
    const again = await validateDiscountCode(fx.T, "WELCOME20", 50, fx.c1);
    assert.ok(!again.valid && again.reason === "customer_limit_reached");
  } finally {
    await H.purgeAll(fx.T);
  }
});

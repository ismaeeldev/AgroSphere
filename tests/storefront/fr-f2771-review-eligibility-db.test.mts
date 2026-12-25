// F-2771: a review needs a verified purchase: delivered AND paid through Stripe, not refunded, no approved/refunded return.
// Throwaway tenant (seedTenant) purged after. Run: npx tsx --env-file=.env.local --test --test-force-exit tests/storefront/fr-f2771-review-eligibility-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { submitReview, canReview } = await import("../../lib/reviews/storefront");

const BODY = "Works well, good value for money.";

describe("F-2771 verified purchase for reviews", () => {
  let fx: Awaited<ReturnType<typeof H.seedTenant>> | null = null;
  after(async () => {
    if (fx) await H.purgeAll(fx.T);
    await prisma.$disconnect();
  });

  it("a cash / off-platform order marked delivered (no Stripe payment) is not eligible", async () => {
    fx = await H.seedTenant("standard");
    const f = fx;
    await H.mkOrder(f, f.c1, [[0, 1]], { status: "delivered" });
    assert.equal(await canReview(f.T, f.c1, f.products[0].id), false);
    const r = await submitReview({ tenantId: f.T, customerId: f.c1, productId: f.products[0].id, rating: 5, body: BODY });
    assert.equal(r.kind, "not_eligible");
  });

  it("a Stripe-paid delivered order is eligible", async () => {
    const f = fx!;
    await H.mkOrder(f, f.c1, [[0, 1]], { status: "delivered", pi: `pi_f2771_ok_${Date.now().toString(36)}` });
    assert.equal(await canReview(f.T, f.c1, f.products[0].id), true);
    const r = await submitReview({ tenantId: f.T, customerId: f.c1, productId: f.products[0].id, rating: 5, body: BODY });
    assert.equal(r.kind, "created");
  });

  it("a refunded delivered order is not eligible (for a customer with no other eligible order)", async () => {
    const f = fx!;
    await H.mkOrder(f, f.c2, [[1, 1]], { status: "delivered", pi: `pi_f2771_ref_${Date.now().toString(36)}`, refunded: 5 });
    const r = await submitReview({ tenantId: f.T, customerId: f.c2, productId: f.products[1].id, rating: 5, body: BODY });
    assert.equal(r.kind, "not_eligible");
  });

  it("a delivered order with an approved return is not eligible", async () => {
    const f = fx!;
    const o = await H.mkOrder(f, f.c2, [[2, 1]], { status: "delivered", pi: `pi_f2771_ret_${Date.now().toString(36)}` });
    await withTenantContext(f.T, (tx) =>
      tx.returnRequest.create({ data: { tenantId: f.T, orderId: o.id, customerId: f.c2, reason: "damaged", status: "approved" } })
    );
    const r = await submitReview({ tenantId: f.T, customerId: f.c2, productId: f.products[2].id, rating: 5, body: BODY });
    assert.equal(r.kind, "not_eligible");
  });
});

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { submitReview } = await import("../../lib/reviews/storefront");
const { parsePolicyInput } = await import("../../lib/store-policies/shared");

describe("F-237 hold new reviews for approval", () => {
  let fx: Awaited<ReturnType<typeof H.seedTenant>> | null = null;
  after(async () => { if (fx) await H.purgeAll(fx.T); await prisma.$disconnect(); });

  it("policy parse accepts the flag, default off", () => {
    const on = parsePolicyInput({ holdNewReviews: "yes" });
    assert.ok(on.ok && on.data.holdNewReviews === true);
    const off = parsePolicyInput({});
    assert.ok(off.ok && off.data.holdNewReviews === false);
  });

  it("default publishes immediately; hold creates the review hidden and out of the rating", async () => {
    fx = await H.seedTenant("standard");
    const f = fx;
    await H.mkOrder(f, f.c1, [[0, 1]], { status: "delivered", pi: `pi_f237_${Math.random().toString(36).slice(2)}` });
    await H.mkOrder(f, f.c1, [[1, 1]], { status: "delivered", pi: `pi_f237_${Math.random().toString(36).slice(2)}` });
    const r1 = await submitReview({ tenantId: f.T, customerId: f.c1, productId: f.products[0].id, rating: 4, body: "Works well, good value." });
    assert.equal(r1.kind, "created");
    const pub = await withTenantContext(f.T, (tx) => tx.productReview.findFirstOrThrow({ where: { productId: f.products[0].id } }));
    assert.equal(pub.hiddenAt, null);

    await prisma.tenant.update({ where: { id: f.T }, data: { holdNewReviews: true } });
    const r2 = await submitReview({ tenantId: f.T, customerId: f.c1, productId: f.products[1].id, rating: 1, body: "Held until a person approves." });
    assert.equal(r2.kind, "created");
    const held = await withTenantContext(f.T, (tx) => tx.productReview.findFirstOrThrow({ where: { productId: f.products[1].id } }));
    assert.ok(held.hiddenAt, "held review is hidden");
    const prod = await withTenantContext(f.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: f.products[1].id }, select: { rating: true } }));
    assert.equal(prod.rating, null, "held review does not count toward the rating");
  });
});

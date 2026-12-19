// Audit B SD-315 regression: erasure deletes the Stripe Customer (TEST mode, real API). Run: npx tsx --env-file=.env.local tests/audit/audit-b-stripe-customer-erasure.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getStripe } from "../../lib/stripe/client";
import { deleteStripeCustomersFor } from "../../lib/profile/delete-account";

describe("SD-315 Stripe customer erasure", () => {
  it("deletes the matching customer only", async () => {
    assert.ok((process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_"));
    const stripe = getStripe();
    const tag = Date.now();
    const email = `erase-${tag}@example.test`;
    const mine = await stripe.customers.create({ email, name: "Erase Me", metadata: { tenantId: "t_audit", orderId: "o1" } });
    const other = await stripe.customers.create({ email, name: "Other tenant", metadata: { tenantId: "t_other", orderId: "o2" } });
    let removed = 0;
    for (let i = 0; i < 12 && removed === 0; i++) { removed = await deleteStripeCustomersFor("t_audit", email); if (!removed) await new Promise((r) => setTimeout(r, 5000)); }
    assert.equal(removed, 1);
    assert.equal((await stripe.customers.retrieve(mine.id) as { deleted?: boolean }).deleted, true);
    assert.notEqual((await stripe.customers.retrieve(other.id) as { deleted?: boolean }).deleted, true);
    await stripe.customers.del(other.id);
  });
});

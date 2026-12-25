// PAY-15 (payment audit 2026-12, found by a REAL Stripe test-mode run): when the customer's shipping address is not a valid tax location Stripe
// rejects the Session with customer_tax_location_invalid, and checkout failed outright ("Could not create the Stripe Checkout Session").
// The order must instead fall back to Checkout's own billing-address collection (no Customer attached), exactly like the existing customer-create fallback.
// Real Neon THROWAWAY tenant, purged; Stripe faked.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const fx = await H.seedTenant("business", [25], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

test("customer_tax_location_invalid -> one retry WITHOUT the Customer succeeds; any other Stripe error is not swallowed", async () => {
  let n = 0;
  const f = await H.installFakeStripe({
    "sessions.create": (params: { customer?: string; customer_email?: string }, opts: { idempotencyKey?: string }) => {
      n++;
      if (params.customer) throw Object.assign(new Error("Automatic tax calculation in Checkout requires a valid address on the Customer."), { type: "StripeInvalidRequestError", code: "customer_tax_location_invalid" });
      return { id: `cs_fb_${n}`, url: `https://stripe.test/pay/cs_fb_${n}`, status: "open", client_reference_id: "x", _opts: opts, _params: params };
    },
  });
  const cartId = await H.fillCart(fx, fx.c1, [[0, 1]]);
  const r = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() });
  assert.match(r.checkoutUrl, /^https:\/\/stripe\.test\/pay\/cs_fb_2$/);
  const creates = f.calls.filter((c) => c.name === "sessions.create");
  assert.equal(creates.length, 2, "first with the Customer, then without");
  const second = creates[1].args[0] as { customer?: string; customer_email?: string; billing_address_collection?: string; automatic_tax?: { enabled?: boolean } };
  assert.equal(second.customer, undefined);
  assert.ok(second.customer_email, "email still prefilled");
  assert.equal(second.billing_address_collection, "required", "Stripe Tax falls back to the billing address entered in Checkout");
  assert.equal(second.automatic_tax?.enabled, true, "tax is NOT silently switched off");
  assert.notEqual((creates[1].args[1] as { idempotencyKey: string }).idempotencyKey, (creates[0].args[1] as { idempotencyKey: string }).idempotencyKey, "different params need a different idempotency key");
});

test("a different Stripe error is still surfaced (no blanket retry)", async () => {
  await H.installFakeStripe({ "sessions.create": () => { throw Object.assign(new Error("boom"), { type: "StripeInvalidRequestError", code: "parameter_invalid_empty" }); } });
  const cartId = await H.fillCart(fx, fx.c1, [[0, 1]]);
  await assert.rejects(createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() }));
});

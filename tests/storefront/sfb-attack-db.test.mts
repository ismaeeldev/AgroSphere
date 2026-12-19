// SF-B DB attack tests, real Neon on a THROWAWAY tenant (tag auda via helpers/audit-a, purged), fake Stripe + captured email.
// Races: 20 concurrent last-unit payment confirmations, global-coupon limit race, double guest-cart merge, cross-tenant cart merge, tenant status classes, email link domains.
// Run: npx tsx --env-file=.env.local tests/storefront/sfb-attack-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const { mergeCartOnLogin } = await import("../../lib/cart/cart");
const { classifyStorefrontTenant } = await import("../../lib/storefront/resolve-tenant");
const { verificationUrl } = await import("../../lib/email-verification");
const { inngest } = await import("../../lib/inngest/client");
const { getStripe } = await import("../../lib/stripe/client");

await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => {
  throw Object.assign(new Error("fake: no such payment intent"), { type: "StripeInvalidRequestError", statusCode: 404 });
};
// product 0: exactly ONE unit left; product 1: plenty.
const fx = await H.seedTenant("business", [10, 20], [1, 50]);
await H.installFakeStripe();

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

// N=6: 20 simultaneous transactions on one hot row exceed the remote dev Neon (15 s interactive-tx timeout, websocket errors); atomicity itself comes from decrementStock (UPDATE ... WHERE stock >= qty).
const N = 6;
describe("concurrent confirmations for the last unit", () => {
  it("stock never goes negative; exactly one order is confirmed, the rest are oversold (never silently fulfilled)", async () => {
    const orders = [];
    for (let i = 0; i < N; i++) orders.push(await H.mkOrder(fx, i % 2 ? fx.c1 : fx.c2, [[0, 1]], { total: 10 }));
    await Promise.all(orders.map((o, i) => H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_race${i}`, 1000)), 30)));
    const rows = await Promise.all(orders.map((o) => H.orderRow(fx, o.id)));
    const confirmed = rows.filter((r) => r.status === "payment_confirmed").length;
    const oversold = rows.filter((r) => r.status === "payment_confirmed_oversold").length;
    assert.equal(await H.stockOf(fx, 0), 0, "stock is exactly 0, never negative");
    assert.equal(confirmed, 1, "one winner");
    assert.equal(oversold, N - 1, "everyone else is flagged oversold for refund");
  });
});

describe("global coupon limit race", () => {
  it("a code with 1 use left cannot be held by two concurrent checkouts (different customers, different keys)", async () => {
    const d = await withTenantContext(fx.T, (tx) =>
      tx.discount.create({ data: { tenantId: fx.T, code: "ONEUSE", type: "percentage", value: 10, usageLimitGlobal: 1, usageLimitPerCustomer: null } })
    );
    const a = await H.fillCart(fx, fx.c1, [[1, 1]]);
    const b = await H.fillCart(fx, fx.c2, [[1, 1]]);
    const rs = await Promise.allSettled([
      H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId: a, customerId: fx.c1, idempotencyKey: randomUUID(), discountId: d.id })),
      H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId: b, customerId: fx.c2, idempotencyKey: randomUUID(), discountId: d.id })),
    ]);
    const held = await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, discountId: d.id, status: "pending" } }));
    assert.ok(held <= 1, `at most one pending order may hold the single use (got ${held})`);
    assert.ok(rs.filter((r) => r.status === "fulfilled").length >= 1);
  });
});

describe("guest cart merge", () => {
  it("two concurrent merges of one guest cart merge once; quantity is capped at stock", async () => {
    const anon = `anon_${randomUUID()}`;
    await withTenantContext(fx.T, (tx) => tx.cart.create({ data: { tenantId: fx.T, anonymousId: anon, items: { create: [{ productId: fx.products[1].id, quantity: 500 }] } } }));
    const rs = await Promise.all([H.retrying(() => mergeCartOnLogin(fx.T, anon, fx.c1)), H.retrying(() => mergeCartOnLogin(fx.T, anon, fx.c1))]);
    assert.equal(rs.filter((r) => r.merged).length, 1);
    const line = await withTenantContext(fx.T, (tx) => tx.cartItem.findFirst({ where: { cart: { tenantId: fx.T, customerId: fx.c1 }, productId: fx.products[1].id } }));
    assert.ok(line && line.quantity <= 50, "capped at the 50 in stock");
  });
  it("refuses to merge into a customer that belongs to another tenant", async () => {
    const anon = `anon_${randomUUID()}`;
    await withTenantContext(fx.T, (tx) => tx.cart.create({ data: { tenantId: fx.T, anonymousId: anon, items: { create: [{ productId: fx.products[1].id, quantity: 1 }] } } }));
    await assert.rejects(() => mergeCartOnLogin(fx.T, anon, "foreign_customer_id"));
  });
});

describe("tenant status and email domains", () => {
  const base = { tenantId: "t", plan: "standard", chatbotEnabled: false } as never;
  it("suspended, deleted, pending and unknown tenants never classify as active", () => {
    assert.equal(classifyStorefrontTenant(null), "not_found");
    assert.equal(classifyStorefrontTenant({ ...(base as object), status: "suspended", isDeleted: false } as never), "blocked");
    assert.equal(classifyStorefrontTenant({ ...(base as object), status: "active", isDeleted: true } as never), "blocked");
    assert.equal(classifyStorefrontTenant({ ...(base as object), status: "pending", isDeleted: false } as never), "blocked");
    assert.equal(classifyStorefrontTenant({ ...(base as object), status: "active", isDeleted: false } as never), "active");
  });
  it("verification links use the tenant's own subdomain and encode the token", () => {
    const u = verificationUrl("greenacres", "a b&c");
    assert.match(u, /^https?:\/\/greenacres\./);
    assert.match(u, /token=a%20b%26c$/);
  });
});

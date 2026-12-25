// audit-a: checkout session creation against real Neon (THROWAWAY tenant, tag auda, purged) with a FAKE Stripe client (no network) and captured email.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-checkout-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const { handleAsyncPaymentFailed } = await import("../../lib/stripe/handlers/async-payment");

const fx = await H.seedTenant("business", [10, 20], [50, 50]);
await H.captureEmails();
const stripe = await H.installFakeStripe();

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("A-003 a retry with the same Idempotency-Key after an async payment FAILED must open a new payable checkout", () => {
  it("does not answer with the success URL of the payment_failed order", async () => {
    const cartId = await H.fillCart(fx, fx.c1, [[0, 2]]);
    const key = randomUUID();
    const r1 = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    // Stripe: the customer submitted a delayed-notification method, the Session completed unpaid, then the payment failed.
    const sess = [...stripe.state.sessions.values()].find((s) => s.client_reference_id === r1.orderId);
    sess.status = "complete";
    sess.url = null;
    await handleAsyncPaymentFailed({ id: "evt_a003", type: "checkout.session.async_payment_failed", data: { object: { id: sess.id, client_reference_id: r1.orderId } } } as never);
    assert.equal((await H.orderRow(fx, r1.orderId)).status, "payment_failed");

    const r2 = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.notEqual(r2.orderId, r1.orderId, "a fresh order is built for the retry");
    assert.match(r2.checkoutUrl, /^https:\/\/stripe\.test\/pay\//, "the customer gets a payable Stripe URL, not /checkout/success");
    assert.equal((await H.orderRow(fx, r2.orderId)).status, "pending");
  });
});

describe("A-004 a net charge below Stripe's minimum is a clear customer error, not 'contact the store'", () => {
  it("amount_too_small from Stripe becomes CheckoutChargeTooSmallError and leaves no speculative order behind", async () => {
    const { CheckoutChargeTooSmallError } = await import("../../lib/checkout/stripe-session");
    await H.installFakeStripe({
      "sessions.create": () => {
        throw Object.assign(new Error("The Checkout Session's total amount due must add up to at least $0.50 USD"), { type: "StripeInvalidRequestError", code: "amount_too_small", statusCode: 400 });
      },
    });
    const cartId = await H.fillCart(fx, fx.c2, [[0, 1]]);
    await assert.rejects(
      () => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c2, idempotencyKey: randomUUID() }),
      (e: unknown) => e instanceof CheckoutChargeTooSmallError && /below the minimum/i.test((e as Error).message)
    );
    const { withTenantContext } = await import("../../lib/auth-db");
    const left = await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, customerId: fx.c2 } }));
    assert.equal(left, 0, "the speculative pending order is removed");
  });
  it("the create-session route maps it to a 400 charge_too_small", async () => {
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("app/api/storefront/checkout/create-session/route.ts", "utf8");
    assert.match(route, /CheckoutChargeTooSmallError/);
    assert.match(route, /charge_too_small/);
  });
  it("the create-session catch-all maps a NUL-byte database error (discount code / license text) to a 400, not a 500", async () => {
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("app/api/storefront/checkout/create-session/route.ts", "utf8");
    assert.ok(route.includes('if (isNulByteDbError(err)) return apiError(400, "validation_error"'));
  });
});

describe("A-005 combined demand of cart lines + bundle constituents is checked against stock at checkout", () => {
  const line = (productId: string, quantity: number, stock: number) => ({ cartItemId: "ci_" + productId, productId, categoryId: "c", name: "P" + productId, price: 1, currency: "USD", quantity, stock, sellable: true, requiresApplicatorCredential: false, volumeUnitPrice: null });
  const bundle = (bundleId: string, quantity: number, cons: { productId: string; quantity: number; stock: number }[]) => ({
    cartItemId: "bi_" + bundleId, bundleId, name: "B" + bundleId, quantity, price: 5, currency: "USD",
    constituents: cons.map((c) => ({ productId: c.productId, name: "P" + c.productId, quantity: c.quantity, listPrice: 1, stock: c.stock })),
    availability: { available: true, maxUnits: 99, reason: null, blocking: [] },
  });
  it("a loose line plus a bundle that both need the same product: the line is trimmed to what the bundle leaves", async () => {
    const { findCombinedStockConflicts } = await import("../../lib/checkout/cart");
    const r = findCombinedStockConflicts([line("p0", 8, 10)] as never, [bundle("a", 2, [{ productId: "p0", quantity: 2, stock: 10 }, { productId: "p1", quantity: 1, stock: 10 }])] as never);
    assert.deepEqual(r.items, [{ productId: "p0", available: 6, requested: 8 }]);
    assert.deepEqual(r.bundleItems, []);
  });
  it("two bundles that share a constituent and together exceed its stock are both flagged", async () => {
    const { findCombinedStockConflicts } = await import("../../lib/checkout/cart");
    const r = findCombinedStockConflicts([], [bundle("a", 1, [{ productId: "p0", quantity: 6, stock: 10 }, { productId: "p1", quantity: 1, stock: 10 }]), bundle("b", 1, [{ productId: "p0", quantity: 6, stock: 10 }, { productId: "p2", quantity: 1, stock: 10 }])] as never);
    assert.deepEqual(r.bundleItems.map((b) => b.bundleId).sort(), ["a", "b"]);
    assert.ok(r.bundleItems.every((b) => b.blocking.includes("Pp0")));
  });
  it("no conflict when the combined demand fits", async () => {
    const { findCombinedStockConflicts } = await import("../../lib/checkout/cart");
    const r = findCombinedStockConflicts([line("p0", 4, 10)] as never, [bundle("a", 3, [{ productId: "p0", quantity: 2, stock: 10 }])] as never);
    assert.deepEqual(r, { items: [], bundleItems: [] });
  });
});

describe("fault injection: Stripe fails mid-checkout", () => {
  it("a transient Stripe failure (connection error) is retryable, leaves NO order behind, and the retry with the same key succeeds exactly once", async () => {
    const { CheckoutSessionError } = await import("../../lib/checkout/stripe-session");
    const { withTenantContext } = await import("../../lib/auth-db");
    let n = 0;
    const f = await H.installFakeStripe({
      "sessions.create": (params: never, opts: { idempotencyKey?: string }) => {
        if (++n === 1) throw Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" });
        const id = `cs_ok_${fx.sub}_${n}`; // Order.stripeCheckoutSessionId is globally UNIQUE: a leftover of a crashed earlier run must not collide
        const sess = { id, url: `https://stripe.test/pay/${id}`, status: "open", expires_at: Math.floor(Date.now() / 1000) + 86400, metadata: (params as { metadata: unknown }).metadata, client_reference_id: (params as { client_reference_id: string }).client_reference_id, _key: opts?.idempotencyKey };
        f.state.sessions.set(id, sess);
        return sess;
      },
    });
    const cartId = await H.fillCart(fx, fx.c1, [[1, 1]]);
    const key = randomUUID();
    await assert.rejects(
      () => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key }),
      (e: unknown) => e instanceof CheckoutSessionError && e.retryable === true
    );
    const afterFail = await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, customerId: fx.c1, checkoutIdempotencyKey: key } }));
    assert.equal(afterFail, 0, "no half-created order after a Stripe failure");
    const ok = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.match(ok.checkoutUrl, /^https:\/\/stripe\.test\/pay\//);
    const replay = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.equal(replay.orderId, ok.orderId, "replay of the same key = same order");
    assert.equal(replay.checkoutUrl, ok.checkoutUrl);
    assert.equal(f.calls.filter((c) => c.name === "sessions.create").length, 2, "one failed + one successful create, the replay made none");
  });
  it("a permission/invalid-request Stripe error is NOT retryable (payment_unavailable) and also leaves no order", async () => {
    const { CheckoutSessionError } = await import("../../lib/checkout/stripe-session");
    const { withTenantContext } = await import("../../lib/auth-db");
    await H.installFakeStripe({ "sessions.create": () => { throw Object.assign(new Error("account cannot create charges"), { type: "StripePermissionError", statusCode: 403 }); } });
    const cartId = await H.fillCart(fx, fx.c2, [[0, 1]]);
    const key = randomUUID();
    await assert.rejects(
      () => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c2, idempotencyKey: key }),
      (e: unknown) => e instanceof CheckoutSessionError && e.retryable === false
    );
    assert.equal(await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, customerId: fx.c2 } })), 0);
  });
});

describe("pricing at checkout: live price, minimum order on the NET, currency guards, free orders", () => {
  it("a price edited while the product sits in the cart is charged at the NEW price; a later edit never changes the pending order's snapshot", async () => {
    const { withTenantContext } = await import("../../lib/auth-db");
    await H.installFakeStripe();
    const cartId = await H.fillCart(fx, fx.c1, [[0, 3]]);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { price: 12.5 } }));
    const r = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() });
    const o = await H.orderRow(fx, r.orderId);
    assert.equal(Number(o.total), 37.5);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { price: 99 } }));
    const o2 = await H.orderRow(fx, r.orderId);
    assert.equal(Number(o2.total), 37.5, "pending order keeps its snapshot");
    const items = await withTenantContext(fx.T, (tx) => tx.orderItem.findMany({ where: { orderId: r.orderId } }));
    assert.equal(Number(items[0].price), 12.5);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { price: 10 } }));
  });
  it("the tenant minimum order is checked on the NET after a coupon (inclusive at the boundary) and reports the exact shortfall", async () => {
    const { CheckoutMinimumError } = await import("../../lib/checkout/stripe-session");
    const { withTenantContext } = await import("../../lib/auth-db");
    await H.installFakeStripe();
    await prisma.tenant.update({ where: { id: fx.T }, data: { minimumOrderAmount: 15 } });
    const d = await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: "MINCHK", type: "fixed", value: 5, usageLimitPerCustomer: null } }));
    try {
      const cartId = await H.fillCart(fx, fx.c1, [[0, 2]]); // 20.00, net 15.00 after the 5.00 coupon = exactly the minimum
      const ok = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID(), discountId: d.id });
      assert.equal(Number((await H.orderRow(fx, ok.orderId)).total), 15);
      const cart2 = await H.fillCart(fx, fx.c1, [[0, 2], [1, 0 + 1]]);
      void cart2;
      const smallCart = await H.fillCart(fx, fx.c1, [[0, 1]]); // 10.00, net 5.00
      await assert.rejects(
        () => createStripeCheckoutSession({ tenantId: fx.T, cartId: smallCart, customerId: fx.c1, idempotencyKey: randomUUID(), discountId: d.id }),
        (e: unknown) => e instanceof CheckoutMinimumError && e.minimum === 15 && e.shortBy === 10
      );
    } finally {
      await prisma.tenant.update({ where: { id: fx.T }, data: { minimumOrderAmount: null } });
    }
  });
  it("mixed currencies and unsupported (three-decimal) currencies are refused before any order or Stripe call", async () => {
    const { CheckoutCurrencyError } = await import("../../lib/checkout/stripe-session");
    const { withTenantContext } = await import("../../lib/auth-db");
    const f = await H.installFakeStripe();
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { currency: "EUR" } }));
    const mixed = await H.fillCart(fx, fx.c1, [[0, 1], [1, 1]]);
    await assert.rejects(() => createStripeCheckoutSession({ tenantId: fx.T, cartId: mixed, customerId: fx.c1, idempotencyKey: randomUUID() }), (e: unknown) => e instanceof CheckoutCurrencyError && e.code === "mixed_currency");
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { currency: "KWD" } }));
    const kwd = await H.fillCart(fx, fx.c1, [[1, 1]]);
    await assert.rejects(() => createStripeCheckoutSession({ tenantId: fx.T, cartId: kwd, customerId: fx.c1, idempotencyKey: randomUUID() }), (e: unknown) => e instanceof CheckoutCurrencyError && e.code === "unsupported_currency");
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { currency: "USD" } }));
    assert.equal(f.calls.filter((c) => c.name === "sessions.create").length, 0);
  });
  it("a fully discounted cart is confirmed without Stripe: stock once, coupon once, cart cleared, and 4 parallel submissions of the same attempt create ONE order", async () => {
    const { withTenantContext } = await import("../../lib/auth-db");
    const f = await H.installFakeStripe();
    const d = await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: "FREE100", type: "percentage", value: 100, usageLimitPerCustomer: null } }));
    const cartId = await H.fillCart(fx, fx.c1, [[0, 2]]);
    const s0 = await H.stockOf(fx, 0);
    const key = randomUUID();
    const rs = await Promise.allSettled(Array.from({ length: 4 }, () => H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key, discountId: d.id }))));
    const ok = rs.filter((r): r is PromiseFulfilledResult<{ checkoutUrl: string; orderId: string }> => r.status === "fulfilled").map((r) => r.value);
    assert.ok(ok.length >= 1);
    assert.equal(new Set(ok.map((x) => x.orderId)).size, 1, "one order for one attempt key");
    const o = await H.orderRow(fx, ok[0].orderId);
    assert.equal(o.status, "payment_confirmed");
    assert.equal(Number(o.total), 0);
    assert.equal(await H.stockOf(fx, 0), s0 - 2, "stock decremented exactly once");
    assert.equal(await withTenantContext(fx.T, (tx) => tx.discountRedemption.count({ where: { discountId: d.id } })), 1);
    assert.equal(f.calls.filter((c) => c.name === "sessions.create").length, 0, "no Stripe session for a zero total");
  });
});

describe("idempotent re-entry of create-session (same Idempotency-Key)", () => {
  async function fresh() {
    const f = await H.installFakeStripe();
    const cartId = await H.fillCart(fx, fx.c1, [[1, 1]]);
    return { f, cartId, key: randomUUID() };
  }
  const sessionsCreated = (f: Awaited<ReturnType<typeof H.installFakeStripe>>) => f.calls.filter((c) => c.name === "sessions.create").length;
  it("a replay with an unchanged request answers with the SAME session and creates nothing at Stripe", async () => {
    const { f, cartId, key } = await fresh();
    const a = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    const b = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.deepEqual(b, a);
    assert.equal(sessionsCreated(f), 1);
  });
  it("the Stripe Session expired unpaid: the SAME pending order gets a fresh Session (never a success URL for an unpaid order)", async () => {
    const { f, cartId, key } = await fresh();
    const a = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    const s = [...f.state.sessions.values()].find((x) => x.client_reference_id === a.orderId);
    s.status = "expired";
    s.url = null;
    const b = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.equal(b.orderId, a.orderId);
    assert.notEqual(b.checkoutUrl, a.checkoutUrl);
    assert.match(b.checkoutUrl, /^https:\/\/stripe\.test\/pay\//);
    const o = await H.orderRow(fx, a.orderId);
    assert.equal(o.status, "pending");
    assert.notEqual(o.stripeCheckoutSessionId, s.id);
    assert.equal(sessionsCreated(f), 2);
  });
  it("the address changed under the same key: the old Session is retired, the old order cancelled, and a NEW order is built from the current cart", async () => {
    const { f, cartId, key } = await fresh();
    const { withTenantContext } = await import("../../lib/auth-db");
    const a = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    await withTenantContext(fx.T, (tx) => tx.cart.update({ where: { id: cartId }, data: { shippingAddress: { ...H.ADDR, line1: "99 Other Street" } } }));
    const b = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.notEqual(b.orderId, a.orderId);
    assert.equal((await H.orderRow(fx, a.orderId)).status, "cancelled");
    assert.equal((await H.orderRow(fx, b.orderId)).status, "pending");
    const old = [...f.state.sessions.values()].find((x) => x.client_reference_id === a.orderId);
    assert.equal(old.status, "expired", "the old Session can no longer be paid");
  });
  it("the customer PAID while the retry arrived (webhook lag): the retry answers with the success page and never cancels the paid order", async () => {
    const { f, cartId, key } = await fresh();
    const { withTenantContext } = await import("../../lib/auth-db");
    const a = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    const s = [...f.state.sessions.values()].find((x) => x.client_reference_id === a.orderId);
    s.status = "complete";
    s.url = null;
    await withTenantContext(fx.T, (tx) => tx.cart.update({ where: { id: cartId }, data: { shippingAddress: { ...H.ADDR, line1: "changed after paying" } } }));
    const b = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.equal(b.orderId, a.orderId);
    assert.match(b.checkoutUrl, /^\/checkout\/success\?orderId=/);
    assert.equal((await H.orderRow(fx, a.orderId)).status, "pending", "left for the webhook to confirm");
  });
  it("two simultaneous attempts with the same key create one order and one Stripe session (DB unique index + Stripe key)", async () => {
    const { f, cartId, key } = await fresh();
    const rs = await Promise.allSettled([H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key })), H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key }))]);
    const ok = rs.filter((r): r is PromiseFulfilledResult<{ orderId: string; checkoutUrl: string }> => r.status === "fulfilled").map((r) => r.value);
    assert.ok(ok.length >= 1);
    assert.equal(new Set(ok.map((x) => x.orderId)).size, 1);
    const all = [...f.state.sessions.values()];
    const payable = all.filter((s) => s.status === "open");
    assert.equal(payable.length, 1, `exactly ONE payable Stripe session survives (sessions: ${JSON.stringify(all.map((s) => [s.status, s._key]))})`);
  });
});

describe("volume pricing at checkout (Standard+) and its exclusivity with a coupon", () => {
  it("the tier price applies at the threshold quantity and not below; a coupon that beats the tier wins the line, never both; Startup ignores leftover tiers", async () => {
    const { withTenantContext } = await import("../../lib/auth-db");
    await H.installFakeStripe();
    const pid = fx.products[1].id; // list 20.00
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: pid }, data: { priceBreaks: [{ minQty: 5, price: 15 }] } }));
    const totalFor = async (qty: number, discountId?: string) => {
      const cartId = await H.fillCart(fx, fx.c2, [[1, qty]]);
      const r = await H.retrying(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c2, idempotencyKey: randomUUID(), discountId }));
      return Number((await H.orderRow(fx, r.orderId)).total);
    };
    assert.equal(await totalFor(4), 80, "below the threshold: list price");
    assert.equal(await totalFor(5), 75, "at the threshold: tier price 15.00 x 5");
    const big = await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: "VOLBIG", type: "percentage", value: 40, usageLimitPerCustomer: null } }));
    const small = await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: "VOLSMALL", type: "percentage", value: 10, usageLimitPerCustomer: null } }));
    assert.equal(await totalFor(5, big.id), 60, "40% off the list 100.00 beats the 75.00 tier: coupon wins, never 75 x 0.6");
    assert.equal(await totalFor(5, small.id), 75, "10% (90.00) loses to the 75.00 tier: tier wins, the coupon is not applied on top");
    await prisma.tenant.update({ where: { id: fx.T }, data: { plan: "startup" } });
    try {
      assert.equal(await totalFor(5), 100, "after a downgrade to Startup the leftover tier never applies");
    } finally {
      await prisma.tenant.update({ where: { id: fx.T }, data: { plan: "business" } });
      const { Prisma } = await import("@prisma/client");
      await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: pid }, data: { priceBreaks: Prisma.DbNull } }));
    }
  });
});

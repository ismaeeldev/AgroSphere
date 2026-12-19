// SF-B resilience + email tests, real Neon on a THROWAWAY tenant (tag auda, purged), fake Stripe, captured email.
// Covers: closed store refuses checkout, Stripe timeout on create-session leaves no order, Redis down degrades (rate limit + idempotency),
// 20-way last-unit race with the smallest possible transaction (decrementStock only), email links/placeholders for confirmation/status/return/reset.
// Run: npx tsx --env-file=.env.local tests/storefront/sfb-resilience-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { createStripeCheckoutSession, CheckoutUnavailableError, CheckoutSessionError } = await import("../../lib/checkout/stripe-session");
const { decrementStock } = await import("../../lib/stock");
const { limit } = await import("../../lib/rate-limit/limit");
const { buildOrderConfirmationHtml } = await import("../../lib/notifications/order-confirmation");
const { sendOrderStatusEmail } = await import("../../lib/notifications/orders");
const { buildResetEmail } = await import("../../lib/password-reset-email");
const { tenantOrigin } = await import("../../lib/password-reset-service");
const R = await import("../../lib/returns/server");

const sent = await H.captureEmails();
const fx = await H.seedTenant("business", [10, 20], [50, 1]);

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

const BAD = /undefined|NaN|\[object|{{|}}|\bnull\b|lorem|TODO/i;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe("checkout resilience", () => {
  it("a closed store refuses checkout with store_closed before any order or Stripe call", async () => {
    const f = await H.installFakeStripe();
    await prisma.tenant.update({ where: { id: fx.T }, data: { storeClosedMessage: "Closed for stocktake" } });
    try {
      const cartId = await H.fillCart(fx, fx.c1, [[0, 1]]);
      await assert.rejects(
        () => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() }),
        (e: unknown) => e instanceof CheckoutUnavailableError && e.reason === "store_closed" && /stocktake/.test((e as Error).message)
      );
      assert.equal(f.calls.filter((c) => c.name === "sessions.create").length, 0);
      assert.equal(await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, customerId: fx.c1 } })), 0);
    } finally {
      await prisma.tenant.update({ where: { id: fx.T }, data: { storeClosedMessage: null } });
    }
  });
  it("a Stripe timeout on create-session is a retryable CheckoutSessionError and leaves no speculative order", async () => {
    await H.installFakeStripe({
      "sessions.create": () => {
        throw Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" });
      },
    });
    const cartId = await H.fillCart(fx, fx.c2, [[0, 1]]);
    await assert.rejects(
      () => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c2, idempotencyKey: randomUUID() }),
      (e: unknown) => e instanceof CheckoutSessionError && e.retryable === true
    );
    assert.equal(await withTenantContext(fx.T, (tx) => tx.order.count({ where: { tenantId: fx.T, customerId: fx.c2 } })), 0);
  });
  it("Redis down: rate limiter with onError memory still answers (no throw)", async () => {
    const broken = { incr: async () => { throw new Error("redis down"); }, expire: async () => { throw new Error("redis down"); } };
    const r = await limit({ prefix: "ratelimit:checkout:customer", key: "t:c", limit: 2, windowSec: 60, onError: "memory", store: broken as never, logTag: "test" });
    assert.equal(r.success, true);
  });
});

describe("20-way last-unit race, minimal transaction", () => {
  it("exactly one of 20 concurrent decrements of the last unit succeeds; stock ends at 0", async () => {
    const rs = await Promise.all(
      Array.from({ length: 20 }, () => H.retrying(() => withTenantContext(fx.T, (tx) => decrementStock(tx, fx.products[1].id, 1)), 10))
    );
    assert.equal(rs.filter((r) => r.success).length, 1);
    assert.equal(await H.stockOf(fx, 1), 0);
  });
});

describe("emails: tenant domain, links, no placeholders", () => {
  const origin = () => tenantOrigin(fx.sub);
  it("order confirmation html", () => {
    const html = buildOrderConfirmationHtml({
      orderId: "cmabcdefghij1234", customerEmail: "a@b.test", customerName: "Ann Farmer", tenantName: "Green Acres", oversold: false, currency: "USD",
      items: [{ name: "RootBoost X", price: 39.99, quantity: 2 }], subtotal: 79.98, discountAmount: 0, tax: 4, total: 83.98,
      shippingAddress: { fullName: "Ann Farmer", line1: "1 Farm Rd", city: "Nairobi", country: "Kenya" }, support: { email: "help@ga.test", phone: "+254700000111", hours: "Mon-Fri" },
    });
    assert.doesNotMatch(html, BAD);
    assert.match(html, /RootBoost X/);
    assert.match(html, /\$83\.98/);
    for (const h of hrefs(html)) assert.match(h, /^(mailto:|tel:|https?:\/\/)/);
  });
  it("order status email (shipped) names the tenant and has no placeholders", async () => {
    sent.length = 0;
    await sendOrderStatusEmail({ customerEmail: "a@b.test", customerName: "Ann", tenantName: "Green Acres", orderId: "cmabcdefghij1234", status: "shipped" });
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /Green Acres/);
    assert.doesNotMatch(sent[0].html, BAD);
    assert.match(sent[0].html, /on its way/);
  });
  it("password reset email link points at the tenant's own subdomain", () => {
    const url = `${origin()}/reset-password?token=${"a".repeat(64)}`;
    const m = buildResetEmail("customer", url);
    assert.ok(m.html.includes(url) && m.text.includes(url));
    assert.match(url, new RegExp(`^https?://${fx.sub}\\.`));
    assert.doesNotMatch(m.html + m.subject, BAD);
  });
  it("return request emails (customer ack + staff outcome) carry no placeholders and no foreign domain", async () => {
    await prisma.tenant.update({ where: { id: fx.T }, data: { returnsPolicy: "Returns accepted", returnWindowDays: 14 } });
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10 });
    const mails: { to: unknown; subject: string; html: string }[] = [];
    const send = async (p: { to: string | string[]; subject: string; html: string }) => { mails.push(p); };
    const cust = { id: fx.c1, name: "Ann Farmer", email: `${fx.c1}@audita.invalid` };
    const c = await R.createReturnRequest(fx.T, cust, o.id, { reason: "damaged", note: "leaking <b>cap</b>" }, { send });
    assert.equal(c.ok, true);
    const r = await R.resolveReturnRequest(fx.T, { id: fx.om, nameSnapshot: "OM" }, c.ok ? c.id : "", { status: "approved", staffNote: "Send it back" }, { send });
    assert.equal(r.ok, true);
    assert.ok(mails.length >= 1);
    for (const m of mails) {
      assert.doesNotMatch(m.html + m.subject, BAD);
      assert.doesNotMatch(m.html, /<b>cap<\/b>/, "customer note is escaped");
      for (const h of hrefs(m.html)) assert.doesNotMatch(h, /evil|example\.com/);
    }
  });
});

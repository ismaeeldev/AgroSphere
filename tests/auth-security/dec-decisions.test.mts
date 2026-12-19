// DEC-1/4/5/6 regression tests (pure/static, no DB, no network). Run: npx tsx --env-file=.env.local tests/auth-security/dec-decisions.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.AUTH_SECRET ||= "test-secret-test-secret-test-secret";
const { decideTrialAction, trialEndFrom, trialDaysRemaining, TRIAL_DAYS } = await import("../../lib/billing/trial");
const { signMarketingUnsubToken, parseMarketingUnsubToken, listUnsubscribeHeaders, marketingUnsubUrl } = await import("../../lib/cart-recovery/unsubscribe");
const { buildAbandonedCartEmail } = await import("../../lib/cart-recovery/recover");
const { buildOrderConfirmationHtml } = await import("../../lib/notifications/order-confirmation");
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const DAY = 86_400_000;
const approved = new Date("2026-01-01T00:00:00Z");
const base = { status: "active", deletedAt: null, isDemo: false, trialEndsAt: trialEndFrom(approved), stripeSubscriptionId: null, trialReminderSentAt: null };
const at = (days: number) => new Date(approved.getTime() + days * DAY);

describe("DEC-1 trial decision (boundaries)", () => {
  it("trial is 14 days", () => assert.equal(TRIAL_DAYS, 14));
  it("day 10 none, day 11 remind (T-3), day 13 remind, day 13 already reminded none", () => {
    assert.equal(decideTrialAction(base, at(10), 7), "none");
    assert.equal(decideTrialAction(base, at(11), 7), "remind");
    assert.equal(decideTrialAction(base, at(13), 7), "remind");
    assert.equal(decideTrialAction({ ...base, trialReminderSentAt: at(11) }, at(13), 7), "none");
  });
  it("day 14 is inside grace: none; day 14+grace-epsilon none; 14+grace suspend", () => {
    assert.equal(decideTrialAction(base, at(14), 7), "none");
    assert.equal(decideTrialAction(base, new Date(at(21).getTime() - 1), 7), "none");
    assert.equal(decideTrialAction(base, at(21), 7), "suspend");
    assert.equal(decideTrialAction(base, at(15), 1), "suspend");
  });
  it("subscribed, grandfathered (null trial), suspended, deleted, demo are never acted on", () => {
    assert.equal(decideTrialAction({ ...base, stripeSubscriptionId: "sub_1" }, at(400), 7), "none");
    assert.equal(decideTrialAction({ ...base, trialEndsAt: null }, at(400), 7), "none");
    assert.equal(decideTrialAction({ ...base, status: "suspended" }, at(400), 7), "none");
    assert.equal(decideTrialAction({ ...base, deletedAt: at(1) }, at(400), 7), "none");
    assert.equal(decideTrialAction({ ...base, isDemo: true }, at(400), 7), "none");
  });
  it("days remaining", () => {
    assert.equal(trialDaysRemaining(null, at(0)), null);
    assert.equal(trialDaysRemaining(base.trialEndsAt, at(0)), 14);
    assert.equal(trialDaysRemaining(base.trialEndsAt, at(13)), 1);
    assert.equal(trialDaysRemaining(base.trialEndsAt, at(20)), 0);
  });
  it("wiring: approve sets trial, subscribe clears it, job registered, billing page shows it", () => {
    assert.match(read("app/api/super-admin/tenants/[id]/approve/route.ts"), /trialEndsAt: trialEndFrom/);
    assert.match(read("lib/billing/subscription-checkout.ts"), /trialEndsAt: null/);
    assert.match(read("app/api/inngest/route.ts"), /billingTrialExpiry/);
    assert.match(read("app/(dashboard)/dashboard/billing/page.tsx"), /trial-days-left/);
  });
});

describe("DEC-4 marketing consent", () => {
  it("unsubscribe token round-trips and rejects tampering", () => {
    const t = signMarketingUnsubToken("tenant1", "user1");
    assert.deepEqual(parseMarketingUnsubToken(t), { tenantId: "tenant1", userId: "user1" });
    assert.equal(parseMarketingUnsubToken(t.replace("user1", "user2")), null);
    assert.equal(parseMarketingUnsubToken(t.slice(0, -1)), null);
    assert.equal(parseMarketingUnsubToken("garbage"), null);
  });
  it("email carries the unsubscribe link and RFC 8058 headers", () => {
    const url = marketingUnsubUrl("https://s.example.com", signMarketingUnsubToken("t", "u"));
    const mail = buildAbandonedCartEmail({ tenantName: "Farm", lines: [{ name: "Seed", quantity: 1, image: "" }], cartUrl: "https://s.example.com/cart", unsubscribeUrl: url });
    assert.match(mail.html, /Unsubscribe/);
    assert.ok(mail.html.includes("/api/storefront/marketing/unsubscribe?token="));
    assert.equal(mail.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
    assert.equal(mail.headers["List-Unsubscribe"], `<${url}>`);
    assert.deepEqual(listUnsubscribeHeaders(url), mail.headers);
  });
  it("recovery SQL requires opt-in (or confirmed newsletter), verified email, and honours newsletter unsubscribe", () => {
    const src = read("lib/cart-recovery/recover.ts");
    assert.match(src, /u\."marketingOptIn" = true/);
    assert.match(src, /n\.status = 'confirmed'/);
    assert.match(src, /n2\.status = 'unsubscribed'/);
    assert.match(src, /u\."emailVerified" IS NOT NULL/);
  });
  it("shared mail helper forwards headers; signup checkbox is unchecked by default and persisted only when true", () => {
    assert.match(read("lib/resend.ts"), /headers\?: Record<string, string>/);
    assert.match(read("app/(storefront)/signup/page.tsx"), /useState\(false\); \/\/ DEC-4/);
    assert.match(read("app/api/customer/signup/route.ts"), /marketingOptIn: body\?\.marketingOptIn === true/);
  });
});

describe("DEC-5 / DEC-6 copy", () => {
  const NOTE = /Shipping and delivery are arranged and charged separately by the seller/;
  it("checkout, confirmation email and invoice state shipping is separate", () => {
    assert.match(read("components/storefront/checkout/CheckoutView.tsx"), NOTE);
    assert.match(read("lib/orders/invoice-pdf.ts"), NOTE);
    const html = buildOrderConfirmationHtml({ orderId: "o1", customerName: "A", items: [], subtotal: 1, discountAmount: 0, total: 1, currency: "usd", shippingAddress: {}, tenantName: "T" } as never);
    assert.match(html, NOTE);
  });
  it("suspended block points customers to the confirmation email and platform contact page", () => {
    const src = read("components/storefront/SuspendedStoreBlock.tsx");
    assert.match(src, /order confirmation email/);
    assert.match(src, /\/contact/);
    assert.doesNotMatch(src, /tenant\./);
  });
});

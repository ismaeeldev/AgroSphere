// audit-a: platform billing regressions (no DB, no network). Run: npx tsx --env-file=.env.local tests/audit/audit-a-billing.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { updateSubscriptionPrice } = await import("../../lib/billing/stripe-subscription");

/** Minimal Stripe fake that reproduces Stripe's idempotency contract: a repeated key (same account, within 24h) returns the FIRST response and executes nothing. */
function fakeSubscriptionStripe(startMinor: number) {
  const state = { unit: startMinor, priceSeq: 0, priceId: "price_0", updates: 0 };
  const cache = new Map<string, unknown>();
  const stripe = {
    subscriptions: {
      retrieve: async () => ({ items: { data: [{ id: "si_1", price: { id: state.priceId, unit_amount: state.unit, product: "prod_1", recurring: { interval: "month" } } }] } }),
      update: async (id: string, params: { items: { price_data: { unit_amount: number } }[] }, opts: { idempotencyKey: string }) => {
        if (cache.has(opts.idempotencyKey)) return cache.get(opts.idempotencyKey);
        state.unit = params.items[0].price_data.unit_amount;
        state.priceId = `price_${++state.priceSeq}`;
        state.updates++;
        const res = { id };
        cache.set(opts.idempotencyKey, res);
        return res;
      },
    },
    customers: {},
    products: {},
  };
  return { stripe: stripe as never, state };
}

describe("A-001 subscription price update must not be swallowed by Stripe's 24h idempotency replay", () => {
  it("upgrade -> downgrade -> upgrade again (same plan prices) ends on the upgraded price", async () => {
    const { stripe, state } = fakeSubscriptionStripe(2500);
    await updateSubscriptionPrice(stripe, "sub_1", 5000, "standard", "upgrade");
    assert.equal(state.unit, 5000);
    await updateSubscriptionPrice(stripe, "sub_1", 2500, "startup", "relock");
    assert.equal(state.unit, 2500);
    await updateSubscriptionPrice(stripe, "sub_1", 5000, "standard", "upgrade");
    assert.equal(state.unit, 5000, "second upgrade must really change the subscription");
  });
  it("downgrade -> upgrade -> downgrade again ends on the downgraded price", async () => {
    const { stripe, state } = fakeSubscriptionStripe(5000);
    await updateSubscriptionPrice(stripe, "sub_2", 2500, "startup", "relock");
    await updateSubscriptionPrice(stripe, "sub_2", 5000, "standard", "upgrade");
    await updateSubscriptionPrice(stripe, "sub_2", 2500, "startup", "relock");
    assert.equal(state.unit, 2500);
  });
  it("a replay whose target is already the live price performs no second update (no double proration)", async () => {
    const { stripe, state } = fakeSubscriptionStripe(2500);
    await updateSubscriptionPrice(stripe, "sub_3", 5000, "standard", "upgrade");
    await updateSubscriptionPrice(stripe, "sub_3", 5000, "standard", "upgrade");
    assert.equal(state.updates, 1);
  });
});

describe("A-002 the dunning email must not promise grace to a tenant that is already suspended for billing", () => {
  it("dunningReminderEmail: suspended tenant gets a suspension-aware message, active tenant keeps the grace countdown", async () => {
    const { dunningReminderEmail } = await import("../../lib/notifications/platform-billing");
    const active = dunningReminderEmail({ to: "o@x.invalid", tenantName: "T", amountDueMinor: 5000, currency: "usd", graceDaysLeft: 3 });
    assert.match(active.html, /stays online for 3 more day/);
    const suspended = dunningReminderEmail({ to: "o@x.invalid", tenantName: "T", amountDueMinor: 5000, currency: "usd", graceDaysLeft: 7, suspended: true });
    assert.doesNotMatch(suspended.html, /stays online/i, "a suspended store is not online");
    assert.match(suspended.html, /suspended/i);
    assert.match(suspended.html, /reactivates automatically/i);
  });
});

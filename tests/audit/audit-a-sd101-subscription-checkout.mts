// A-001 / SD-101 regression: the platform subscription is created via Stripe Checkout (subscription mode) and recorded by the webhook.
// REAL Stripe TEST mode + throwaway tenant, both removed at the end. Run: npx tsx --env-file=.env.local tests/audit/audit-a-sd101-subscription-checkout.mts
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { getStripe } = await import("../../lib/stripe/client");
const { createSubscriptionCheckoutUrl, handleSubscriptionCheckoutCompleted } = await import("../../lib/billing/subscription-checkout");
const { routeStripeWebhookEvent } = await import("../../lib/stripe/webhook-router");
if (!(process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_")) throw new Error("not a test key");
const stripe = getStripe();
const sub = `a101-${Date.now().toString(36)}`;
let id = "", cust: string | null = null;
try {
  const t = await prisma.tenant.create({ data: { name: "A101 throwaway", subdomain: sub, businessCategory: "Synthetic test data", plan: "standard", status: "active", ownerName: "A Owner", ownerEmail: "delivered@resend.dev", priceLockedAt: new Date() } as never });
  id = t.id;
  const url = await createSubscriptionCheckoutUrl(id, `http://${sub}.localhost:3300`);
  assert.ok(url && url.startsWith("https://checkout.stripe.com/"), "checkout url");
  const after = await prisma.tenant.findUnique({ where: { id }, select: { stripeCustomerId: true } });
  cust = after?.stripeCustomerId ?? null;
  assert.ok(cust, "customer created");
  const sessions = await stripe.checkout.sessions.list({ customer: cust!, limit: 1 });
  assert.equal(sessions.data[0].mode, "subscription");
  assert.ok((sessions.data[0].amount_total ?? 0) > 0, "priced");
  const ev = (subId: string) => ({ id: "evt_a101", type: "checkout.session.completed", data: { object: { id: "cs_x", mode: "subscription", customer: cust, subscription: subId, metadata: { tenantId: id } } } }) as never;
  assert.equal(await routeStripeWebhookEvent(ev("sub_first")), true);
  await handleSubscriptionCheckoutCompleted(ev("sub_second")); // replay with another id must not overwrite
  assert.equal((await prisma.tenant.findUnique({ where: { id }, select: { stripeSubscriptionId: true } }))?.stripeSubscriptionId, "sub_first");
  assert.equal(await createSubscriptionCheckoutUrl(id, "http://x"), null, "no second checkout once subscribed");
  console.log("PASS A-001 subscription checkout + webhook");
} finally {
  if (cust) await stripe.customers.del(cust).catch(() => {});
  if (id) await prisma.tenant.deleteMany({ where: { id } });
  await prisma.$disconnect();
}

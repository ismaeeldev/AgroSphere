// Evidence script (A-001): REAL Stripe TEST mode, throwaway customer + subscription on the platform account, removed at the end. Run: npx tsx --env-file=.env.local tests/audit/audit-a-evidence-subscription-idempotency.mts
// REAL Stripe TEST-mode probe of the subscription price-update idempotency (A-001). Creates a throwaway customer + subscription and removes them.
const { getStripe } = await import("../../lib/stripe/client");
const { ensureStripeCustomer, ensureSubscription, updateSubscriptionPrice } = await import("../../lib/billing/stripe-subscription");
const stripe = getStripe();
if (!(process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_")) throw new Error("not a test key");
const tId = `auda_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let custId: string | null = null, subId: string | null = null;
const unit = async () => (await stripe.subscriptions.retrieve(subId!)).items.data[0].price.unit_amount;
try {
  custId = await ensureStripeCustomer(stripe, { id: tId, name: "auda probe " + tId, ownerEmail: null, stripeCustomerId: null });
  const pm = await stripe.paymentMethods.attach("pm_card_visa", { customer: custId });
  await stripe.customers.update(custId, { invoice_settings: { default_payment_method: pm.id } });
  const r = await ensureSubscription(stripe, { id: tId, name: "auda", ownerEmail: null, stripeCustomerId: custId, stripeSubscriptionId: null }, 2500, "audita");
  subId = r.subscriptionId;
  console.log("created sub unit", await unit());
  await updateSubscriptionPrice(stripe, subId, 5000, "audita", "upgrade");
  console.log("after upgrade->5000:", await unit());
  await updateSubscriptionPrice(stripe, subId, 2500, "audita", "relock");
  console.log("after downgrade->2500:", await unit());
  await updateSubscriptionPrice(stripe, subId, 5000, "audita", "upgrade");
  console.log("after SECOND upgrade->5000 (expected 5000):", await unit());
} catch (e) { console.log("ERR", (e as Error).message); }
finally {
  try { if (subId) await stripe.subscriptions.cancel(subId); } catch (e) { console.log("cleanup sub", (e as Error).message); }
  try { if (custId) await stripe.customers.del(custId); } catch (e) { console.log("cleanup cust", (e as Error).message); }
  try { const p = await stripe.products.search({ query: "metadata['agrosphere_plan']:'audita'" }); for (const x of p.data) await stripe.products.update(x.id, { active: false }); } catch (e) { console.log("cleanup prod", (e as Error).message); }
  console.log("done");
}

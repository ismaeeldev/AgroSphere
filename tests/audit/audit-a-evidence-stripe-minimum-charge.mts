// Evidence script (A-004): REAL Stripe TEST mode; shows the amount_too_small error code and the 0.50 USD minimum. Creates and expires Checkout Sessions only. Run: npx tsx --env-file=.env.local tests/audit/audit-a-evidence-stripe-minimum-charge.mts
const { getStripe } = await import("../../lib/stripe/client");
const stripe = getStripe();
if (!(process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_test_")) throw new Error("not test");
for (const amt of [20, 49, 50]) {
  try {
    const s = await stripe.checkout.sessions.create({ mode: "payment", line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amt, product_data: { name: "auda probe" } } }], success_url: "https://example.com/s", cancel_url: "https://example.com/c" });
    console.log(amt, "OK", s.id);
    await stripe.checkout.sessions.expire(s.id);
  } catch (e: unknown) { const x = e as { type?: string; code?: string; statusCode?: number; message?: string }; console.log(amt, "ERR", x.type, x.code, x.statusCode, String(x.message).slice(0, 150)); }
}

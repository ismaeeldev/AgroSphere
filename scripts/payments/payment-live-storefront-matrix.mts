// LIVE storefront purchase matrix against Stripe TEST mode (refuses non-sk_test_ keys). For each scenario the app's REAL create-session code runs against real
// Stripe; the payment is a real PaymentIntent with the Session's destination/on_behalf_of/fee; the real paid Session goes to handlePaymentConfirmation.
// Asserts the money lands in the company's own connected account per the fee rule, in every scenario:
//   multi-line carts, percentage + fixed coupons, USD / EUR / JPY (zero-decimal), and real Stripe Tax (temporary CA registration on the test connected account).
//   npx tsx --env-file=.env.local scripts/payments/payment-live-storefront-matrix.mts [--connect-account=acct_...]
import assert from "node:assert/strict";
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!key.startsWith("sk_test_")) throw new Error("refusing: not a Stripe TEST key");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { getStripe } = await import("../../lib/stripe/client");
const { accountIdColumns } = await import("../../lib/stripe/connect-account-crypto");
const H = await import("../../tests/helpers/audit-a.mts");
const { purgeTenant } = await import("../../tests/helpers/r12i.mts");
const { assertPaymentInvariants } = await import("../../tests/helpers/payment-invariants.mts");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { currencyExponent } = await import("../../lib/checkout/take-rate");
const { inngest } = await import("../../lib/inngest/client");
const { randomUUID } = await import("node:crypto");
import type Stripe from "stripe";
const stripe = getStripe();
const ACCT = process.argv.find((a) => a.startsWith("--connect-account="))?.split("=")[1] ?? "acct_1UhLwHAyefwaDr3Z";
const log = (...a: unknown[]) => console.log("MATRIX", ...a);
let failed = 0;
await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
assert.ok((await stripe.accounts.retrieve(ACCT)).charges_enabled, "connected account must have charges enabled");

const CA = { fullName: "Live Test", phone: "+14155550100", line1: "354 Oyster Point Blvd", line2: "", city: "South San Francisco", region: "CA", postalCode: "94080", country: "US" };
const OR = { fullName: "Live Test", phone: "+15035550100", line1: "1111 SW 5th Ave", line2: "", city: "Portland", region: "OR", postalCode: "97204", country: "US" }; // Oregon: no sales tax
const FR = { fullName: "Live Test", phone: "+33100000000", line1: "10 Rue de Rivoli", line2: "", city: "Paris", region: "", postalCode: "75001", country: "FR" };
const JP = { fullName: "Live Test", phone: "+81300000000", line1: "1-1 Chiyoda", line2: "", city: "Tokyo", region: "", postalCode: "100-0001", country: "JP" };

interface Scenario { name: string; currency: string; prices: number[]; lines: [number, number][]; coupon?: { type: "percentage" | "fixed"; value: number }; address: typeof CA; expectTax?: boolean }
const SCENARIOS: Scenario[] = [
  { name: "USD 2 lines + 15% coupon", currency: "USD", prices: [10, 19.99], lines: [[0, 3], [1, 2]], coupon: { type: "percentage", value: 15 }, address: OR },
  { name: "USD 3 lines + fixed 5.00 coupon", currency: "USD", prices: [10, 19.99, 0.1], lines: [[0, 1], [1, 2], [2, 7]], coupon: { type: "fixed", value: 5 }, address: OR },
  { name: "EUR 2 lines + 12.5% coupon", currency: "EUR", prices: [24.5, 9.99], lines: [[0, 2], [1, 3]], coupon: { type: "percentage", value: 12.5 }, address: FR },
  { name: "JPY (zero-decimal) 2 lines", currency: "JPY", prices: [1500, 2800], lines: [[0, 2], [1, 1]], address: JP },
  { name: "JPY (zero-decimal) 2 lines + 10% coupon", currency: "JPY", prices: [1500, 2800], lines: [[0, 3], [1, 2]], coupon: { type: "percentage", value: 10 }, address: JP },
  { name: "USD + REAL Stripe Tax (California)", currency: "USD", prices: [40, 25], lines: [[0, 2], [1, 1]], address: CA, expectTax: true },
];

async function run(sc: Scenario) {
  const fx = await H.seedTenant("business", sc.prices, sc.prices.map(() => 100), { connect: false });
  try {
    await prisma.tenant.update({ where: { id: fx.T }, data: { ...accountIdColumns(ACCT), stripeOnboardingComplete: true, stripeDetailsSubmitted: true } });
    await withTenantContext(fx.T, async (tx) => { await tx.product.updateMany({ where: { tenantId: fx.T }, data: { currency: sc.currency } }); });
    let discountId: string | undefined;
    if (sc.coupon) {
      discountId = (await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: `LIVE${Date.now().toString(36)}`.toUpperCase(), type: sc.coupon!.type, value: sc.coupon!.value, scope: "store_wide", scopeIds: [], isActive: true, usageLimitPerCustomer: null } }))).id;
    }
    const stocksBefore = await Promise.all(sc.prices.map((_, i) => H.stockOf(fx, i)));
    const cartId = await H.fillCart(fx, fx.c1, sc.lines);
    await withTenantContext(fx.T, (tx) => tx.cart.update({ where: { id: cartId }, data: { shippingAddress: sc.address } }));
    const { orderId } = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID(), ...(discountId ? { discountId } : {}) });
    const order = await withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { stripeCheckoutSessionId: true, applicationFeeAmount: true, currency: true, subtotal: true, discountAmount: true, total: true } }));
    const open = await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId!);
    const exp = currencyExponent(sc.currency); const mul = 10 ** exp;
    assert.equal(order.currency, sc.currency);
    // pricing: subtotal - discount == the pre-tax net the app stored; the Stripe session shows that net (+ tax when Stripe Tax applies)
    const listMinor = sc.lines.reduce((s, [i, q]) => s + Math.round(sc.prices[i]! * mul) * q, 0);
    assert.equal(Math.round(Number(order.subtotal) * mul), listMinor, "subtotal == sum(price*qty)");
    if (sc.coupon?.type === "percentage") {
      const bp = Math.round(sc.coupon.value * 100);
      assert.equal(Math.round(Number(order.discountAmount) * mul), Math.round((listMinor * bp) / 10000), "percentage coupon exact");
    }
    if (sc.coupon?.type === "fixed") assert.equal(Math.round(Number(order.discountAmount) * mul), Math.round(sc.coupon.value * mul), "fixed coupon exact");
    const tax = open.total_details?.amount_tax ?? 0;
    const net = Math.round(Number(order.total) * mul);
    assert.equal(open.amount_total, net + tax, "Stripe session total == app net + Stripe Tax");
    if (sc.expectTax) assert.ok(tax > 0, `Stripe Tax collected something (got ${tax})`); else assert.equal(tax, 0, "no tax expected");
    assert.equal(open.currency, sc.currency.toLowerCase());
    const fee = Math.round(Number(order.applicationFeeAmount) * mul);
    const pi = await stripe.paymentIntents.create({
      amount: open.amount_total!, currency: open.currency!, payment_method: "pm_card_visa", confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" },
      transfer_data: { destination: ACCT }, on_behalf_of: ACCT, application_fee_amount: fee, metadata: { orderId, tenantId: fx.T, audit_run: "storefront-matrix" },
    });
    assert.equal(pi.status, "succeeded");
    await handlePaymentConfirmation({ id: `evt_matrix_${open.id}`, type: "checkout.session.completed", data: { object: { ...open, status: "complete", payment_status: "paid", payment_intent: pi.id } } } as never);
    await stripe.checkout.sessions.expire(open.id).catch(() => undefined);
    // DB side
    const o = await H.orderRow(fx, orderId);
    assert.equal(o.status, "payment_confirmed");
    assert.equal(Math.round(Number(o.total) * mul), open.amount_total, "order.total == what the customer paid (tax included)");
    assert.equal(Math.round(Number(o.tax ?? 0) * mul), tax, "order.tax == Stripe Tax");
    for (const [i, q] of sc.lines) assert.equal(await H.stockOf(fx, i), stocksBefore[i]! - q, `stock of product ${i} decremented once`);
    // Stripe side: the money lands in the company's own account
    const p = await stripe.paymentIntents.retrieve(pi.id, { expand: ["latest_charge.transfer"] });
    const ch = p.latest_charge as Stripe.Charge; const tr = ch.transfer as Stripe.Transfer;
    assert.equal(ch.amount, open.amount_total, "customer charged the session total");
    assert.equal(ch.transfer_data?.destination, ACCT); assert.equal(ch.on_behalf_of, ACCT); assert.equal(tr.destination, ACCT);
    assert.equal(ch.application_fee_amount, fee, "platform fee == fee stored on the order");
    assert.ok(fee > 0 && fee < ch.amount * 0.2, "fee is a pass-through, not a take rate");
    const bt = (await stripe.balanceTransactions.list({ limit: 5, source: tr.destination_payment as string }, { stripeAccount: ACCT })).data[0];
    assert.ok(bt, "company-side balance transaction exists");
    log("  money", JSON.stringify({ charged: `${ch.amount} ${ch.currency}`, fee, tax, transferred: `${tr.amount} ${tr.currency}`, companyGross: `${bt.amount} ${bt.currency}`, companyNet: bt.net, companyFeeTaken: bt.fee }));
    if (bt.currency === ch.currency) { assert.equal(bt.amount, ch.amount); assert.equal(bt.fee, fee); assert.equal(bt.net, ch.amount - fee); }
    else {
      // cross-currency settlement: payment and fee are converted at the SAME rate, so company net = converted(total - fee), within 1 minor unit of rounding
      const rate = bt.amount / ch.amount;
      assert.ok(Math.abs(bt.fee - fee * rate) <= 1.5, `fee converted at the payment's rate (${bt.fee} vs ${(fee * rate).toFixed(2)})`);
      assert.equal(bt.net, bt.amount - bt.fee);
    }
    await assertPaymentInvariants(fx.T, sc.name);
  } finally { await purgeTenant(fx.T).catch((e) => log("purge failed", String(e).slice(0, 120))); }
}

// Real Stripe Tax needs a registration where tax is collected: add a TEMPORARY California registration on the TEST connected account, expire it afterwards.
let regId: string | null = null;
try {
  const reg = await stripe.tax.registrations.create({ country: "US", country_options: { us: { state: "CA", type: "state_sales_tax" } }, active_from: "now" }, { stripeAccount: ACCT });
  regId = reg.id; log("temporary tax registration", regId);
} catch (e) { log("could not create tax registration (tax scenario may fail):", String((e as Error).message).slice(0, 200)); }
try {
  for (const sc of SCENARIOS) {
    try { await run(sc); log("ok  ", sc.name); } catch (e) { failed++; log("FAIL", sc.name, String((e as Error).message).slice(0, 500)); }
  }
} finally {
  if (regId) { try { await stripe.tax.registrations.update(regId, { expires_at: "now" }, { stripeAccount: ACCT }); log("temporary tax registration expired"); } catch (e) { log("could not expire registration", String((e as Error).message).slice(0, 160)); } }
}
log(failed ? `${failed} SCENARIO(S) FAILED` : "ALL STOREFRONT SCENARIOS PASSED");
process.exit(failed ? 1 : 0);

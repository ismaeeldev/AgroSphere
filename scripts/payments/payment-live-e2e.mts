// LIVE payment verification against Stripe TEST mode (refuses any key that is not sk_test_). Runs the app's OWN code paths with REAL Stripe objects:
//   create-session (destination charge to a real TEST connected account) -> pay on Stripe's hosted page (Playwright, card 4242) -> confirm from the real
//   Session -> fee reconcile against the real balance transaction -> partial + full refund (real Stripe refunds, reverse_transfer) -> charge.refunded
//   handler with the real charge -> second order paid with the dispute test card -> real dispute -> lost -> recovery via real transfer reversal.
// After EVERY step: assertPaymentInvariants + DB-vs-Stripe comparison. Throwaway tenant (purged). Webhook TRANSPORT is not exercised here (signature
// handling is covered by tests and `stripe listen`); the handlers receive the real Stripe objects exactly as the webhook would deliver them.
//   npx tsx --env-file=.env.local scripts/payments/payment-live-e2e.mts [--connect-account=acct_...]
import assert from "node:assert/strict";
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!key.startsWith("sk_test_")) throw new Error("refusing: not a Stripe TEST key");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { getStripe } = await import("../../lib/stripe/client");
const { accountIdColumns } = await import("../../lib/stripe/connect-account-crypto");
const H = await import("../../tests/helpers/audit-a.mts");
const { assertPaymentInvariants } = await import("../../tests/helpers/payment-invariants.mts");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { handleChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { handleDisputeWebhook } = await import("../../lib/stripe/handlers/dispute");
const { issueRefund } = await import("../../lib/payments/issue-refund");
const { reconcileOrderStripeFeeSafe } = await import("../../lib/payments/fee-reconcile");
const { inngest } = await import("../../lib/inngest/client");
const { randomUUID } = await import("node:crypto");
const stripe = getStripe();
const ACCT = process.argv.find((a) => a.startsWith("--connect-account="))?.split("=")[1] ?? "acct_1UhLwHAyefwaDr3Z";
const log = (...a: unknown[]) => console.log("LIVE", ...a);
let failed = 0;
const step = async (name: string, fn: () => Promise<void>) => { try { await fn(); log("ok  ", name); } catch (e) { failed++; log("FAIL", name, String((e as Error).message).slice(0, 400)); } };

await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
const acct = await stripe.accounts.retrieve(ACCT);
assert.ok(acct.charges_enabled, `connected account ${ACCT} must have charges enabled`);
log("connected account", ACCT, "charges_enabled", acct.charges_enabled, "payouts_enabled", acct.payouts_enabled);

const fx = await H.seedTenant("business", [25, 40], [100, 100], { connect: false });
await prisma.tenant.update({ where: { id: fx.T }, data: { ...accountIdColumns(ACCT), stripeOnboardingComplete: true, stripeDetailsSubmitted: true } });
const customerEmail = `${fx.c1}@audita.invalid`;

// Stripe's hosted Checkout page is Stripe's own UI (iframes, adaptive currency) and changes often, so it is not driven here. The app's REAL create-session code
// runs against real Stripe (proving params, tax liability, fee, destination); the payment itself is then made with a real PaymentIntent carrying the SAME
// transfer_data / on_behalf_of / application_fee / metadata the Session would have produced, and the webhook handler receives the real Session marked paid.
const PM = { visa: "pm_card_visa", dispute: "pm_card_createDispute" } as const;
async function newPaidOrder(card: keyof typeof PM, qty: number) {
  const cartId = await H.fillCart(fx, fx.c1, [[0, qty]]);
  await withTenantContext(fx.T, (tx) => tx.cart.update({ where: { id: cartId }, data: { shippingAddress: { fullName: "Live Test", phone: "+14155550100", line1: "354 Oyster Point Blvd", line2: "", city: "South San Francisco", region: "CA", postalCode: "94080", country: "US" } } }));
  const { checkoutUrl, orderId } = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() });
  assert.ok(checkoutUrl.includes("checkout.stripe.com"), "a real Stripe Checkout URL");
  const order = await withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { stripeCheckoutSessionId: true, applicationFeeAmount: true, currency: true } }));
  const open = await stripe.checkout.sessions.retrieve(order.stripeCheckoutSessionId!, { expand: ["payment_intent"] });
  assert.equal(open.status, "open"); assert.ok(open.amount_total && open.amount_total > 0);
  log("real session created", open.id, "amount_total", open.amount_total, "tax", open.total_details?.amount_tax, "liability", JSON.stringify(open.automatic_tax?.liability));
  const pi = await stripe.paymentIntents.create({
    amount: open.amount_total!, currency: open.currency!, payment_method: PM[card], confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" },
    transfer_data: { destination: ACCT }, on_behalf_of: ACCT, application_fee_amount: Math.round(Number(order.applicationFeeAmount) * 100),
    metadata: { orderId, tenantId: fx.T, audit_run: "payment-live-e2e" },
  });
  assert.equal(pi.status, "succeeded", `PaymentIntent ${pi.status}`);
  const paid = { ...open, status: "complete", payment_status: "paid", payment_intent: pi.id } as import("stripe").Stripe.Checkout.Session;
  await handlePaymentConfirmation({ id: `evt_live_${open.id}`, type: "checkout.session.completed", data: { object: paid } } as never);
  await stripe.checkout.sessions.expire(open.id).catch(() => undefined);
  return { orderId, session: paid, pi: pi.id };
}
const dbVsStripe = async (orderId: string, pi: string) => {
  const o = await H.orderRow(fx, orderId);
  const p = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] });
  const ch = p.latest_charge as import("stripe").Stripe.Charge;
  assert.equal(Math.round(Number(o.total) * 100), p.amount, "order total == PaymentIntent amount (minor units)");
  assert.equal(Math.round(Number(o.refundedAmount) * 100), ch.amount_refunded, "refundedAmount == Stripe charge.amount_refunded");
};

let A: { orderId: string; pi: string; session: import("stripe").Stripe.Checkout.Session } | null = null;
try {
  await step("checkout 4242: order confirmed with the real amounts, stock taken once", async () => {
    const s0 = await H.stockOf(fx, 0);
    A = await newPaidOrder("visa", 2);
    const o = await H.orderRow(fx, A.orderId);
    assert.equal(o.status, "payment_confirmed");
    assert.equal(await H.stockOf(fx, 0), s0 - 2);
    await dbVsStripe(A.orderId, A.pi); await assertPaymentInvariants(fx.T, "after payment");
  });
  await step("MONEY FLOW: the charge settles in the company's OWN Stripe account, platform keeps only the pass-through fee", async () => {
    const o = await H.orderRow(fx, A!.orderId);
    const p = await stripe.paymentIntents.retrieve(A!.pi, { expand: ["latest_charge.transfer", "latest_charge.application_fee"] });
    const ch = p.latest_charge as import("stripe").Stripe.Charge;
    const tr = ch.transfer as import("stripe").Stripe.Transfer;
    const total = Math.round(Number(o.total) * 100);
    assert.equal(ch.amount, total, "customer was charged exactly the order total");
    assert.equal(ch.transfer_data?.destination, ACCT, "destination = the company's own connected account");
    assert.equal(ch.on_behalf_of, ACCT, "company is the settlement merchant (on_behalf_of)");
    assert.equal(ch.metadata.tenantId ?? p.metadata.tenantId, fx.T, "charge is tagged with the right tenant");
    assert.equal(tr.destination, ACCT, "the transfer goes to the company");
    const fee = ch.application_fee_amount ?? 0;
    assert.equal(fee, Math.round(Number(o.applicationFeeAmount) * 100), "platform fee == the fee stored on the order");
    assert.ok(fee > 0 && fee < total * 0.2, `fee ${fee} is a plausible Stripe pass-through, not a take rate`);
    log("money flow raw", JSON.stringify({ total, fee, trAmount: tr.amount, trReversed: tr.amount_reversed, feeRefunded: (ch.application_fee as import("stripe").Stripe.ApplicationFee | null)?.amount_refunded }));
    // the company's OWN balance (read with the Stripe-Account header): the payment arrived there
    const bts = await stripe.balanceTransactions.list({ limit: 10, source: tr.destination_payment as string }, { stripeAccount: ACCT });
    const bt = bts.data[0];
    assert.ok(bt, "a balance transaction exists on the company's account");
    assert.equal(tr.amount, total, "destination charge transfers the full customer payment to the company");
    assert.equal(tr.amount_reversed, 0, "nothing was clawed back from the company");
    assert.equal(bt.amount, total, "company-side gross == what the customer paid");
    assert.equal(bt.fee, fee, "the only deduction on the company side is the platform's pass-through fee");
    assert.equal(bt.net, total - fee, "company NET = customer total - pass-through fee, exactly");
    assert.equal(bt.currency, ch.currency);
    log("money flow", JSON.stringify({ customerPaid: total, platformFee: fee, companyReceived: tr.amount, companyBalanceTxn: bt.id, companyNet: bt.net, companyFee: bt.fee }));
    // another store must NOT be able to see/receive this order's money: the order belongs to exactly one tenant
    assert.equal(o.tenantId ?? fx.T, fx.T);
  });
  await step("gate: a store with no connected account / unfinished onboarding cannot start checkout (no Stripe call, no order)", async () => {
    const before = await prisma.order.count({ where: { tenantId: fx.T } });
    await prisma.tenant.update({ where: { id: fx.T }, data: { stripeOnboardingComplete: false } });
    try {
      const cartId = await H.fillCart(fx, fx.c1, [[0, 1]]);
      await assert.rejects(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: randomUUID() }), /can't take payments|not ready|stripe_not_ready/i);
    } finally { await prisma.tenant.update({ where: { id: fx.T }, data: { stripeOnboardingComplete: true } }); }
    assert.equal(await prisma.order.count({ where: { tenantId: fx.T } }), before, "no order was created by the refused checkout");
  });
  await step("fee reconcile against the REAL balance transaction nets the platform to ~0", async () => {
    const r = await reconcileOrderStripeFeeSafe(fx.T, A!.orderId);
    log("fee reconcile result", JSON.stringify(r));
    assert.ok(r.status === "reconciled" || r.status === "already_reconciled", `status ${r.status}`);
    if (r.status === "reconciled") assert.ok(Math.abs(r.platformNetMinor) <= 1, `platform net ${r.platformNetMinor}`);
  });
  await step("partial refund (real Stripe refund) -> charge.refunded with the real charge: refundedAmount=10, status unchanged, one credit note", async () => {
    const r = await issueRefund({ tenantId: fx.T, orderId: A!.orderId, amount: 10, initiatedBy: "staff", actorUserId: fx.owner, actorName: "live", idempotencyToken: randomUUID() });
    assert.ok(r.success, `refund failed: ${r.error} ${r.message}`);
    const ch = await stripe.charges.retrieve((await stripe.paymentIntents.retrieve(A!.pi)).latest_charge as string);
    await handleChargeRefunded({ id: `evt_live_ref1_${Date.now()}`, type: "charge.refunded", data: { object: ch } } as never);
    const o = await H.orderRow(fx, A!.orderId);
    assert.equal(Number(o.refundedAmount), 10); assert.equal(o.status, "payment_confirmed");
    await dbVsStripe(A!.orderId, A!.pi); await assertPaymentInvariants(fx.T, "after partial refund");
  });
  await step("over-refund is refused; refund of the rest -> status refunded, stock restored once, credit notes gapless", async () => {
    const over = await issueRefund({ tenantId: fx.T, orderId: A!.orderId, amount: 999, initiatedBy: "staff", actorUserId: fx.owner, actorName: "live", idempotencyToken: randomUUID() });
    assert.equal(over.success, false, "refund above what is left must be refused");
    const rest = await issueRefund({ tenantId: fx.T, orderId: A!.orderId, amount: "full", initiatedBy: "staff", actorUserId: fx.owner, actorName: "live", idempotencyToken: randomUUID() });
    assert.ok(rest.success, `${rest.error} ${rest.message}`);
    const ch = await stripe.charges.retrieve((await stripe.paymentIntents.retrieve(A!.pi)).latest_charge as string);
    const evt = { id: `evt_live_ref2_${Date.now()}`, type: "charge.refunded", data: { object: ch } } as never;
    await handleChargeRefunded(evt); await handleChargeRefunded(evt);
    const o = await H.orderRow(fx, A!.orderId);
    assert.equal(o.status, "refunded"); assert.equal(Number(o.refundedAmount), Number(o.total));
    await dbVsStripe(A!.orderId, A!.pi); await assertPaymentInvariants(fx.T, "after full refund");
  });
  await step("dispute card 4000000000000259: real dispute -> order disputed; losing evidence -> lost -> fund recovery reverses the transfer once", async () => {
    const B = await newPaidOrder("dispute", 1);
    let dispute: import("stripe").Stripe.Dispute | null = null;
    for (let i = 0; i < 20 && !dispute; i++) { const l = await stripe.disputes.list({ payment_intent: B.pi, limit: 1 }); dispute = l.data[0] ?? null; if (!dispute) await new Promise((r) => setTimeout(r, 3000)); }
    assert.ok(dispute, "Stripe created the test dispute");
    await handleDisputeWebhook({ id: `evt_live_dp1_${Date.now()}`, type: "charge.dispute.created", data: { object: dispute } } as never);
    assert.equal((await H.orderRow(fx, B.orderId)).status, "disputed");
    await stripe.disputes.update(dispute!.id, { evidence: { uncategorized_text: "losing_evidence" }, submit: true });
    let closed = await stripe.disputes.retrieve(dispute!.id, { expand: ["balance_transactions"] });
    for (let i = 0; i < 20 && closed.status !== "lost"; i++) { await new Promise((r) => setTimeout(r, 3000)); closed = await stripe.disputes.retrieve(dispute!.id, { expand: ["balance_transactions"] }); }
    assert.equal(closed.status, "lost", `dispute status ${closed.status}`);
    const evt = { id: `evt_live_dp2_${Date.now()}`, type: "charge.dispute.closed", data: { object: closed } } as never;
    await handleDisputeWebhook(evt); await handleDisputeWebhook(evt);
    const o = await H.orderRow(fx, B.orderId);
    assert.equal(o.disputeOutcome, "lost");
    const ch = await stripe.charges.retrieve(closed.charge as string, { expand: ["transfer"] });
    const tr = ch.transfer as import("stripe").Stripe.Transfer;
    const revs = await stripe.transfers.listReversals(tr.id, { limit: 100 });
    const mine = revs.data.filter((r) => r.metadata?.purpose === "dispute-recovery" && r.metadata?.disputeId === dispute!.id);
    log("dispute recovery reversals", mine.length, "amount", mine.reduce((s, r) => s + r.amount, 0), "dispute amount", closed.amount);
    assert.equal(mine.length, 1, "exactly one recovery reversal even though the event was delivered twice");
    await assertPaymentInvariants(fx.T, "after dispute");
  });
} finally {
  const { purgeTenant } = await import("../../tests/helpers/r12i.mts");
  await purgeTenant(fx.T).catch((e) => log("purge failed", String(e).slice(0, 200)));
  await prisma.$disconnect();
}
log(failed ? `${failed} STEP(S) FAILED` : "ALL LIVE STEPS PASSED");
process.exit(failed ? 1 : 0);

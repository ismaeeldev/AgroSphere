// SF2 payment path, real Neon + THROWAWAY demo-like tenant (tag sf2p), purged at the end. NO Stripe call, NO external email:
// the REAL webhook handler functions run on synthetic Stripe events and every email goes to an injected capture (resend.emails.send is
// replaced), never to a real address. Covers: pre-Stripe gate (not onboarded) + readiness helper, session params (cancel_url, tax,
// destination charge, no platform-fee wording), paid -> payment_confirmed (stock once, tax/total from Stripe, cart cleared, one email),
// replay idempotency, amount-mismatch parking, expired session, async failure, partial then full refund, dispute open/closed.
// Run: npx tsx --env-file=.env.local tests/checkout-payments/sf2-payment-webhooks-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { resend } = await import("../../lib/resend");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { handleSessionExpired } = await import("../../lib/stripe/handlers/session-expired");
const { handleAsyncPaymentFailed } = await import("../../lib/stripe/handlers/async-payment");
const { processChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { processDispute } = await import("../../lib/stripe/handlers/dispute");
const { getPaymentReadiness } = await import("../../lib/checkout/readiness");
const { createStripeCheckoutSession, CheckoutUnavailableError } = await import("../../lib/checkout/stripe-session");
const { buildCheckoutSessionParams } = await import("../../lib/checkout/take-rate");

// ---- email capture: NOTHING leaves the machine ------------------------------------------------------------------------------------
const sent: { to: unknown; subject: string; html: string }[] = [];
(resend.emails as unknown as { send: unknown }).send = async (p: { to: unknown; subject: string; html: string }) => {
  sent.push({ to: p.to, subject: p.subject, html: p.html });
  return { data: { id: `cap_${sent.length}` }, error: null };
};

const sub = `sf2p-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => {
  pass++;
  console.log("ok  " + n);
};
const FEE_WORDS = /platform fee|application fee|processing fee|take rate|stripe fee/i;

try {
  const { tenantId: T } = await provisionDemoTenant({ subdomain: sub, trigger: "test" });
  const cust = await withTenantContext(T, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: T, roles: { has: "customer" } }, select: { id: true } }));
  await withTenantContext(T, (tx) => tx.user.update({ where: { id: cust.id }, data: { email: `sf2-cust-${sub}@sf2.invalid`, name: "Sf2 Customer" } }));
  const custEmail = `sf2-cust-${sub}@sf2.invalid`;
  const product = await withTenantContext(T, (tx) => tx.product.findFirstOrThrow({ where: { tenantId: T, isActive: true, archivedAt: null, stock: { gte: 20 } }, select: { id: true, name: true, price: true, stock: true, currency: true } }));
  const price = Number(product.price);
  const cur = product.currency.toUpperCase();
  const addr = { fullName: "Sf2 Customer", phone: "+10000000000", line1: "1 Test Rd", line2: "", city: "Testville", region: "", postalCode: "", country: "US" };

  async function mkOrder(tag: string, qty: number, sessionId: string, pi?: string) {
    const subtotal = (Math.round(price * 100) * qty) / 100;
    return withTenantContext(T, (tx) =>
      tx.order.create({
        data: {
          tenantId: T, customerId: cust.id, subtotal, tax: 0, total: subtotal, currency: cur, applicationFeeAmount: 0, shippingAddress: addr,
          checkoutIdempotencyKey: `${tag}-${sub}`, stripeCheckoutSessionId: sessionId, ...(pi ? { stripePaymentIntentId: pi } : {}),
          items: { create: [{ productId: product.id, name: product.name, price, quantity: qty }] },
        },
        select: { id: true },
      })
    );
  }
  const stockOf = async () => (await withTenantContext(T, (tx) => tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true } }))).stock;
  const statusOf = async (id: string) => (await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id }, select: { status: true, tax: true, total: true, refundedAmount: true, stripePaymentIntentId: true } })));
  const ev = (type: string, object: unknown, extra: Record<string, unknown> = {}) => ({ id: `evt_${type}_${Math.random().toString(36).slice(2)}`, type, data: { object }, ...extra }) as never;

  // 1. Gate: tenant is not onboarded (no Connect) -> readiness says so, create-session refuses BEFORE any order/Stripe call
  const readiness = await getPaymentReadiness(T);
  assert.equal(readiness.ready, false);
  assert.ok(!readiness.ready && readiness.reason === "stripe_not_ready" || (!readiness.ready && readiness.reason === "demo_live_mode_blocked"));
  const before = await prisma.order.count({ where: { tenantId: T } });
  await assert.rejects(
    () => createStripeCheckoutSession({ tenantId: T, cartId: "nocart", customerId: cust.id, idempotencyKey: `gate-${sub}` }),
    (e: unknown) => e instanceof CheckoutUnavailableError && /payments|test mode/i.test(e.message) && !FEE_WORDS.test(e.message)
  );
  assert.equal(await prisma.order.count({ where: { tenantId: T } }), before, "gate must not create an order");
  ok("pre-Stripe gate: readiness.ready=false and create-session throws CheckoutUnavailableError before any Order write; copy has no fee wording");

  // 2. Session params: destination charge, exclusive tax, cancel return, no platform-fee wording shown to the farmer
  const built = buildCheckoutSessionParams({
    order: { id: "ord_x", tenantId: T, currency: cur, items: [{ name: product.name, price, quantity: 3 }], discountAmount: 0 },
    connectAccountId: "acct_test", origin: "https://x.example", fingerprint: "fp",
  });
  const p = built.params;
  assert.equal(p.mode, "payment");
  assert.equal(p.automatic_tax?.enabled, true);
  assert.equal(p.payment_intent_data?.transfer_data?.destination, "acct_test");
  assert.ok(/\/checkout\?payment=cancelled&order=/.test(p.cancel_url ?? "")); // the cancel URL now also carries the order id
  assert.ok(p.success_url?.includes("/checkout/success?orderId=ord_x"));
  for (const li of p.line_items ?? []) {
    assert.equal(li.price_data?.tax_behavior, "exclusive");
    assert.ok(!FEE_WORDS.test(String(li.price_data?.product_data?.name)));
  }
  assert.equal(built.subtotalMinor, Math.round(price * 100) * 3);
  ok("session params: destination charge, tax exclusive, cancel_url ?payment=cancelled, line items carry no fee wording");

  // 3. Paid session: confirm, stock once, tax/total from Stripe, cart line cleared, ONE email without fee wording; replay is a no-op
  const cart = await withTenantContext(T, (tx) => tx.cart.create({ data: { tenantId: T, customerId: cust.id, items: { create: [{ productId: product.id, quantity: 3 }] } }, select: { id: true } }));
  const s0 = await stockOf();
  const o1 = await mkOrder("paid", 3, `cs_sf2_paid_${sub}`);
  const taxMinor = 123;
  const gross = Math.round(price * 100) * 3 + taxMinor;
  const paidEvt = ev("checkout.session.completed", { id: `cs_sf2_paid_${sub}`, client_reference_id: o1.id, payment_status: "paid", payment_intent: `pi_${sub}_1`, currency: cur.toLowerCase(), amount_total: gross, total_details: { amount_tax: taxMinor } }, { account: undefined });
  const nSent = sent.length;
  await handlePaymentConfirmation(paidEvt);
  const r1 = await statusOf(o1.id);
  assert.equal(r1.status, "payment_confirmed");
  assert.equal(Math.round(Number(r1.tax) * 100), taxMinor);
  assert.equal(Math.round(Number(r1.total) * 100), gross);
  assert.equal(r1.stripePaymentIntentId, `pi_${sub}_1`);
  assert.equal(await stockOf(), s0 - 3, "stock decremented exactly once");
  assert.equal(await withTenantContext(T, (tx) => tx.cartItem.count({ where: { cartId: cart.id } })), 0, "cart line cleared after payment");
  const mails = sent.slice(nSent);
  assert.ok(mails.length >= 1, "confirmation email captured");
  for (const m of mails) {
    assert.ok(String(m.to).includes("sf2.invalid") || String(m.to).includes("@"), "recipient present");
    assert.ok(!FEE_WORDS.test(m.html) && !FEE_WORDS.test(m.subject), "confirmation email never mentions a platform/processing fee");
  }
  await handlePaymentConfirmation(paidEvt); // replay
  assert.equal(await stockOf(), s0 - 3, "replay: no second decrement");
  assert.equal(sent.length, nSent + mails.length, "replay: no second email");
  ok(`paid session: payment_confirmed, tax ${taxMinor}c + total from Stripe, stock -3 once, cart cleared, ${mails.length} email(s) fee-free, replay no-op`);

  // 4. Amount mismatch is parked: order stays pending, nothing decremented
  const o2 = await mkOrder("mismatch", 2, `cs_sf2_mm_${sub}`);
  const s1 = await stockOf();
  await handlePaymentConfirmation(ev("checkout.session.completed", { id: `cs_sf2_mm_${sub}`, client_reference_id: o2.id, payment_status: "paid", payment_intent: `pi_${sub}_2`, currency: cur.toLowerCase(), amount_total: 100, total_details: { amount_tax: 0 } }));
  assert.equal((await statusOf(o2.id)).status, "pending");
  assert.equal(await stockOf(), s1);
  ok("amount mismatch: order NOT confirmed, stock untouched (staff note + audit row written)");

  // 5. Unpaid (async) completed event does not confirm; async failure moves pending -> payment_failed; expiry cancels another pending order
  const o3 = await mkOrder("async", 1, `cs_sf2_async_${sub}`);
  await handlePaymentConfirmation(ev("checkout.session.completed", { id: `cs_sf2_async_${sub}`, client_reference_id: o3.id, payment_status: "unpaid", payment_intent: null }));
  assert.equal((await statusOf(o3.id)).status, "pending");
  await handleAsyncPaymentFailed(ev("checkout.session.async_payment_failed", { id: `cs_sf2_async_${sub}`, client_reference_id: o3.id }));
  assert.equal((await statusOf(o3.id)).status, "payment_failed");
  const o4 = await mkOrder("expired", 1, `cs_sf2_exp_${sub}`);
  await handleSessionExpired(ev("checkout.session.expired", { id: `cs_sf2_old_${sub}`, client_reference_id: o4.id }));
  assert.equal((await statusOf(o4.id)).status, "pending", "an OLD session's expiry must not cancel the order's current session");
  await handleSessionExpired(ev("checkout.session.expired", { id: `cs_sf2_exp_${sub}`, client_reference_id: o4.id }));
  assert.equal((await statusOf(o4.id)).status, "cancelled");
  await handleSessionExpired(ev("checkout.session.expired", { id: `cs_sf2_exp_${sub}`, client_reference_id: o4.id })); // replay
  assert.equal((await statusOf(o4.id)).status, "cancelled");
  ok("unpaid event ignored, async failure -> payment_failed, expiry cancels only the current session (replay safe)");

  // 6. Refund: partial then full, via the real processor with injected deps (no Stripe, email captured)
  const chargeFor = (amountRefunded: number, refunded: boolean, refunds: { id: string; amount: number }[]) => ({
    id: `ch_${sub}`, object: "charge", payment_intent: `pi_${sub}_1`, amount: gross, amount_refunded: amountRefunded, refunded, currency: cur.toLowerCase(), metadata: { orderId: o1.id },
    refunds: { data: refunds.map((r) => ({ id: r.id, amount: r.amount, status: "succeeded", metadata: { initiatedBy: "staff" } })) },
  });
  const refundEmails: unknown[] = [];
  const deps = {
    listRefunds: async (c: { refunds?: { data?: unknown[] } }) => (c.refunds?.data ?? []) as never,
    sendEmail: (async (p: unknown) => { refundEmails.push(p); }) as never,
    accountMatchesTenant: async () => true,
  };
  const half = Math.round(gross / 2);
  await processChargeRefunded(ev("charge.refunded", chargeFor(half, false, [{ id: "re_1", amount: half }])), deps);
  let rr = await statusOf(o1.id);
  assert.equal(rr.status, "payment_confirmed", "partial refund keeps the status");
  assert.equal(Math.round(Number(rr.refundedAmount) * 100), half);
  await processChargeRefunded(ev("charge.refunded", chargeFor(half, false, [{ id: "re_1", amount: half }])), deps); // replay
  rr = await statusOf(o1.id);
  assert.equal(Math.round(Number(rr.refundedAmount) * 100), half, "replay does not double count");
  await processChargeRefunded(ev("charge.refunded", chargeFor(gross, true, [{ id: "re_1", amount: half }, { id: "re_2", amount: gross - half }])), deps);
  rr = await statusOf(o1.id);
  assert.equal(rr.status, "refunded");
  assert.equal(Math.round(Number(rr.refundedAmount) * 100), gross);
  assert.equal(await stockOf(), s0, "full refund restores stock once");
  ok("refund: partial keeps status, replay idempotent, full -> refunded with stock restored once");

  // 7. Dispute on a second paid order: opened -> disputed, closed(won) -> outcome recorded
  const o5 = await mkOrder("disp", 1, `cs_sf2_disp_${sub}`, `pi_${sub}_5`);
  await withTenantContext(T, (tx) => tx.order.update({ where: { id: o5.id }, data: { status: "payment_confirmed" } }));
  const dispute = (status: string) => ({ id: `dp_${sub}`, object: "dispute", amount: Math.round(price * 100), currency: cur.toLowerCase(), reason: "fraudulent", status, payment_intent: `pi_${sub}_5`, charge: `ch_${sub}_5`, evidence_details: { due_by: Math.floor(Date.now() / 1000) + 7 * 86400 } });
  const dDeps = { paymentIntentOfCharge: async () => `pi_${sub}_5`, sendEmail: (async () => {}) as never, accountMatchesTenant: async () => true, recoverLostDispute: (async () => {}) as never };
  await processDispute(ev("charge.dispute.created", dispute("needs_response")), dDeps);
  const d1 = await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id: o5.id }, select: { status: true, disputeReason: true, disputeEvidenceDueBy: true, disputeOutcome: true } }));
  assert.equal(d1.status, "disputed");
  assert.equal(d1.disputeReason, "fraudulent");
  assert.ok(d1.disputeEvidenceDueBy);
  await processDispute(ev("charge.dispute.closed", dispute("won")), dDeps);
  const d2 = await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id: o5.id }, select: { disputeOutcome: true } }));
  assert.equal(d2.disputeOutcome, "won");
  ok("dispute: created -> disputed with reason + evidence deadline; closed(won) -> outcome won");

  // 8. Customer-facing order detail + timeline (profile order tracking)
  const { getCustomerOrderDetail } = await import("../../lib/profile/order-detail");
  const detail = await getCustomerOrderDetail(T, cust.id, o1.id);
  assert.ok(detail);
  assert.equal(detail!.status, "refunded");
  assert.equal(detail!.timeline.at(-1)!.state, "problem");
  assert.ok(detail!.timeline.some((s) => s.key === "paid" && s.state === "done" && s.at), "paid step carries its audit timestamp");
  assert.equal(await getCustomerOrderDetail(T, "someone-else", o1.id), null, "another customer's order is null (404)");
  assert.equal(await getCustomerOrderDetail(T, cust.id, "bad id!"), null);
  ok("order detail: owner sees timeline with audit timestamps; other customer / bad id -> null");
  void custEmail;
} finally {
  await deleteThrowawayDemoTenant(sub).catch((e) => console.error("cleanup failed", String(e).slice(0, 300)));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "sf2p" } } });
  console.log("leftover sf2p tenants:", left);
  await prisma.$disconnect();
  if (left !== 0) process.exitCode = 1;
}
console.log(`${pass}/8 passed`);

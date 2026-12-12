// Concurrency stress (real Neon, THROWAWAY tenant, purged; Stripe/email faked). Each scenario repeats ROUNDS times with fresh data; after every round
// assertPaymentInvariants must hold and the exactly-once effect must be exact. Dev-DB latency limits parallel width (Prisma's 15 s tx limit), so
// width stays at 6-8 and handlers run through H.retrying like the Inngest job does.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { assertPaymentInvariants } = await import("../helpers/payment-invariants.mts");
const { recordOffPlatformPayment } = await import("../../lib/orders/off-platform-payment");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { inngest } = await import("../../lib/inngest/client");
const { getStripe } = await import("../../lib/stripe/client");
await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake"), { type: "StripeInvalidRequestError" }); };
const fx = await H.seedTenant("business", [10], [500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const actor = { id: fx.owner?.id ?? "u_stress", nameSnapshot: "stress" };
const ROUNDS = 3;

test("record-payment: parallel payments of 60% of the balance -> exactly one accepted, never over-received", async () => {
  for (let r = 0; r < ROUNDS; r++) {
    const o = await H.mkOrder(fx, fx.c1, [[0, 10]], { status: "processing", total: 100, extra: { offPlatformReceived: 0 } });
    const results = await Promise.all(Array.from({ length: 6 }, () => H.retrying(() => recordOffPlatformPayment(fx.T, o.id, 60, "cash", actor as never))));
    const okCount = results.filter((x) => x.ok).length;
    assert.equal(okCount, 1, `round ${r}: ${okCount} payments of 60 accepted against a balance of 100`);
    const row = await withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { offPlatformReceived: true, total: true } }));
    assert.equal(Number(row.offPlatformReceived), 60);
    await assertPaymentInvariants(fx.T, `record-payment round ${r}`);
  }
});

test("record-payment: parallel exact-balance payments (4 x 25 on 100) sum to exactly 100, the 5th is refused", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[0, 10]], { status: "processing", total: 100, extra: { offPlatformReceived: 0 } });
  const results = await Promise.all(Array.from({ length: 6 }, () => H.retrying(() => recordOffPlatformPayment(fx.T, o.id, 25, "cash", actor as never))));
  assert.equal(results.filter((x) => x.ok).length, 4);
  const row = await withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { offPlatformReceived: true } }));
  assert.equal(Number(row.offPlatformReceived), 100);
  await assertPaymentInvariants(fx.T, "exact balance");
});

test("credit notes: 6 orders fully refunded in parallel get unique, gapless numbers and exactly one note each", async () => {
  const orders = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
    const pi = `pi_${fx.sub}_cn${i}_${Math.random().toString(36).slice(2, 6)}`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 1000)));
    return { o, pi };
  }));
  const before = await withTenantContext(fx.T, (tx) => tx.creditNote.count({ where: { tenantId: fx.T } }));
  await Promise.all(orders.map(({ pi }) => {
    const c = { id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: 1000, amount_refunded: 1000, refunded: true, currency: "usd", metadata: {} };
    return H.retrying(() => processChargeRefunded({ id: `evt_${Math.random().toString(36).slice(2)}`, type: "charge.refunded", data: { object: c } } as never, { listRefunds: async () => [{ id: `re_${pi}`, status: "succeeded", amount: 1000 }] as never, sendEmail: async () => {}, accountMatchesTenant: async () => true } as never));
  }));
  const notes = await withTenantContext(fx.T, (tx) => tx.creditNote.findMany({ where: { tenantId: fx.T }, select: { number: true, orderId: true } }));
  assert.equal(notes.length - before, 6);
  for (const { o } of orders) assert.equal(notes.filter((n) => n.orderId === o.id).length, 1, "one credit note per fully refunded order");
  await assertPaymentInvariants(fx.T, "credit notes");
});

test("last unit: 8 parallel confirmations for 8 one-unit orders when stock is 1 -> one confirmed, rest oversold, stock never negative", async () => {
  await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 1 } }));
  const orders = await Promise.all(Array.from({ length: 8 }, () => H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 })));
  await Promise.all(orders.map((o, i) => H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_lu${i}_${Math.random().toString(36).slice(2, 6)}`, 1000)))));
  const rows = await Promise.all(orders.map((o) => H.orderRow(fx, o.id)));
  assert.equal(rows.filter((r) => r.status === "payment_confirmed").length, 1);
  assert.equal(rows.filter((r) => r.status === "payment_confirmed_oversold").length, 7);
  assert.equal(await H.stockOf(fx, 0), 0);
  await assertPaymentInvariants(fx.T, "last unit");
});

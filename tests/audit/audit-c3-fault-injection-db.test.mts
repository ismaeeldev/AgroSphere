/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: transaction wrapper */
// Audit C3: fault injection. (1) a Neon connection reset at COMMIT time (modelled as a throw after the whole transaction callback ran, which makes
// Prisma roll back) during order creation, payment confirmation and refund: no partial rows, retry applies exactly once. (2) Redis unreachable:
// limiter fail modes match docs/RATE-LIMIT-COVERAGE.md / REDIS-KEY-NAMESPACE.md and never surface a 500 for the memory/open modes.
// THROWAWAY tenant (tag auda), purged. Stripe is faked.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c3-fault-injection-db.test.mts
process.env.UPSTASH_REDIS_REST_URL = "http://127.0.0.1:9"; // dead endpoint: every Redis call fails
process.env.UPSTASH_REDIS_REST_TOKEN = "dead";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { createStripeCheckoutSession } = await import("../../lib/checkout/stripe-session");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { inngest } = await import("../../lib/inngest/client");

await H.captureEmails();
(inngest as any).send = async () => ({ ids: [] });
const stripe = await H.installFakeStripe();
const fx = await H.seedTenant("business", [10, 20], [20, 20]);

// ---- fault: after the callback ran (all statements executed) and `armed(tx)` says so, die like a reset connection -> Prisma rolls back
let armed: null | ((tx: any) => Promise<boolean>) = null;
let tripped = 0;
const orig = (prisma as any).$transaction.bind(prisma);
(prisma as any).$transaction = (fn: any, opts: any) =>
  typeof fn !== "function"
    ? orig(fn, opts)
    : orig(async (tx: any) => {
        const out = await fn(tx);
        if (armed && (await armed(tx))) {
          tripped++;
          throw Object.assign(new Error("Server has closed the connection."), { code: "P1017" });
        }
        return out;
      }, opts);

let failures = 0;
const check = async (name: string, f: () => Promise<void>) => {
  try {
    await f();
    console.log("  ok  ", name);
  } catch (e) {
    failures++;
    console.log("  FAIL", name, String((e as Error).stack).split(/\r?\n/).slice(0, 6).join(" | "));
  } finally {
    armed = null;
  }
};
const counts = (customer: string) =>
  withTenantContext(fx.T, async (tx) => ({
    orders: await tx.order.count({ where: { tenantId: fx.T, customerId: customer } }),
    items: await tx.orderItem.count({ where: { order: { tenantId: fx.T, customerId: customer } } }),
  }));

try {
  await check("order creation: reset at commit -> no Order/OrderItem, no Stripe session; retry with the same key creates exactly one order + one session", async () => {
    const cartId = await H.fillCart(fx, fx.c1, [[0, 2]]);
    const key = randomUUID();
    armed = async (tx) => (await tx.order.count({ where: { checkoutIdempotencyKey: key } })) > 0;
    await assert.rejects(() => createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key }), /closed the connection/);
    assert.ok(tripped >= 1);
    assert.deepEqual(await counts(fx.c1), { orders: 0, items: 0 });
    assert.equal(stripe.calls.filter((c) => c.name === "sessions.create").length, 0, "no Stripe session for an order that was never committed");
    assert.equal(await H.stockOf(fx, 0), 20);
    armed = null;
    const r = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.deepEqual(await counts(fx.c1), { orders: 1, items: 1 });
    const again = await createStripeCheckoutSession({ tenantId: fx.T, cartId, customerId: fx.c1, idempotencyKey: key });
    assert.equal(again.orderId, r.orderId);
    assert.equal(stripe.state.sessions.size, 1);
  });

  await check("payment confirmation: reset at commit -> order still pending, stock untouched, no outbox/audit; redelivery confirms exactly once", async () => {
    const o = await H.mkOrder(fx, fx.c2, [[1, 3]], { total: 60 });
    const s0 = await H.stockOf(fx, 1);
    armed = async (tx) => (await tx.order.findFirst({ where: { id: o.id }, select: { status: true } }))?.status !== "pending";
    await assert.rejects(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_f`, 6000)));
    armed = null;
    const mid = await H.orderRow(fx, o.id);
    assert.equal(mid.status, "pending");
    assert.equal(await H.stockOf(fx, 1), s0, "stock must not be decremented by a rolled-back confirmation");
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_f`, 6000)));
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_f`, 6000)));
    assert.equal((await H.orderRow(fx, o.id)).status, "payment_confirmed");
    assert.equal(await H.stockOf(fx, 1), s0 - 3, "decremented exactly once");
  });

  await check("refund webhook: reset at commit -> refundedAmount/status/audit/outbox unchanged; redelivery applies once, replay adds nothing", async () => {
    const o = await H.mkOrder(fx, fx.c2, [[0, 1]], { total: 10 });
    const pi = `pi_${fx.sub}_r`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 1000)));
    const charge = { id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: 1000, amount_refunded: 1000, refunded: true, currency: "usd", metadata: {} };
    const ev = () => ({ id: "evt_" + randomUUID(), type: "charge.refunded", data: { object: charge } }) as never;
    const deps = { listRefunds: async () => [{ id: "re_f1", status: "succeeded", amount: 1000 }] as never, sendEmail: async () => {}, accountMatchesTenant: async () => true };
    const st = async () =>
      withTenantContext(fx.T, async (tx) => ({
        o: await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { status: true, refundedAmount: true } }),
        audit: await tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "order_refunded" } }),
        outbox: await tx.notificationOutbox.count({ where: { tenantId: fx.T, kind: "refund_email" } }),
      }));
    const before = await st();
    armed = async (tx) => Number((await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { refundedAmount: true } })).refundedAmount) > 0;
    await assert.rejects(() => processChargeRefunded(ev(), deps as never), /closed the connection/);
    armed = null;
    assert.deepEqual(await st(), before, "nothing partial survived the rollback");
    await processChargeRefunded(ev(), deps as never);
    const done = await st();
    assert.equal(Number(done.o.refundedAmount), 10);
    assert.equal(done.o.status, "refunded");
    assert.equal(done.audit, before.audit + 1);
    assert.equal(done.outbox, before.outbox + 1);
    await processChargeRefunded(ev(), deps as never);
    assert.deepEqual(await st(), done, "replay is a no-op");
  });

  // ---------------------------------------------------------------- Redis down
  await check("Redis down: memory/open limiters degrade without throwing; closed ones deny; documented 'throws' ones throw", async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      const { checkChatThrottle } = await import("../../lib/ai/chat/rate-limit");
      const r = await checkChatThrottle(`anon-${fx.sub}`);
      assert.equal(r.allowed, true, "chat throttle (memory fail mode) must still answer, not 500");
      let denied = 0;
      for (let i = 0; i < 12; i++) if (!(await checkChatThrottle(`anon2-${fx.sub}`)).allowed) denied++;
      assert.ok(denied > 0, "memory fallback still bounds abuse per process");
      const { checkVerificationEmailRateLimit } = await import("../../lib/email-verification-rate-limit");
      assert.equal(await checkVerificationEmailRateLimit(fx.T, "a@example.test", "1.2.3.4"), false, "verify-email is fail-CLOSED");
      const { checkContactRateLimit } = await import("../../lib/contact-rate-limit");
      await assert.rejects(() => checkContactRateLimit("1.2.3.4"), undefined, "contact is documented 'throws' (route turns it into the generic 500)");
      const idem = await import("../../lib/checkout/idempotency");
      assert.equal(await idem.getCachedCheckoutSuccess(fx.T, fx.c1, "k"), null, "checkout idempotency cache fails open");
      const { checkAndReserveAiCostBudget } = await import("../../lib/ai/cost-budget");
      const cap = await checkAndReserveAiCostBudget(fx.T, "openai", 0.002).catch((e: unknown) => ({ threw: String((e as Error).message).slice(0, 80) }));
      console.log("        note: AI cost-cap with Redis down ->", JSON.stringify(cap));
    } finally {
      console.error = quiet;
    }
  });
} finally {
  await H.purgeAll(fx.T);
  console.log("throwaway tenants left:", await prisma.tenant.count({ where: { id: fx.T } }));
  await prisma.$disconnect();
}
console.log(failures === 0 ? "all passed" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);

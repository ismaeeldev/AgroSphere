// F-415: "Cancel and refund" for an ordinary paid order. Real Neon (ONE throwaway tenant, purged), Stripe faked. Money path: never a double refund.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { getStripe } = await import("../../lib/stripe/client");
const { inngest } = await import("../../lib/inngest/client");
const { cancelAndRefundPaidOrder } = await import("../../lib/orders/cancel-and-refund");
await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: ["x"] });
const fx = await H.seedTenant("business", [10], [100]);
const stripe = getStripe() as unknown as { paymentIntents: { retrieve: unknown }; refunds: { create: unknown } };
const st = { charge: 0, refunded: 0, fail: false, byKey: new Map<string, unknown>(), created: [] as { amount: number; key?: string }[] };
stripe.paymentIntents.retrieve = async (id: string) => ({ id, latest_charge: { id: "ch_x", amount: st.charge, amount_refunded: st.refunded } });
stripe.refunds.create = async (p: { amount: number }, o: { idempotencyKey?: string }) => {
  if (st.fail) throw Object.assign(new Error("card closed"), { type: "StripeInvalidRequestError", code: "charge_disputed", statusCode: 400 });
  if (o?.idempotencyKey && st.byKey.has(o.idempotencyKey)) return st.byKey.get(o.idempotencyKey);
  st.created.push({ amount: p.amount, key: o?.idempotencyKey });
  st.refunded += p.amount;
  const r = { id: `re_${st.created.length}`, status: "succeeded" };
  if (o?.idempotencyKey) st.byKey.set(o.idempotencyKey, r);
  return r;
};
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const actor = { actorUserId: fx.owner, actorName: "Owner" };
const paid = async (status: string, qty: number, total: number, pi: string | null) => {
  const o = await H.mkOrder(fx, fx.c1, [[0, qty]], { status, total, ...(pi ? { pi } : {}), extra: { stockDecrementedAt: new Date() } });
  await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: { decrement: qty } } }));
  return o;
};
describe("F-415 cancel and refund", () => {
  it("paid order: refunded in full once even with parallel same-token clicks; order refunded; stock restored once", async () => {
    st.charge = 2000; st.refunded = 0; st.created.length = 0;
    const o = await paid("payment_confirmed", 2, 20, `pi_${fx.sub}_a`);
    const s0 = await H.stockOf(fx, 0);
    const rs = await Promise.all(Array.from({ length: 3 }, () => H.retrying(() => cancelAndRefundPaidOrder({ tenantId: fx.T, orderId: o.id, token: "tok_same_click_1", ...actor }))));
    assert.ok(rs.some((r) => r.success), JSON.stringify(rs));
    assert.equal(st.created.length, 1, "exactly one Stripe refund");
    assert.equal(st.created[0].amount, 2000);
    assert.equal((await H.orderRow(fx, o.id)).status, "refunded");
    assert.equal(await H.stockOf(fx, 0), s0 + 2, "stock back exactly once");
    const again = await cancelAndRefundPaidOrder({ tenantId: fx.T, orderId: o.id, token: "tok_new_click_2", ...actor });
    assert.equal(again.success, false);
    assert.equal(st.created.length, 1, "a later click never refunds again");
  });
  it("Stripe refuses: order and stock unchanged, error returned", async () => {
    st.charge = 1000; st.refunded = 0; st.fail = true;
    const o = await paid("processing", 1, 10, `pi_${fx.sub}_b`);
    const s0 = await H.stockOf(fx, 0);
    const r = await cancelAndRefundPaidOrder({ tenantId: fx.T, orderId: o.id, token: "tok_fail_0001", ...actor });
    st.fail = false;
    assert.equal(r.success, false);
    assert.equal((await H.orderRow(fx, o.id)).status, "processing");
    assert.equal(await H.stockOf(fx, 0), s0);
  });
  it("shipped or off-platform orders are refused without calling Stripe", async () => {
    const n = st.created.length;
    const shipped = await paid("shipped", 1, 10, `pi_${fx.sub}_c`);
    const r1 = await cancelAndRefundPaidOrder({ tenantId: fx.T, orderId: shipped.id, token: "tok_ship_0001", ...actor });
    assert.equal(r1.success === false && r1.error, "not_cancellable");
    const off = await paid("payment_confirmed", 1, 10, null);
    const r2 = await cancelAndRefundPaidOrder({ tenantId: fx.T, orderId: off.id, token: "tok_off_00001", ...actor });
    assert.equal(r2.success === false && r2.error, "no_payment_intent");
    assert.equal(st.created.length, n);
  });
});

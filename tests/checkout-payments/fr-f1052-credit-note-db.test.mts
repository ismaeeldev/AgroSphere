// F-1052 regression (real Neon, THROWAWAY tenant, purged; Stripe/email faked): every confirmed refund increase issues exactly ONE numbered
// credit note; a replayed or stale webhook never issues another; numbers are gap-free per tenant; the amount is the increase, not the total.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f1052-credit-note-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { processChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { loadCreditNotePdf } = await import("../../lib/orders/credit-note-document");
const { inngest } = await import("../../lib/inngest/client");
await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });

const fx = await H.seedTenant("business", [10, 20], [50, 50]);
const okAccount = async () => true;
const refundDeps = (refunds: { id: string; status: string; amount: number }[]) => ({ listRefunds: async () => refunds as never, sendEmail: async () => {}, accountMatchesTenant: okAccount });
const chargeOf = (pi: string, over: Record<string, unknown> = {}) => ({ id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: 2000, amount_refunded: 0, refunded: false, currency: "usd", metadata: {}, ...over });
const refundEvent = (charge: unknown) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type: "charge.refunded", data: { object: charge } }) as never;
const notesOf = (orderId: string) => withTenantContext(fx.T, (tx) => tx.creditNote.findMany({ where: { orderId }, orderBy: { number: "asc" } }));
const paid = (pi: string) => H.mkOrder(fx, fx.c1, [[0, 2]], { status: "payment_confirmed", total: 20, pi, extra: { stockDecrementedAt: new Date() } });

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("F-1052 credit notes", () => {
  it("a partial refund issues note #1 for the INCREASE; a replay of the same event issues nothing", async () => {
    const pi = `pi_${fx.sub}_a`;
    const o = await paid(pi);
    const ev = chargeOf(pi, { amount_refunded: 500 });
    await processChargeRefunded(refundEvent(ev), refundDeps([{ id: "re_a1", status: "succeeded", amount: 500 }]) as never);
    await processChargeRefunded(refundEvent(ev), refundDeps([{ id: "re_a1", status: "succeeded", amount: 500 }]) as never);
    const n = await notesOf(o.id);
    assert.equal(n.length, 1, "replay must not create a second note");
    assert.equal(Number(n[0].amount), 5);
    assert.equal(Number(n[0].cumulativeRefunded), 5);
    assert.equal(n[0].currency.toLowerCase(), "usd");
  });

  it("a second partial refund issues the next number for the delta; a stale smaller event issues none; a full refund issues the remainder", async () => {
    const pi = `pi_${fx.sub}_b`;
    const o = await paid(pi);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 500 })), refundDeps([{ id: "re_b1", status: "succeeded", amount: 500 }]) as never);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 1500 })), refundDeps([{ id: "re_b2", status: "succeeded", amount: 1500 }]) as never);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 500 })), refundDeps([{ id: "re_b1", status: "succeeded", amount: 500 }]) as never); // stale, late
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 2000, refunded: true })), refundDeps([{ id: "re_b3", status: "succeeded", amount: 2000 }]) as never);
    const n = await notesOf(o.id);
    assert.deepEqual(n.map((x) => Number(x.amount)), [5, 10, 5], "5 + 10 + 5 = 20, the order total");
    assert.deepEqual(n.map((x) => Number(x.cumulativeRefunded)), [5, 15, 20]);
    assert.equal(n.reduce((s, x) => s + Number(x.amount), 0), 20, "credit notes add up to the refund");
  });

  it("numbers are per-tenant, increasing and gap-free across orders", async () => {
    const all = await withTenantContext(fx.T, (tx) => tx.creditNote.findMany({ where: { tenantId: fx.T }, orderBy: { number: "asc" }, select: { number: true } }));
    const nums = all.map((x) => x.number);
    assert.ok(nums.length >= 4, `expected at least 4 notes, got ${nums.length}`);
    assert.deepEqual(nums, nums.map((_, i) => i + 1), "numbers must be 1..N with no gaps");
    const counter = await withTenantContext(fx.T, (tx) => tx.tenantInvoiceCounter.findUniqueOrThrow({ where: { tenantId: fx.T }, select: { lastCreditNoteNumber: true } }));
    assert.equal(counter.lastCreditNoteNumber, nums.length, "the counter equals the last issued number");
  });

  it("an event that does not increase the refund total issues nothing", async () => {
    const pi = `pi_${fx.sub}_c`;
    const o = await paid(pi);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 0 })), refundDeps([]) as never);
    assert.equal((await notesOf(o.id)).length, 0);
  });

  it("the database refuses a zero or negative credit note and a duplicate (order, cumulative) pair", async () => {
    const pi = `pi_${fx.sub}_d`;
    const o = await paid(pi);
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.$executeRaw`INSERT INTO "CreditNote" (id,"tenantId","orderId",number,amount,"cumulativeRefunded",currency) VALUES (${'x1-' + fx.sub}, ${fx.T}, ${o.id}, 9001, 0, 1, 'usd')`));
    await withTenantContext(fx.T, (tx) => tx.$executeRaw`INSERT INTO "CreditNote" (id,"tenantId","orderId",number,amount,"cumulativeRefunded",currency) VALUES (${'x2-' + fx.sub}, ${fx.T}, ${o.id}, 9002, 1, 1, 'usd')`);
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.$executeRaw`INSERT INTO "CreditNote" (id,"tenantId","orderId",number,amount,"cumulativeRefunded",currency) VALUES (${'x3-' + fx.sub}, ${fx.T}, ${o.id}, 9003, 1, 1, 'usd')`));
  });

  it("the PDF loader returns the note to its own customer and staff, and nothing to another customer, tenant or number", async () => {
    const pi = `pi_${fx.sub}_e`;
    const o = await paid(pi);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 500 })), refundDeps([{ id: "re_e1", status: "succeeded", amount: 500 }]) as never);
    const [n] = await notesOf(o.id);
    const own = await loadCreditNotePdf({ tenantId: fx.T, orderId: o.id, number: n.number, customerId: fx.c1 });
    assert.ok(own && own.subarray(0, 5).toString() === "%PDF-");
    assert.ok(await loadCreditNotePdf({ tenantId: fx.T, orderId: o.id, number: n.number }), "staff (no customer scope)");
    assert.equal(await loadCreditNotePdf({ tenantId: fx.T, orderId: o.id, number: n.number, customerId: "someone-else" }), null);
    assert.equal(await loadCreditNotePdf({ tenantId: fx.T, orderId: o.id, number: 99999 }), null);
    assert.equal(await loadCreditNotePdf({ tenantId: "other-tenant", orderId: o.id, number: n.number }), null);
  });
});

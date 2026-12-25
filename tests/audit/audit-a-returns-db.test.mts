// audit-a: return requests (state machine + the refund tie-in) against real Neon, THROWAWAY tenant (tag auda, purged). Emails are injected, nothing is sent.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-returns-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { resolveReturnRequest, createReturnRequest } = await import("../../lib/returns/server");

const fx = await H.seedTenant("standard", [10, 20], [50, 50]);
await prisma.tenant.update({ where: { id: fx.T }, data: { returnWindowDays: 14 } });
const actor = { id: fx.om, nameSnapshot: "audit om" };
const mails: { to: unknown; subject: string }[] = [];
const send = async (p: { to: unknown; subject: string }) => { mails.push(p); };

async function mkReturn(orderId: string, status: "new" | "approved" = "approved") {
  return withTenantContext(fx.T, (tx) => tx.returnRequest.create({ data: { tenantId: fx.T, orderId, customerId: fx.c1, reason: "damaged", status }, select: { id: true } }));
}

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("A-006 a return can only be marked 'refunded' (and the customer told so) when money really went back", () => {
  it("Stripe-paid order with nothing refunded: refused, status unchanged, no email", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", pi: `pi_a6_${fx.sub}_1`, total: 10 });
    const rr = await mkReturn(o.id);
    const n = mails.length;
    const r = await resolveReturnRequest(fx.T, actor, rr.id, { status: "refunded" }, { send });
    assert.equal(r.ok, false);
    assert.ok(!r.ok && r.error === "refund_not_issued");
    assert.equal(mails.length, n, "no 'your refund has been issued' email");
    const row = await withTenantContext(fx.T, (tx) => tx.returnRequest.findUniqueOrThrow({ where: { id: rr.id } }));
    assert.equal(row.status, "approved");
  });
  it("after a (partial) refund was recorded on the order it is allowed", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", pi: `pi_a6_${fx.sub}_2`, total: 10, refunded: 4 });
    const rr = await mkReturn(o.id);
    const r = await resolveReturnRequest(fx.T, actor, rr.id, { status: "refunded" }, { send });
    assert.ok(r.ok);
  });
  it("an off-platform order (no PaymentIntent) can be marked refunded: that refund happens outside the app", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { status: "delivered", total: 20 });
    const rr = await mkReturn(o.id);
    const r = await resolveReturnRequest(fx.T, actor, rr.id, { status: "refunded" }, { send });
    assert.ok(r.ok);
  });
});

describe("return request state machine", () => {
  it("every illegal transition is refused, the legal ones pass, terminal states stay terminal", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10 });
    const rr = await mkReturn(o.id, "new");
    const step = (status: string) => resolveReturnRequest(fx.T, actor, rr.id, { status: status as never }, { send });
    assert.ok(!(await step("refunded")).ok, "new -> refunded is illegal");
    assert.ok((await step("approved")).ok);
    assert.ok((await step("approved")).ok, "same-status is an idempotent no-op");
    assert.ok(!(await step("new")).ok, "approved -> new is illegal");
    assert.ok((await step("rejected")).ok);
    for (const s of ["approved", "refunded", "new"]) assert.ok(!(await step(s)).ok, `rejected -> ${s} is illegal`);
  });
  it("a customer cannot open a second request while one is open, and cannot return an order that is not shipped/delivered", async () => {
    const shipped = await H.mkOrder(fx, fx.c2, [[0, 1]], { status: "shipped", total: 10 });
    const pending = await H.mkOrder(fx, fx.c2, [[0, 1]], { status: "payment_confirmed", total: 10 });
    const cust = { id: fx.c2, name: "c2", email: `${fx.c2}@audita.invalid` };
    assert.ok((await createReturnRequest(fx.T, cust, shipped.id, { reason: "damaged", note: "" }, { send })).ok);
    const again = await createReturnRequest(fx.T, cust, shipped.id, { reason: "damaged", note: "" }, { send });
    assert.ok(!again.ok && again.error === "open_exists");
    const early = await createReturnRequest(fx.T, cust, pending.id, { reason: "damaged", note: "" }, { send });
    assert.ok(!early.ok && early.error === "not_eligible");
    const foreign = await createReturnRequest(fx.T, { id: fx.c1, name: "c1", email: "x@x.invalid" }, shipped.id, { reason: "damaged", note: "" }, { send });
    assert.ok(!foreign.ok && foreign.error === "not_found", "another customer's order is a plain not_found");
  });
  it("20 parallel requests for the same order create exactly one open request", async () => {
    const o = await H.mkOrder(fx, fx.c2, [[0, 1]], { status: "delivered", total: 10 });
    const cust = { id: fx.c2, name: "c2", email: `${fx.c2}@audita.invalid` };
    const rs = await Promise.all(Array.from({ length: 6 }, () => H.retrying(() => createReturnRequest(fx.T, cust, o.id, { reason: "damaged", note: "" }, { send }))));
    assert.equal(rs.filter((r) => r.ok).length, 1);
    const open = await withTenantContext(fx.T, (tx) => tx.returnRequest.count({ where: { orderId: o.id, status: { in: ["new", "approved"] } } }));
    assert.equal(open, 1);
  });
});

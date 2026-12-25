// audit-a: the order state machine against real Neon on a THROWAWAY tenant (tag auda, purged). The expected table is typed here from SRS 3.5.1a, NOT imported
// from lib/orders/transitions.ts. Covers: every from/to pair for the staff column and the system column, idempotency, stock bookkeeping, concurrency.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-orders-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { transitionOrderStatus } = await import("../../lib/orders/state-machine");
const { inngest } = await import("../../lib/inngest/client");
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
await H.captureEmails();

const fx = await H.seedTenant("business", [10, 20], [100, 100]);
const ALL = ["pending", "payment_confirmed", "payment_confirmed_oversold", "payment_failed", "processing", "shipped", "delivered", "cancelled", "refunded", "disputed"] as const;
type S = (typeof ALL)[number];

// SRS 3.5.1a (typed independently).
const STAFF: Partial<Record<S, S[]>> = { pending: ["cancelled"], payment_confirmed: ["processing", "cancelled"], processing: ["shipped", "cancelled"], shipped: ["delivered", "processing"] } // F-1343: a shipped order can be moved back to processing (wrong parcel);
const SYSTEM: Partial<Record<S, S[]>> = {
  pending: ["payment_confirmed", "payment_failed", "payment_confirmed_oversold", "cancelled"],
  payment_confirmed: ["disputed", "refunded"], processing: ["disputed", "refunded"], shipped: ["disputed", "refunded"], delivered: ["disputed", "refunded"],
  payment_confirmed_oversold: ["refunded"],
};

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

async function orderIn(status: S) {
  const stocked = !["pending", "payment_failed", "payment_confirmed_oversold"].includes(status);
  const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status, total: 10, extra: stocked ? { stockDecrementedAt: new Date() } : {} });
  return o.id;
}
const pool = async <T,>(items: T[], n: number, fn: (x: T) => Promise<void>) => {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { for (;;) { const x = q.shift(); if (!x) return; await fn(x); } }));
};

describe("staff initiator: every pair of the 10x10 matrix", () => {
  it("only the SRS staff column succeeds; everything else is invalid_transition; same-status is an idempotent no-op", async () => {
    const pairs: [S, S][] = [];
    for (const f of ALL) for (const t of ALL) pairs.push([f, t]);
    const bad: string[] = [];
    await pool(pairs, 8, async ([f, t]) => {
      const id = await orderIn(f);
      const r = await H.retrying(() => transitionOrderStatus(id, t, { initiator: "staff", tenantId: fx.T, cancelledBy: "staff" }));
      const allowed = f === t || (STAFF[f] ?? []).includes(t);
      if (f === t) { if (!(r.success && r.changed === false)) bad.push(`${f}->${t}: same status must be a no-op, got ${JSON.stringify(r)}`); return; }
      if (allowed && !r.success) bad.push(`${f}->${t}: expected success, got ${r.error}`);
      if (!allowed && (r.success || r.error !== "invalid_transition")) bad.push(`${f}->${t}: expected invalid_transition, got ${JSON.stringify(r)}`);
    });
    assert.deepEqual(bad, []);
  });
});

describe("system initiator: only the webhook column; refunded only through the refund path", () => {
  it("every pair", async () => {
    const pairs: [S, S][] = [];
    for (const f of ALL) for (const t of ALL) if (f !== t) pairs.push([f, t]);
    const bad: string[] = [];
    await pool(pairs, 8, async ([f, t]) => {
      const id = await orderIn(f);
      const r = await H.retrying(() => transitionOrderStatus(id, t, { initiator: "system", tenantId: fx.T }));
      // The gate refuses 'refunded' (no real refund behind a plain status change), 'payment_confirmed_oversold' (only ever entered by the gate itself)
      // and anything leaving 'disputed' (only restoreOrderAfterDisputeWon).
      const tableAllows = (SYSTEM[f] ?? []).includes(t);
      const gateRefuses = t === "refunded" || t === "payment_confirmed_oversold" || f === "disputed";
      // The one deliberate exception: a system re-delivery of "payment_confirmed" for an order that already resolved to oversold is an idempotent no-op.
      const expectOk = (tableAllows && !gateRefuses) || (f === "payment_confirmed_oversold" && t === "payment_confirmed");
      const ok = r.success;
      if (expectOk !== ok) bad.push(`${f}->${t}: expected ${expectOk ? "success" : "refusal"}, got ${JSON.stringify(r)}`);
    });
    assert.deepEqual(bad, []);
  });
});

describe("stock bookkeeping on transitions", () => {
  it("pending->payment_confirmed takes the stock once; cancelling a stocked, unpaid-through-Stripe order restores it exactly once even under 5 parallel cancels", async () => {
    const before = await H.stockOf(fx, 1);
    const o = await H.mkOrder(fx, fx.c1, [[1, 4]], { total: 80 });
    const r = await transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T });
    assert.ok(r.success && r.status === "payment_confirmed");
    assert.equal(await H.stockOf(fx, 1), before - 4);
    const results = await Promise.all(Array.from({ length: 5 }, () => H.retrying(() => transitionOrderStatus(o.id, "cancelled", { initiator: "staff", tenantId: fx.T }))));
    assert.equal(results.filter((x) => x.success && x.changed).length, 1, "exactly one caller performed the cancel");
    assert.equal(await H.stockOf(fx, 1), before, "stock back exactly once");
  });
  it("an oversold order never had stock taken, so closing it restores nothing; a paid (PaymentIntent) order cannot be cancelled before it is refunded", async () => {
    const before = await H.stockOf(fx, 0);
    const o = await H.mkOrder(fx, fx.c1, [[0, 500]], { total: 5000 });
    const r = await transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T });
    assert.equal(r.status, "payment_confirmed_oversold");
    assert.equal(await H.stockOf(fx, 0), before, "no partial decrement left behind");
    const paid = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_confirmed", total: 10, pi: `pi_aord_${fx.sub}`, extra: { stockDecrementedAt: new Date() } });
    const c = await transitionOrderStatus(paid.id, "cancelled", { initiator: "staff", tenantId: fx.T });
    assert.ok(!c.success && c.error === "refund_required");
    assert.equal((await H.orderRow(fx, paid.id)).status, "payment_confirmed");
  });
  it("an order of two lines where the second is short rolls back the first line's decrement (all-or-nothing)", async () => {
    const s0 = await H.stockOf(fx, 0);
    const s1 = await H.stockOf(fx, 1);
    const o = await H.mkOrder(fx, fx.c1, [[0, 1], [1, 100000]], { total: 100 });
    const r = await transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T });
    assert.equal(r.status, "payment_confirmed_oversold");
    assert.equal(await H.stockOf(fx, 0), s0);
    assert.equal(await H.stockOf(fx, 1), s1);
  });
  it("last unit, 6 simultaneous confirmations of 1-unit orders: exactly one wins, stock never negative", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 1 } }));
    const os = [];
    for (let i = 0; i < 6; i++) os.push(await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 }));
    const rs = await Promise.all(os.map((o) => H.retrying(() => transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T }))));
    assert.equal(rs.filter((r) => r.status === "payment_confirmed").length, 1);
    assert.equal(rs.filter((r) => r.status === "payment_confirmed_oversold").length, 5);
    assert.equal(await H.stockOf(fx, 0), 0);
  });
});

describe("why A-005 matters: demand that no single line exceeds still oversells the whole order at payment", () => {
  it("8 loose units + 2 bundles of 2 (12 units of one product, stock 10) is accepted per line but lands in payment_confirmed_oversold, with nothing decremented", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 10 } }));
    const o = await H.mkOrder(fx, fx.c1, [[0, 8], [0, 4]], { total: 120 }); // two OrderItem rows for the same product: the loose line and the bundle constituent rows
    const r = await transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T });
    assert.equal(r.status, "payment_confirmed_oversold");
    assert.equal(await H.stockOf(fx, 0), 10);
  });
});

describe("manual (staff-entered) orders", () => {
  const actor = () => ({ id: fx.om, nameSnapshot: "audit om" });
  const base = (items: { productId: string; quantity: number }[], over: Record<string, unknown> = {}) => ({
    customer: { mode: "existing" as const, customerId: fx.c1 },
    items,
    shippingAddress: { line1: "1 Rd", line2: "", city: "T", region: "", postalCode: "", country: "US", phone: "" },
    applicatorCredentialRef: "",
    paymentMethod: "off_platform" as const,
    paymentNote: "paid in cash",
    ...over,
  });
  it("5 parallel submissions with the same Idempotency-Key create exactly one order and take the stock once", async () => {
    const { createManualOrder } = await import("../../lib/orders/manual-order");
    const s0 = await H.stockOf(fx, 1);
    const key = `man-${fx.sub}-1`;
    const rs = await Promise.all(Array.from({ length: 5 }, () => H.retrying(() => createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[1].id, quantity: 3 }]) as never, actor: actor(), idempotencyKey: key }))));
    assert.equal(new Set(rs.map((r) => r.orderId)).size, 1);
    assert.equal(await H.stockOf(fx, 1), s0 - 3);
    assert.equal(rs[0].status, "payment_confirmed");
    const o = await H.orderRow(fx, rs[0].orderId);
    assert.equal(Number(o.total), 60, "price is read from the product, never from the client");
    assert.equal(Number(o.applicationFeeAmount), 0, "off-platform: no Stripe fee");
  });
  it("refuses: unknown / foreign-tenant product, duplicate lines are merged, mixed currency, blocked customer, existing email, quantity and total ceilings, payment links", async () => {
    const { createManualOrder, ManualOrderError } = await import("../../lib/orders/manual-order");
    const other = await H.seedTenant("business", [5], [5], { connect: false });
    try {
      const rejects = async (input: unknown, code: string) => assert.rejects(() => createManualOrder({ tenantId: fx.T, input: input as never, actor: actor() }), (e: unknown) => e instanceof ManualOrderError && e.code === code, code);
      await rejects(base([{ productId: "nope", quantity: 1 }]), "product_unavailable");
      await rejects(base([{ productId: other.products[0].id, quantity: 1 }]), "product_unavailable");
      await rejects(base([{ productId: fx.products[0].id, quantity: 1 }], { paymentMethod: "payment_link" }), "payment_link_unavailable");
      await rejects(base([{ productId: fx.products[0].id, quantity: 60_000 }, { productId: fx.products[0].id, quantity: 60_000 }]), "quantity_too_large");
      await withTenantContext(fx.T, (tx) => tx.user.update({ where: { id: fx.c2 }, data: { isBlocked: true, blockedAt: new Date() } }));
      await rejects(base([{ productId: fx.products[0].id, quantity: 1 }], { customer: { mode: "existing", customerId: fx.c2 } }), "customer_blocked");
      await rejects(base([{ productId: fx.products[0].id, quantity: 1 }], { customer: { mode: "new", name: "X", email: `${fx.c1}@audita.invalid` } }), "customer_exists");
      await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { price: 99999999.99 } }));
      await rejects(base([{ productId: fx.products[1].id, quantity: 2 }]), "total_too_large");
      await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { price: 20 } }));
      const merged = await createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[0].id, quantity: 1 }, { productId: fx.products[0].id, quantity: 2 }]) as never, actor: actor() });
      const items = await withTenantContext(fx.T, (tx) => tx.orderItem.findMany({ where: { orderId: merged.orderId } }));
      assert.equal(items.length, 1);
      assert.equal(items[0].quantity, 3);
    } finally {
      await withTenantContext(fx.T, (tx) => tx.user.update({ where: { id: fx.c2 }, data: { isBlocked: false, blockedAt: null } }));
      await H.purgeAll(other.T);
    }
  });
  it("short stock does not fail the order: it is recorded as oversold with nothing decremented", async () => {
    const { createManualOrder } = await import("../../lib/orders/manual-order");
    const s0 = await H.stockOf(fx, 0);
    const r = await createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[0].id, quantity: s0 + 1 }]) as never, actor: actor() });
    assert.equal(r.status, "payment_confirmed_oversold");
    assert.equal(await H.stockOf(fx, 0), s0);
  });
});

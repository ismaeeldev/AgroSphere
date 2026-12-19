// F-414 regression (real Neon, THROWAWAY tenant, purged): staff return sealed units of a shipped/delivered order to stock.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f414-restock-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { restockReturnedItems } = await import("../../lib/orders/restock-returned");
await H.captureEmails();

const fx = await H.seedTenant("business", [10, 20], [100, 100]);
const actor = { id: "u-restock", name: "Restock Tester" };

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

async function deliveredOrder(qty: number, extra: Record<string, unknown> = {}) {
  const o = await H.mkOrder(fx, fx.c1, [[0, qty]], { status: "delivered", total: 10 * qty, pi: `pi_${fx.sub}_${Math.random().toString(36).slice(2, 8)}`, extra: { stockDecrementedAt: new Date(), ...extra } });
  // the delivered units left the shelf when the order was paid
  await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: { decrement: qty } } }));
  const item = await withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId: o.id }, select: { id: true } }));
  return { id: o.id, itemId: item.id };
}
const restocked = (orderId: string) => withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId }, select: { restockedQuantity: true } })).then((r) => r.restockedQuantity);

describe("F-414 manual restock of returned goods", () => {
  it("returns the chosen sealed units, counts them, and audits it", async () => {
    const o = await deliveredOrder(3);
    const s0 = await H.stockOf(fx, 0);
    const r = await restockReturnedItems(fx.T, o.id, [{ orderItemId: o.itemId, quantity: 2 }], actor);
    assert.deepEqual(r, { ok: true, units: 2 });
    assert.equal(await H.stockOf(fx, 0), s0 + 2);
    assert.equal(await restocked(o.id), 2);
    const audit = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "order_items_restocked" } }));
    assert.equal(audit, 1);
  });

  it("never lets more units come back than were ordered (over-restock refused, remaining unit still allowed)", async () => {
    const o = await deliveredOrder(3);
    assert.equal((await restockReturnedItems(fx.T, o.id, [{ orderItemId: o.itemId, quantity: 2 }], actor)).ok, true);
    const over = await restockReturnedItems(fx.T, o.id, [{ orderItemId: o.itemId, quantity: 2 }], actor);
    assert.equal(over.ok, false);
    assert.equal(await restocked(o.id), 2, "a refused request changes nothing");
    assert.equal((await restockReturnedItems(fx.T, o.id, [{ orderItemId: o.itemId, quantity: 1 }], actor)).ok, true);
    assert.equal(await restocked(o.id), 3);
  });

  it("5 parallel requests for the same 3 units: exactly one wins, stock rises by 3 only", async () => {
    const o = await deliveredOrder(3);
    const s0 = await H.stockOf(fx, 0);
    const rs = await Promise.all(Array.from({ length: 5 }, () => H.retrying(() => restockReturnedItems(fx.T, o.id, [{ orderItemId: o.itemId, quantity: 3 }], actor))));
    assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs));
    assert.equal(await H.stockOf(fx, 0), s0 + 3);
    assert.equal(await restocked(o.id), 3);
  });

  it("refuses bad input: zero, negative, fractional, duplicates, unknown line, empty", async () => {
    const o = await deliveredOrder(2);
    for (const items of [[{ orderItemId: o.itemId, quantity: 0 }], [{ orderItemId: o.itemId, quantity: -1 }], [{ orderItemId: o.itemId, quantity: 1.5 }], [{ orderItemId: o.itemId, quantity: 1 }, { orderItemId: o.itemId, quantity: 1 }], [{ orderItemId: "nope", quantity: 1 }], []]) {
      assert.equal((await restockReturnedItems(fx.T, o.id, items, actor)).ok, false, JSON.stringify(items));
    }
    assert.equal(await restocked(o.id), 0);
  });

  it("refuses an order whose stock was already restored automatically, an unshipped order, and an unknown order", async () => {
    const auto = await deliveredOrder(2, { stockRestoredAt: new Date() });
    const a = await restockReturnedItems(fx.T, auto.id, [{ orderItemId: auto.itemId, quantity: 1 }], actor);
    assert.equal(a.ok === false && a.code, "not_restockable");
    const pending = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_confirmed", total: 10, pi: `pi_${fx.sub}_pend`, extra: { stockDecrementedAt: new Date() } });
    const pitem = await withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId: pending.id }, select: { id: true } }));
    const p = await restockReturnedItems(fx.T, pending.id, [{ orderItemId: pitem.id, quantity: 1 }], actor);
    assert.equal(p.ok === false && p.code, "not_restockable");
    const missing = await restockReturnedItems(fx.T, "no-such-order", [{ orderItemId: "x", quantity: 1 }], actor);
    assert.equal(missing.ok === false && missing.code, "not_found");
  });
});

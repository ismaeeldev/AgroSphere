// F-3614 (real Neon, THROWAWAY tenant, purged): a payout whose transactions span two pages links the orders from BOTH pages (Stripe is a fake).
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { getPayouts } = await import("../../lib/finance/queries");

const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

test("orders on the second page of a payout's transactions are linked too", async () => {
  const run = Date.now().toString(36);
  await prisma.tenant.update({ where: { id: fx.T }, data: { stripeConnectAccountId: `acct_f3614_${run}` } });
  const a = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", pi: `pi_f3614a_${run}`, total: 10 });
  const b = await H.mkOrder(fx, fx.c1, [[1, 1]], { status: "delivered", pi: `pi_f3614b_${run}`, total: 20 });
  const charge = (id: string, pi: string) => ({ id, type: "charge", source: { payment_intent: pi } });
  const page1 = Array.from({ length: 100 }, (_, i) => charge(`bt_${i}`, i === 0 ? `pi_f3614a_${run}` : `pi_other_${i}`));
  const page2 = [charge("bt_100", `pi_f3614b_${run}`)];
  const stripe = {
    payouts: { list: async () => ({ data: [{ id: "po_f3614", arrival_date: 1_800_000_000, amount: 3000, currency: "usd", status: "paid" }] }) },
    // the first page ends at bt_99; the cursor for the next page is that id
    balanceTransactions: {
      list: async (p: { starting_after?: string }) => (p.starting_after === "bt_99" ? { data: page2, has_more: false } : { data: page1, has_more: true }),
    },
  };
  const rows = await getPayouts(fx.T, stripe as never);
  assert.equal(rows.length, 1);
  const ids = rows[0].linkedOrderIds;
  assert.ok(ids.includes(a.id), "order from page 1");
  assert.ok(ids.includes(b.id), "order from page 2");
});

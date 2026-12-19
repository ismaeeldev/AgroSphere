// F-3903: the price-reconcile job walks subscribed tenants with a cursor, one small batch at a time (no fixed cap).
// Three THROWAWAY tenants (purged); updatePrice only records, so no Stripe call and no other tenant is changed.
// The walk starts just below our tenants' ids (cuids sort by creation time) so the shared dev database is not scanned from the start.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f3903-reconcile-cursor-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { runPriceReconcile } = await import("../../lib/billing/price-reconcile");

test("F-3903: cursor pagination reaches every subscribed tenant, in batches of two", async () => {
  const run = Date.now().toString(36);
  const ids: string[] = [];
  try {
    for (let i = 0; i < 3; i++) {
      const T = await createTenant(`f3903-${run}-${i}`, "standard", `f3903 ${run} ${i}`);
      ids.push(T);
      await prisma.tenant.update({ where: { id: T }, data: { stripeSubscriptionId: `sub_f3903_${run}_${i}` } });
    }
    const subs = new Set(ids.map((_, i) => `sub_f3903_${run}_${i}`));
    const seen = new Set<string>();
    const batches: number[] = [];
    // Any string that is a strict prefix of our first id sorts below it, so the walk covers our tenants and anything created after them.
    let cursor: string | null = ids.slice().sort()[0].slice(0, -1);
    for (let guard = 0; guard < 500 && seen.size < subs.size; guard++) {
      const r = await runPriceReconcile(
        { now: () => new Date(), updatePrice: async (sub) => { if (subs.has(sub)) seen.add(sub); } },
        { afterId: cursor, batchSize: 2 }
      );
      batches.push(r.checked);
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    assert.equal(seen.size, 3, "all three of our subscribed tenants were reconciled");
    assert.ok(batches.length >= 2, "more than one batch was needed");
    assert.ok(batches.every((n) => n <= 2), "no batch exceeds the batch size");
  } finally {
    for (const T of ids) await purgeTenant(T);
    await prisma.$disconnect();
  }
});

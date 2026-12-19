/* eslint-disable @typescript-eslint/no-explicit-any -- fake Stripe */
// Closing pass F item 3 (decision, SRS 2.3.3 / DEC-1 / SD-101): approval does NOT create a card-less subscription. ensureSubscription has no
// production caller; the Stripe Customer is created on demand when the owner starts the plan through Checkout (subscription mode).
// Fake Stripe only; throwaway tenant purged. Run: npx tsx --env-file=.env.local tests/closing/closing-f-subscription-decision.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const H = await import("../helpers/audit-a.mts");
const { prisma } = await import("../../lib/prisma");

let failures = 0;
const check = async (n: string, f: () => Promise<void>) => { try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 5).join(" | ")); } };

await check("ensureSubscription has no production caller (only the evidence test uses it)", async () => {
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (["node_modules", ".next", "tests", "scripts"].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && /ensureSubscription\(/.test(fs.readFileSync(p, "utf8")) && !p.endsWith("stripe-subscription.ts")) hits.push(p);
    }
  };
  for (const d of ["app", "lib", "components"]) walk(d);
  assert.deepEqual(hits, []);
});

const fx = await H.seedTenant("business", [10], [50]);
try {
  await check("createSubscriptionCheckoutUrl creates the Customer on demand (idempotency-keyed) and opens a subscription-mode Session, no subscription created", async () => {
    await prisma.tenant.update({ where: { id: fx.T }, data: { stripeCustomerId: null, stripeSubscriptionId: null, ownerEmail: "owner@closingf.invalid" } });
    const calls: string[] = [];
    const stripe: any = {
      customers: { create: async (_p: any, o: any) => { calls.push("customers.create:" + o.idempotencyKey); return { id: "cus_cf_" + fx.T.slice(-6) }; } },
      products: { search: async () => ({ data: [{ id: "prod_cf" }] }), create: async () => ({ id: "prod_cf" }) },
      // F-118: Checkout first asks Stripe whether this customer already has a live subscription (none here).
      subscriptions: { create: async () => { calls.push("subscriptions.create"); return { id: "sub_x" }; }, list: async () => ({ data: [] }) },
      checkout: { sessions: { create: async (p: any, _o?: any) => { calls.push("checkout:" + p.mode); return { id: "cs_cf", url: "https://stripe.test/cs_cf" }; } } },
    };
    const { createSubscriptionCheckoutUrl } = await import("../../lib/billing/subscription-checkout");
    const url = await createSubscriptionCheckoutUrl(fx.T, "http://localhost:3000", stripe);
    assert.equal(url, "https://stripe.test/cs_cf");
    assert.ok(calls.some((c) => c.startsWith("customers.create:cust:")));
    assert.ok(calls.includes("checkout:subscription"));
    assert.ok(!calls.includes("subscriptions.create"), "no card-less subscription");
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: fx.T }, select: { stripeCustomerId: true, stripeSubscriptionId: true } });
    assert.ok(t.stripeCustomerId); assert.equal(t.stripeSubscriptionId, null);
  });
} finally {
  await H.purgeAll(fx.T).catch((e) => console.log("purge", e));
  const left = await prisma.tenant.count({ where: { id: fx.T } });
  console.log("tenants left:", left, "failures:", failures);
  await prisma.$disconnect();
  process.exit(failures || left ? 1 : 0);
}

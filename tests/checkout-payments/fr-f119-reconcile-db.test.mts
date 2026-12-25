// F-119 (real Neon, THROWAWAY tenant, purged; Stripe faked): a tenant past trial+grace whose subscription webhook was missed is NOT suspended
// when Stripe has a live subscription for its customer (the id is adopted); with none it is suspended; if Stripe cannot be asked the run skips it.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f119-reconcile-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
const { runTrialExpiry } = await import("../../lib/billing/trial");
const { reconcileSubscriptionFromStripe } = await import("../../lib/billing/subscription-checkout");
const made: string[] = [];
const mk = async (tag: string) => {
  const sub = `f119-${tag}-${Date.now().toString(36)}`;
  const id = await R.createTenant(sub, "startup", `F119 ${tag}`);
  await prisma.tenant.update({ where: { id }, data: { trialEndsAt: new Date(Date.now() - 30 * 86_400_000), stripeCustomerId: `cus_${sub}`, stripeSubscriptionId: null } });
  made.push(id);
  return id;
};
const fakeStripe = (data: { id: string; status: string }[] | Error) => ({ subscriptions: { list: async () => { if (data instanceof Error) throw data; return { data }; } } }) as never;
const deps = (id: string, reconcile: (t: string) => Promise<boolean>) => ({ now: () => new Date(), graceDays: async () => 7, remind: async () => {}, notifySuspended: async () => {}, invalidateCache: async () => {}, reconcile, onlyTenantId: id });
const row = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id }, select: { status: true, stripeSubscriptionId: true, trialEndsAt: true } });
after(async () => { for (const id of made) await R.purgeTenant(id); await prisma.$disconnect(); });
describe("F-119 subscription reconcile before suspension", () => {
  it("adopts a live Stripe subscription instead of suspending", async () => {
    const id = await mk("paid");
    const r = await runTrialExpiry(deps(id, (t) => reconcileSubscriptionFromStripe(t, fakeStripe([{ id: "sub_live", status: "active" }]))));
    assert.equal(r.suspended, 0);
    const t = await row(id);
    assert.equal(t.status, "active");
    assert.equal(t.stripeSubscriptionId, "sub_live");
    assert.equal(t.trialEndsAt, null);
  });
  it("suspends when Stripe has no live subscription", async () => {
    const id = await mk("none");
    const r = await runTrialExpiry(deps(id, (t) => reconcileSubscriptionFromStripe(t, fakeStripe([{ id: "sub_old", status: "canceled" }]))));
    assert.equal(r.suspended, 1);
    assert.equal((await row(id)).status, "suspended");
  });
  it("skips the tenant (no suspension) when Stripe cannot be asked", async () => {
    const id = await mk("down");
    const r = await runTrialExpiry(deps(id, (t) => reconcileSubscriptionFromStripe(t, fakeStripe(new Error("stripe down")))));
    assert.equal(r.suspended, 0);
    assert.equal((await row(id)).status, "active");
  });
});

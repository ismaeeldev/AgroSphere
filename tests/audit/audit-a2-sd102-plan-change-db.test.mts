// SD-102 regression (real Neon, fake Stripe): upgrade (proration), downgrade (over-quota guard, ack, period-end), cancel/resume,
// customer.subscription.updated/deleted webhook handlers, Stripe failure leaves the DB untouched, audit rows written.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const sub = `a2s${Date.now().toString(36)}`;
describe("A2 SD-102 self-service plan change", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const S = await import("../../lib/billing/self-service");
  const { handleSubscriptionUpdated } = await import("../../lib/stripe/handlers/subscription-updated");
  const { handleSubscriptionDeleted } = await import("../../lib/stripe/handlers/subscription-deleted");
  let t = "";
  const subId = `sub_${sub}`;
  const calls: { id: string; args: Record<string, unknown> }[] = [];
  let failNext = false;
  let unit = 1000;
  const fake = {
    subscriptions: {
      retrieve: async () => ({ id: subId, items: { data: [{ id: "si_1", price: { id: "price_" + unit, unit_amount: unit, product: "prod_x" } }] } }),
      update: async (id: string, args: Record<string, unknown>) => {
        if (failNext) { failNext = false; throw Object.assign(new Error("stripe down"), { type: "StripeAPIError" }); }
        calls.push({ id, args });
        const items = args.items as { price_data?: { unit_amount: number } }[] | undefined;
        if (items?.[0]?.price_data) unit = items[0].price_data.unit_amount;
        return { id, cancel_at_period_end: args.cancel_at_period_end, current_period_end: Math.floor((Date.now() + 10 * 864e5) / 1000), items: { data: [] } };
      },
    },
    products: {},
  } as never;
  const actor = { id: "owner1", name: "Owner" };
  const audits = () => withTenantContext(t, (tx) => tx.auditLog.findMany({ where: { tenantId: t }, select: { action: true }, orderBy: { createdAt: "asc" } })).then((r) => r.map((x) => x.action));
  const row = () => prisma.tenant.findUniqueOrThrow({ where: { id: t } });
  before(async () => {
    t = await createTenant(sub, "standard", "A2S tenant");
    await prisma.tenant.update({ where: { id: t }, data: { stripeSubscriptionId: subId, currentPeriodEnd: new Date(Date.now() + 10 * 864e5), staffSeatsUsed: 5 } });
  });
  after(async () => { if (t) await purgeTenant(t).catch(() => 0); await prisma.$disconnect(); });

  it("upgrade prorates and flips the plan; Stripe failure changes nothing", async () => {
    failNext = true;
    const bad = await S.requestPlanChange(t, "business", { actor, stripe: fake });
    assert.deepEqual([bad.ok, (bad as { error?: string }).error], [false, "stripe_error"]);
    assert.equal((await row()).plan, "standard");
    const r = await S.requestPlanChange(t, "business", { actor, stripe: fake });
    assert.equal(r.ok && r.kind, "upgraded");
    assert.equal((await row()).plan, "business");
    assert.equal(calls.at(-1)!.args.proration_behavior, "create_prorations");
    assert.ok((await audits()).includes("plan_upgraded_self_service"));
  });

  it("downgrade over quota is refused, acknowledged downgrade is scheduled (no proration), then applied at rollover", async () => {
    const refused = await S.requestPlanChange(t, "startup", { actor, stripe: fake });
    assert.deepEqual([refused.ok, (refused as { error?: string }).error], [false, "downgrade_over_quota"]);
    assert.ok(((refused as { over?: string[] }).over ?? []).some((x) => x.includes("5/3")));
    assert.equal((await row()).plan, "business");
    const ok = await S.requestPlanChange(t, "startup", { actor, acknowledgeOverQuota: true, stripe: fake });
    assert.equal(ok.ok && ok.kind, "downgrade_scheduled");
    assert.equal(calls.at(-1)!.args.proration_behavior, "none");
    const r1 = await row();
    assert.equal(r1.plan, "business"); assert.equal(r1.pendingPlan, "startup");
    // webhook: same period -> no flip; mirrors status
    const ev = (end: Date, extra = {}) => ({ id: "evt_" + Math.random(), type: "customer.subscription.updated", data: { object: { id: subId, status: "active", cancel_at_period_end: false, current_period_end: Math.floor(end.getTime() / 1000), ...extra } } }) as never;
    await handleSubscriptionUpdated(ev(r1.currentPeriodEnd!));
    assert.equal((await row()).plan, "business");
    // rollover -> flips
    await handleSubscriptionUpdated(ev(new Date(r1.currentPeriodEnd!.getTime() + 30 * 864e5)));
    const r2 = await row();
    assert.equal(r2.plan, "startup"); assert.equal(r2.pendingPlan, null); assert.equal(r2.subscriptionStatus, "active");
    assert.ok((await audits()).includes("plan_downgrade_applied"));
    // replay is a no-op
    await handleSubscriptionUpdated(ev(new Date(r1.currentPeriodEnd!.getTime() + 30 * 864e5)));
    assert.equal((await row()).plan, "startup");
  });

  it("scheduled downgrade can be withdrawn; daily sweep applies a due downgrade", async () => {
    await prisma.tenant.update({ where: { id: t }, data: { plan: "standard", pendingPlan: "startup", currentPeriodEnd: new Date(Date.now() + 864e5) } });
    const keep = await S.requestPlanChange(t, "standard", { actor, stripe: fake });
    assert.equal(keep.ok && keep.kind, "downgrade_cancelled");
    assert.equal((await row()).pendingPlan, null);
    await prisma.tenant.update({ where: { id: t }, data: { pendingPlan: "startup", currentPeriodEnd: new Date(Date.now() - 1000) } });
    assert.ok((await S.applyDuePendingPlanChanges()) >= 1);
    assert.equal((await row()).plan, "startup");
  });

  it("cancel at period end, resume, then subscription.deleted suspends and clears the id", async () => {
    const c = await S.setCancelAtPeriodEnd(t, true, { actor, stripe: fake });
    assert.ok(c.ok && c.cancelAtPeriodEnd);
    assert.equal(calls.at(-1)!.args.cancel_at_period_end, true);
    assert.equal((await row()).cancelAtPeriodEnd, true);
    const r = await S.setCancelAtPeriodEnd(t, false, { actor, stripe: fake });
    assert.ok(r.ok && !r.cancelAtPeriodEnd);
    await S.setCancelAtPeriodEnd(t, true, { actor, stripe: fake });
    await handleSubscriptionDeleted({ id: "evt_d", type: "customer.subscription.deleted", data: { object: { id: subId } } } as never);
    const d = await row();
    assert.equal(d.status, "suspended"); assert.equal(d.suspensionReason, "billing");
    assert.equal(d.stripeSubscriptionId, null); assert.equal(d.cancelAtPeriodEnd, false);
    const a = await audits();
    assert.ok(a.includes("subscription_cancel_scheduled") && a.includes("subscription_cancel_resumed"));
    // replay: nothing found, no throw
    await handleSubscriptionDeleted({ id: "evt_d2", type: "customer.subscription.deleted", data: { object: { id: subId } } } as never);
  });

  it("no subscription / suspended tenant cannot change plan", async () => {
    const r = await S.requestPlanChange(t, "business", { actor, stripe: fake });
    assert.equal(r.ok, false);
  });
});

// PAY-8 (payment audit 2026-12), real Neon THROWAWAY tenant, purged; Stripe injected.
//  (a) out-of-order customer.subscription.updated events must not leave a stale status: the handler trusts the LIVE subscription, not the payload.
//  (b) an update that arrives BEFORE checkout stored the subscription id must be retried (parked), not silently acked and lost.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { handleSubscriptionUpdated } = await import("../../lib/stripe/handlers/subscription-updated");
const { EventParkedError } = await import("../../lib/stripe/webhook-guards");
const run = Date.now().toString(36);
const T = await createTenant(`pay8-${run}`, "business", `PAY8 ${run}`);
const sub = `sub_pay8_${run}`;
const cus = `cus_pay8_${run}`;
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });
const ev = (status: string, customer = cus) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type: "customer.subscription.updated", data: { object: { id: sub, status, customer, cancel_at_period_end: false } } }) as never;
const status = async () => (await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { subscriptionStatus: true } })).subscriptionStatus;

test("an update before the subscription id is stored is parked for retry (and only for OUR customer)", async () => {
  await prisma.tenant.update({ where: { id: T }, data: { stripeCustomerId: cus, stripeSubscriptionId: null } });
  await assert.rejects(handleSubscriptionUpdated(ev("active"), { retrieve: async () => ({ id: sub, status: "active" }) } as never), EventParkedError);
  await assert.doesNotReject(handleSubscriptionUpdated(ev("active", `cus_other_${run}`), { retrieve: async () => ({ id: sub, status: "active" }) } as never));
});

test("a stale 'past_due' payload does not overwrite the live 'active' status", async () => {
  await prisma.tenant.update({ where: { id: T }, data: { stripeSubscriptionId: sub, subscriptionStatus: "active" } });
  await handleSubscriptionUpdated(ev("past_due"), { retrieve: async () => ({ id: sub, status: "active", cancel_at_period_end: false }) } as never);
  assert.equal(await status(), "active");
});

test("when the live read fails the payload is used (never worse than before)", async () => {
  await handleSubscriptionUpdated(ev("past_due"), { retrieve: async () => { throw new Error("stripe down"); } } as never);
  assert.equal(await status(), "past_due");
});

test("an event for an OLD subscription of a tenant that already holds a newer one is acked, not parked forever", async () => {
  await prisma.tenant.update({ where: { id: T }, data: { stripeCustomerId: cus, stripeSubscriptionId: `sub_new_${run}` } });
  const oldEvent = { id: "evt_old", type: "customer.subscription.updated", data: { object: { id: `sub_old_${run}`, status: "canceled", customer: cus, cancel_at_period_end: false } } } as never;
  await assert.doesNotReject(handleSubscriptionUpdated(oldEvent, { retrieve: async () => ({ id: `sub_old_${run}`, status: "canceled" }) } as never));
});

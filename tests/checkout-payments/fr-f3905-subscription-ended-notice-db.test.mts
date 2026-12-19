// F-3905 (real Neon, THROWAWAY tenant, purged): when the platform subscription ends, the active store is suspended and the owner gets one notice; a replay sends nothing more.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { handleSubscriptionDeleted } = await import("../../lib/stripe/handlers/subscription-deleted");

const run = Date.now().toString(36);
const T = await createTenant(`f3905-${run}`, "business", `F3905 ${run}`);
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("a cancelled subscription suspends the store and e-mails the owner once", async () => {
  const sub = `sub_f3905_${run}`;
  await prisma.tenant.update({ where: { id: T }, data: { stripeSubscriptionId: sub, status: "active", ownerEmail: `owner-f3905-${run}@example.com` } });
  const sent: { to: string; cancelledByOwner: boolean; billingUrl: string }[] = [];
  const notify = async (p: { to: string; cancelledByOwner: boolean; billingUrl: string }) => { sent.push(p); };
  const event = { id: `evt_f3905_${run}`, type: "customer.subscription.deleted", data: { object: { id: sub } } } as never;
  await handleSubscriptionDeleted(event, { notify });
  const row = await withTenantContext(T, (tx) => tx.tenant.findUniqueOrThrow({ where: { id: T }, select: { status: true, stripeSubscriptionId: true } }));
  assert.notEqual(row.status, "active", "the store is suspended");
  assert.equal(row.stripeSubscriptionId, null);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, `owner-f3905-${run}@example.com`);
  assert.equal(sent[0].cancelledByOwner, false);
  assert.match(sent[0].billingUrl, /\/dashboard\/billing$/);
  await handleSubscriptionDeleted(event, { notify });
  assert.equal(sent.length, 1, "a replayed event sends nothing more");
});

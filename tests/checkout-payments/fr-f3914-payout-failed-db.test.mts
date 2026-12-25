// F-3914 (real Neon, THROWAWAY tenant, purged): a store's failed payout is accepted by the receiver and leaves a staff-visible alert on the store.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { handlePayoutFailed } = await import("../../lib/stripe/handlers/payout-failed");
const { ACCEPTED_EVENT_TYPES } = await import("../../lib/stripe/webhook");
const { WEBHOOK_ALERT_ACTIONS } = await import("../../lib/stripe/webhook-guards");

const run = Date.now().toString(36);
const T = await createTenant(`f3914-${run}`, "business", `F3914 ${run}`);
const acct = `acct_f3914_${run}`;
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("payout.failed is accepted by the receiver", () => {
  assert.ok(ACCEPTED_EVENT_TYPES.includes("payout.failed"));
});

test("a store's failed payout leaves an alert row on that store", async () => {
  await prisma.tenant.update({ where: { id: T }, data: { stripeConnectAccountId: acct } });
  const event = { id: `evt_f3914_${run}`, type: "payout.failed", account: acct, data: { object: { id: `po_${run}`, amount: 5000, currency: "usd", failure_code: "account_closed" } } } as never;
  await handlePayoutFailed(event);
  const rows = await withTenantContext(T, (tx) => tx.auditLog.findMany({ where: { tenantId: T, action: WEBHOOK_ALERT_ACTIONS.PAYOUT_FAILED as never }, select: { metadata: true } }));
  assert.equal(rows.length, 1);
  assert.equal((rows[0].metadata as { failureCode?: string }).failureCode, "account_closed");
});

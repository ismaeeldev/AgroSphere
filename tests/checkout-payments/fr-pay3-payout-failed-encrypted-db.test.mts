// PAY-3 (payment audit 2026-12): payout.failed must find a store whose Connect account id is stored ENCRYPTED (enc1: + blind-index hash,
// SD-417). The handler looked up the raw column, so for every encrypted tenant the alert was written with tenantId=null and the store never saw it.
// Real Neon, THROWAWAY tenant, purged.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { handlePayoutFailed } = await import("../../lib/stripe/handlers/payout-failed");
const { accountIdColumns } = await import("../../lib/stripe/connect-account-crypto");
const { WEBHOOK_ALERT_ACTIONS } = await import("../../lib/stripe/webhook-guards");

const run = Date.now().toString(36);
const T = await createTenant(`pay3-${run}`, "business", `PAY3 ${run}`);
const acct = `acct_pay3_${run}`;
after(async () => { await purgeTenant(T).catch(() => undefined); await prisma.$disconnect(); });

test("a failed payout on an encrypted-id store leaves the alert on THAT store", async () => {
  await prisma.tenant.update({ where: { id: T }, data: accountIdColumns(acct) });
  const stored = await prisma.tenant.findUnique({ where: { id: T }, select: { stripeConnectAccountId: true } });
  assert.ok(stored?.stripeConnectAccountId?.startsWith("enc1:"), "fixture must really be encrypted");
  const event = { id: `evt_pay3_${run}`, type: "payout.failed", account: acct, data: { object: { id: `po_${run}`, amount: 5000, currency: "usd", failure_code: "account_closed" } } } as never;
  await handlePayoutFailed(event);
  const rows = await withTenantContext(T, (tx) => tx.auditLog.findMany({ where: { tenantId: T, action: WEBHOOK_ALERT_ACTIONS.PAYOUT_FAILED as never }, select: { metadata: true } }));
  assert.equal(rows.length, 1, "alert must be visible to the store");
});

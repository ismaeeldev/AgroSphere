// F-3900 (suspension notice failure is queued in the outbox) and F-3901 (failed trial reminder releases its claim so the next run retries).
// Uses one throwaway tenant (createTenant) and a fake clock; the demo tenant is never touched.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f3900-f3901-billing-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { runTrialExpiry, TRIAL_DAYS } = await import("../../lib/billing/trial");

const DAY = 86_400_000;

test("F-3901: a failed trial reminder releases its claim; the next run retries and sends", async () => {
  const T = await createTenant(`f3901-${run}`, "standard", `f3901 ${run}`);
  try {
    const trialEndsAt = new Date(Date.now() + 2 * DAY); // inside the T-3 window, stage 2
    await prisma.tenant.update({ where: { id: T }, data: { trialEndsAt, ownerEmail: `owner@f3901-${run}.example.test`, trialReminderStage: 0, trialReminderSentAt: null } });
    const now = () => new Date(trialEndsAt.getTime() - 2 * DAY);
    const sent: string[] = [];
    let fail = true;
    const deps = {
      now,
      graceDays: async () => 7,
      remind: (async (p: { kind: string }) => {
        if (fail) throw new Error("resend down");
        sent.push(p.kind);
      }) as never,
      notifySuspended: (async () => {}) as never,
      invalidateCache: async () => {},
      reconcile: async () => false,
      onlyTenantId: T,
    };
    const r1 = await runTrialExpiry(deps as never);
    const row1 = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { trialReminderStage: true, trialReminderSentAt: true } });
    assert.equal(r1.reminded, 0, "failed send is not counted as reminded");
    assert.equal(row1.trialReminderStage, 0, "claim released (stage back to 0)");
    assert.equal(row1.trialReminderSentAt, null, "sent-at timestamp released");

    fail = false;
    const r2 = await runTrialExpiry(deps as never);
    const row2 = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { trialReminderStage: true } });
    assert.equal(r2.reminded, 1, "retry run sends the reminder");
    assert.equal(sent.length, 1);
    assert.equal(row2.trialReminderStage, 2);

    const r3 = await runTrialExpiry(deps as never);
    assert.equal(r3.reminded, 0, "a sent stage is not sent again");
    assert.equal(sent.length, 1);
  } finally {
    await purgeTenant(T);
  }
});

test("F-3900: a failed trial suspension notice is queued in the outbox, not lost", async () => {
  const T = await createTenant(`f3900-${run}`, "standard", `f3900 ${run}`);
  try {
    const trialEndsAt = new Date(Date.now() - (TRIAL_DAYS + 30) * DAY);
    await prisma.tenant.update({ where: { id: T }, data: { trialEndsAt, stripeSubscriptionId: null, ownerEmail: `owner@f3900-${run}.example.test`, trialReminderStage: 0 } });
    const deps = {
      now: () => new Date(),
      graceDays: async () => 7,
      remind: (async () => {}) as never,
      notifySuspended: (async () => {
        throw new Error("resend down");
      }) as never,
      invalidateCache: async () => {},
      reconcile: async () => false,
      onlyTenantId: T,
    };
    const r = await runTrialExpiry(deps as never);
    assert.equal(r.suspended, 1, "tenant suspended");
    const row = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { status: true } });
    assert.equal(row.status, "suspended");
    const queued = await withTenantContext(T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: T, kind: "billing_notice_email" } }));
    assert.equal(queued.length, 1, "one durable notice queued");
    assert.equal((queued[0].payload as { template: string }).template, "trial_suspension");
    assert.equal(queued[0].status, "pending");
  } finally {
    await purgeTenant(T);
  }
});

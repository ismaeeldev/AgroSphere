// F-462: evidence-deadline reminders at 3 days and 1 day, once each, to owner/admin/finance, through the outbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceReminderStage } from "../../lib/disputes-evidence-stage";
import * as H from "../helpers/audit-a.mts";
test("stage rules", () => {
  const now = new Date("2026-06-10T12:00:00Z");
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
  assert.equal(evidenceReminderStage(at(100), now), null);
  assert.equal(evidenceReminderStage(at(72), now), "reminder_3d");
  assert.equal(evidenceReminderStage(at(30), now), "reminder_3d");
  assert.equal(evidenceReminderStage(at(24), now), "reminder_1d");
  assert.equal(evidenceReminderStage(at(2), now), "reminder_1d");
  assert.equal(evidenceReminderStage(at(-1), now), null, "passed deadline: nothing to remind");
  assert.equal(evidenceReminderStage(null, now), null);
});
test("queues one reminder per stage and the outbox delivers it", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { runDisputeRemindersForTenant } = await import("../../lib/disputes-evidence-reminders");
  const { processOutboxForTenant } = await import("../../lib/notifications/outbox");
  const a = await H.seedTenant("standard");
  try {
    const o = await H.mkOrder(a, a.c1, [[0, 1]], { status: "disputed" });
    const now = new Date();
    await withTenantContext(a.T, (tx) => tx.order.update({ where: { id: o.id }, data: { disputeEvidenceDueBy: new Date(now.getTime() + 48 * 3_600_000), disputeOutcome: null, disputeAmount: 10, disputeReason: "fraudulent" } }));
    assert.equal((await runDisputeRemindersForTenant(a.T, now)).queued, 1);
    await runDisputeRemindersForTenant(a.T, now);
    const rows = await withTenantContext(a.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: a.T, dedupeKey: { startsWith: `dispute-reminder:${o.id}` } } }));
    assert.equal(rows.length, 1, "a rerun adds nothing");
    assert.equal(rows[0].dedupeKey, `dispute-reminder:${o.id}:reminder_3d`);
    // 30 hours later it is the 1-day stage: one more row
    const later = new Date(now.getTime() + 30 * 3_600_000);
    await runDisputeRemindersForTenant(a.T, later);
    const rows2 = await withTenantContext(a.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: a.T, dedupeKey: { startsWith: `dispute-reminder:${o.id}` } } }));
    assert.deepEqual(rows2.map((r) => r.dedupeKey).sort(), [`dispute-reminder:${o.id}:reminder_1d`, `dispute-reminder:${o.id}:reminder_3d`]);
    const sent: { kind: string; payload: { staffEmails: string[]; kind: string } }[] = [];
    await processOutboxForTenant(a.T, new Date(Date.now() + 86_400_000), undefined, async (kind, payload) => { sent.push({ kind, payload: payload as never }); });
    const reminders = sent.filter((s) => s.kind === "dispute_email" && String(s.payload.kind).startsWith("reminder"));
    assert.equal(reminders.length, 2);
    assert.ok(reminders.every((r) => r.payload.staffEmails.length > 0));
  } finally { await H.purgeAll(a.T); }
});

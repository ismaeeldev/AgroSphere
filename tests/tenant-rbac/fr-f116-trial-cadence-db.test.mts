// F-116: reminders at T-7, T-3, T-1, trial ended, last grace day - the highest due stage only, none after subscribing, none once suspended.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueTrialReminderStage, trialEndFrom } from "../../lib/billing/trial";
import { trialReminderEmail } from "../../lib/notifications/platform-billing";
const approved = new Date("2026-01-01T00:00:00Z");
const at = (d: number) => new Date(approved.getTime() + d * 86_400_000);
const t = { status: "active", deletedAt: null, isDemo: false, trialEndsAt: trialEndFrom(approved), stripeSubscriptionId: null, trialReminderSentAt: null };
test("stage by day for a 7-day grace", () => {
  const stages = [0, 6, 7, 10, 11, 12, 13, 14, 15, 19, 20, 21].map((d) => [d, dueTrialReminderStage(t, at(d), 7)]);
  assert.deepEqual(stages, [[0, 0], [6, 0], [7, 1], [10, 1], [11, 2], [12, 2], [13, 3], [14, 4], [15, 4], [19, 4], [20, 5], [21, 0]]);
});
test("nothing for subscribed, grandfathered, suspended, deleted or demo tenants", () => {
  for (const o of [{ stripeSubscriptionId: "sub_1" }, { trialEndsAt: null }, { status: "suspended" }, { deletedAt: at(1) }, { isDemo: true }]) assert.equal(dueTrialReminderStage({ ...t, ...o }, at(13), 7), 0);
});
test("each stage has its own message", () => {
  const e = (kind?: "before_end" | "trial_ended" | "last_grace_day") => trialReminderEmail({ to: "a@b.c", tenantName: "T", daysLeft: 3, kind });
  assert.ok(e().subject.includes("ends in"));
  assert.ok(e("trial_ended").subject.includes("ended"));
  assert.ok(e("last_grace_day").subject.includes("Last day"));
});

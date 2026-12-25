// F-3008: a pause caused by the AI limit, a rejected key or no credit shows in the dashboard notifications (not only by e-mail).
// Throwaway tenant (createTenant), purged after. Run: npx tsx --env-file=.env.local --test --test-force-exit tests/ai-rag/fr-f3008-ai-paused-notice-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { notificationKeysFor, loadNotificationCounts } = await import("../../lib/dashboard-notifications");
const { buildItems, NOTIFICATION_COPY } = await import("../../lib/dashboard-notifications-shared");

test("F-3008: the owner sees the paused notice on a Business store, not on a Startup store", () => {
  assert.ok(notificationKeysFor(["tenant_owner"], "business").includes("aiPaused"));
  assert.ok(!notificationKeysFor(["tenant_owner"], "startup").includes("aiPaused"));
  assert.equal(NOTIFICATION_COPY.aiPaused.href, "/dashboard/ai/settings");
});

test("F-3008: a limit, key or credit warning in the last week raises the notice count", async () => {
  const run = Date.now().toString(36);
  const T = await createTenant(`f3008-${run}`, "business", `F3008 ${run}`);
  try {
    const none = await loadNotificationCounts(T, ["aiPaused"]);
    assert.equal(none.aiPaused, 0, "no warning -> no notice");
    await withTenantContext(T, (tx) =>
      tx.aiWarningState.create({ data: { tenantId: T, kind: "limit_100", period: `2026-11-${run}` } }),
    );
    const one = await loadNotificationCounts(T, ["aiPaused"]);
    assert.equal(one.aiPaused, 1);
    const items = buildItems(one, new Map());
    assert.equal(items[0].key, "aiPaused");
    assert.equal(items[0].unread, true);
  } finally {
    await purgeTenant(T).catch(() => undefined);
    await prisma.$disconnect();
  }
});

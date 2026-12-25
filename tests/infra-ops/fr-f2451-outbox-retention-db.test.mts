// F-2451: delivered outbox rows (personal data in the payload) are removed after 30 days; pending and recent rows stay. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("purgeSentOutbox deletes only delivered rows older than the retention window", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { purgeSentOutbox, SENT_OUTBOX_RETENTION_DAYS } = await import("../../lib/notifications/outbox");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const day = 86_400_000;
    const row = (dedupeKey: string, status: string, sentAt: Date | null) => ({
      tenantId: fx.T, kind: "order_status", dedupeKey, payload: { customerEmail: "a@example.test" }, status, sentAt, nextAttemptAt: new Date(),
    });
    await withTenantContext(fx.T, (tx) =>
      tx.notificationOutbox.createMany({
        data: [
          row("old-sent", "sent", new Date(Date.now() - (SENT_OUTBOX_RETENTION_DAYS + 1) * day)),
          row("recent-sent", "sent", new Date(Date.now() - day)),
          row("old-pending", "pending", null),
        ] as never,
      })
    );
    assert.equal(await purgeSentOutbox(fx.T), 1);
    const left = await withTenantContext(fx.T, (tx) => tx.notificationOutbox.findMany({ where: { tenantId: fx.T }, select: { dedupeKey: true } }));
    assert.deepEqual(left.map((r) => r.dedupeKey).sort(), ["old-pending", "recent-sent"]);
  } finally {
    await purgeTenant(fx.T);
  }
});

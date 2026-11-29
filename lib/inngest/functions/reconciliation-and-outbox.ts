import { inngest } from "@/lib/inngest/client";
import { listOutboxTenantIds, processOutboxForTenant, type OutboxRunResult } from "@/lib/notifications/outbox";
import { runReconciliationSweep } from "@/lib/reconciliation/sweep";

// K2. Every 5 minutes: re-send notification events that could not be enqueued the first time
// (NotificationOutbox, exponential backoff, gives up after 8 attempts with an audit row). Each
// tenant is its own step so one failing tenant never blocks the rest.
export const notificationOutboxRetry = inngest.createFunction(
  {
    id: "notification-outbox-retry",
    name: "Notification outbox retry",
    triggers: [{ cron: "TZ=UTC */5 * * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const tenantIds = await step.run("list-tenants", () => listOutboxTenantIds());
    const results: OutboxRunResult[] = [];
    for (const tenantId of tenantIds) {
      try {
        results.push(await step.run(`outbox-${tenantId}`, () => processOutboxForTenant(tenantId)));
      } catch (err) {
        console.error(`[outbox] tenant ${tenantId} failed:`, err);
      }
    }
    return {
      tenants: tenantIds.length,
      sent: results.reduce((n, r) => n + r.sent, 0),
      retried: results.reduce((n, r) => n + r.retried, 0),
      gaveUp: results.reduce((n, r) => n + r.gaveUp, 0),
    };
  }
);

// K2. Hourly reconciliation: paid-but-pending orders, stuck refunds, unmatched refund/dispute events.
export const reconciliationSweep = inngest.createFunction(
  {
    id: "reconciliation-sweep",
    name: "Payment / refund reconciliation sweep",
    triggers: [{ cron: "TZ=UTC 17 * * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => step.run("sweep", () => runReconciliationSweep())
);

// F-630: every 15 minutes, re-send owner invite emails that failed at approval (backoff ladder in lib/tenant-invite-retry.ts).
export const tenantInviteRetry = inngest.createFunction(
  {
    id: "tenant-invite-retry",
    name: "Owner invite email retry",
    triggers: [{ cron: "TZ=UTC */15 * * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const { retryFailedInvites } = await import("@/lib/tenant-invite-retry");
    return step.run("retry-invites", () => retryFailedInvites());
  }
);

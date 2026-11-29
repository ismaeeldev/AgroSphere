import { inngest } from "@/lib/inngest/client";
import { listDisputeReminderTenantIds, runDisputeRemindersForTenant } from "@/lib/disputes-evidence-reminders";

// F-462: hourly evidence-deadline reminders (3 days and 1 day before) for open disputes. Per-tenant isolation: one tenant's failure never skips the rest.
export const disputeEvidenceReminders = inngest.createFunction(
  { id: "dispute-evidence-reminders", name: "Disputes - evidence deadline reminders", triggers: [{ cron: "TZ=UTC 33 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const ids = await step.run("list-tenants", () => listDisputeReminderTenantIds());
    const results: Record<string, string> = {};
    for (const id of ids) {
      try {
        const out = await step.run(`reminders-${id}`, () => runDisputeRemindersForTenant(id));
        if (out.queued > 0) results[id] = `queued:${out.queued}`;
      } catch (err) {
        results[id] = "error";
        console.error("[dispute-evidence-reminders] tenant run failed", err instanceof Error ? err.message : err);
      }
    }
    return { tenants: ids.length, results };
  }
);

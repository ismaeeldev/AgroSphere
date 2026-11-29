import { inngest } from "@/lib/inngest/client";
import { listExpiryTenantIds, runExpiryAlertsForTenant } from "@/lib/products/expiry-alerts";

// F-1302 - daily expiry alert email per tenant (products within 30 days of, or past, their best-before date), each alerted once per stage.
export const expiryAlerts = inngest.createFunction(
  { id: "expiry-alerts", name: "Stock expiry - daily alert email", triggers: [{ cron: "TZ=UTC 30 6 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const tenantIds = await step.run("list-tenants", () => listExpiryTenantIds());
    const results: Record<string, string> = {};
    for (const id of tenantIds) {
      try {
        const out = await step.run(`expiry-${id}`, () => runExpiryAlertsForTenant(id));
        results[id] = out.sent ? `sent:${out.productCount}` : out.reason;
      } catch (err) {
        results[id] = "error";
        console.error("[expiry-alerts] tenant run failed", err instanceof Error ? err.message : err);
      }
    }
    return { tenants: tenantIds.length, results };
  }
);

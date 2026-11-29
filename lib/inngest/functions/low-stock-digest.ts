import { inngest } from "@/lib/inngest/client";
import { listDigestTenantIds, runLowStockDigestForTenant } from "@/lib/orders/low-stock-digest";

// Module 12.2 (SRS 3.14.4) - daily consolidated low-stock email, one per opted-in tenant.
export const lowStockDigest = inngest.createFunction(
  {
    id: "low-stock-digest",
    name: "Low stock - daily digest email",
    triggers: [{ cron: "TZ=UTC 3 * * * *" }], // F-730: hourly; each store is served in its own local morning (07:xx)
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const tenantIds = await step.run("list-tenants", () => listDigestTenantIds(new Date()));
    const results: Record<string, string> = {};
    for (const id of tenantIds) {
      try {
        const out = await step.run(`digest-${id}`, () => runLowStockDigestForTenant(id));
        results[id] = out.sent ? `sent:${out.productCount}` : out.reason;
      } catch (err) {
        // Per-tenant isolation (same as stock-watch / cart recovery): one tenant's mail failure must not skip
        // everyone after it. The failed tenant's claim was released, so tomorrow's run retries its crossings.
        results[id] = "error";
        console.error("[low-stock-digest] tenant run failed", err instanceof Error ? err.message : err);
      }
    }
    return { tenants: tenantIds.length, results };
  }
);

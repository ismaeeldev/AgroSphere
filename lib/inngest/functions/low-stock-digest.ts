import { inngest } from "@/lib/inngest/client";
import { listDigestTenantIds, runLowStockDigestForTenant } from "@/lib/orders/low-stock-digest";

// Module 12.2 (SRS 3.14.4) - daily consolidated low-stock email, one per opted-in tenant.
export const lowStockDigest = inngest.createFunction(
  {
    id: "low-stock-digest",
    name: "Low stock - daily digest email",
    triggers: [{ cron: "TZ=UTC 0 7 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const tenantIds = await step.run("list-tenants", () => listDigestTenantIds());
    const results: Record<string, string> = {};
    for (const id of tenantIds) {
      const out = await step.run(`digest-${id}`, () => runLowStockDigestForTenant(id));
      results[id] = out.sent ? `sent:${out.productCount}` : out.reason;
    }
    return { tenants: tenantIds.length, results };
  }
);

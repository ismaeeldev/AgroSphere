import { inngest } from "@/lib/inngest/client";
import { listSpikeCandidateTenantIds, runFailedPaymentSpikeForTenant } from "@/lib/checkout/failed-payment-spike";

// F-1691: hourly check for a burst of failed checkouts from many customers (card testing); emails the store's owner/admins.
export const failedPaymentSpike = inngest.createFunction(
  { id: "failed-payment-spike", name: "Checkout - failed payment spike alert", triggers: [{ cron: "TZ=UTC 17 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const ids = await step.run("list-tenants", () => listSpikeCandidateTenantIds());
    const results: Record<string, string> = {};
    for (const id of ids) {
      try {
        const out = await step.run(`spike-${id}`, () => runFailedPaymentSpikeForTenant(id));
        if (out.alerted) results[id] = `alerted:${out.distinctCustomers}`;
      } catch (err) {
        results[id] = "error";
        console.error("[failed-payment-spike] tenant run failed", err instanceof Error ? err.message : err);
      }
    }
    return { tenants: ids.length, results };
  }
);

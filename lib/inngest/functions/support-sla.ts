import { inngest } from "@/lib/inngest/client";
import { runSlaBreachAlerts } from "@/lib/support/sla-alerts";

export const supportSlaBreachAlert = inngest.createFunction(
  { id: "support-sla-breach-alert", name: "Support SLA breach alert (every 15 min)", triggers: [{ cron: "TZ=UTC */15 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("scan", () => runSlaBreachAlerts()),
);

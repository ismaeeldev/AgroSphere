import { inngest } from "../client";
import { DEMO_RESET_CRON, DEMO_SUBDOMAIN } from "@/lib/demo/constants";
import { provisionDemoTenant } from "@/lib/demo/provision";

// Module 15.4 (SRS 5.22.3) - daily reset of the demo tenant to its canonical seed. 04:30 UTC is the quietest slot for the
// markets this platform targets and is staggered from the other daily jobs (backup 02:30, deletion 03:00, grandfather 03:30,
// webhook purge 04:00, retention 05:15). It runs the SAME provisionDemoTenant() as the CLI: wipe + reseed in ONE transaction,
// so a visitor mid-session sees either the old state or the new one, never a half-wiped store. A visitor whose cart/session
// was removed lands on a normal empty-cart / login state (the dashboard banner says data resets daily); no special error path.
// Also runnable on demand: send event "demo/reset.requested.v1".
export const demoReset = inngest.createFunction(
  {
    id: "demo-reset",
    name: "Demo tenant daily reset (SRS 5.22.3)",
    triggers: [{ cron: DEMO_RESET_CRON }, { event: "demo/reset.requested.v1" }],
    concurrency: { limit: 1 },
    retries: 2,
  },
  async ({ event, step }) => {
    const trigger = event?.name === "demo/reset.requested.v1" ? "event" : "cron";
    return step.run("reset-demo-tenant", async () => {
      const r = await provisionDemoTenant({ subdomain: DEMO_SUBDOMAIN, trigger });
      return { tenantId: r.tenantId, trigger, counts: r.counts };
    });
  },
);

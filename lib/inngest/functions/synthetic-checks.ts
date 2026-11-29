import { inngest } from "../client";
import { makeRealDeps, runSyntheticChecks, syntheticChecksDue } from "@/lib/observability/synthetic";

// Module 14.3 (SRS 5.11.1) - checkout/chat/diagnose synthetic checks against the demo tenant, every 5 minutes.
// Alerting is stateful (SyntheticCheckStatus); see lib/observability/synthetic.ts. retries: 0 - the next tick is the retry,
// and a retried run would otherwise double-count a failure.
export const syntheticChecks = inngest.createFunction(
  { id: "synthetic-checks", name: "Synthetic uptime checks (checkout, chat, diagnose)", triggers: [{ cron: "TZ=UTC */5 * * * *" }], concurrency: { limit: 1 }, retries: 0 },
  // F-735: the free checkout probe runs every tick; the AI probes (chat, diagnose: real vendor spend) only on the first tick of each hour.
  async ({ step }) => step.run("run-checks", () => runSyntheticChecks(makeRealDeps(), syntheticChecksDue(new Date()))),
);

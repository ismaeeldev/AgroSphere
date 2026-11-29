import { inngest } from "@/lib/inngest/client";
import { runMrrSnapshot } from "@/lib/billing/mrr-snapshot";

export const platformMrrSnapshot = inngest.createFunction(
  { id: "platform-mrr-snapshot", name: "Platform MRR daily snapshot", triggers: [{ cron: "TZ=UTC 10 0 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("snapshot", () => runMrrSnapshot()),
);

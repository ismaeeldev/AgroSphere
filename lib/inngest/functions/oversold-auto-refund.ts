import { inngest } from "@/lib/inngest/client";
import { runOversoldAutoRefund } from "@/lib/orders/oversold-auto-refund";

// F-201: daily sweep. Idempotent: the refund path claims the order through the state machine, so overlapping or retried runs can never refund twice.
export const oversoldAutoRefund = inngest.createFunction(
  { id: "oversold-auto-refund", name: "Orders - auto-refund paid oversold orders after 72 h", triggers: [{ cron: "TZ=UTC 10 5 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("oversold-auto-refund", () => runOversoldAutoRefund()),
);

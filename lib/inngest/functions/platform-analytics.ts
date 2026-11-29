import { inngest } from "@/lib/inngest/client";
import { getKvStore } from "@/lib/platform-analytics/cache";
import { runPlatformAnalyticsSnapshot } from "@/lib/platform-analytics/snapshot";

// Module 13.2 - hourly platform AI-cost + pgvector-size snapshot (cached for the /super-admin dashboard).
export const platformAnalyticsSnapshot = inngest.createFunction(
  { id: "platform-analytics-snapshot", name: "Platform analytics - AI cost + pgvector snapshot (hourly)", triggers: [{ cron: "TZ=UTC 17 * * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("snapshot", () => runPlatformAnalyticsSnapshot(getKvStore())),
);
